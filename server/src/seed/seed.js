import { pathToFileURL } from 'node:url';
import { Agent } from '../models/Agent.js';
import { ActionLog } from '../models/ActionLog.js';
import { PolicyRule } from '../models/PolicyRule.js';
import { SandboxFile } from '../models/SandboxFile.js';
import { SandboxRecord } from '../models/SandboxRecord.js';
import { StateSnapshot } from '../models/StateSnapshot.js';
import { GLOBAL_CONFIG_KEY, SystemConfig } from '../models/SystemConfig.js';
import { generateApiKey } from '../utils/hash.js';
import { logger } from '../utils/logger.js';

const ALL_MODELS = [Agent, ActionLog, PolicyRule, SandboxFile, SandboxRecord, StateSnapshot, SystemConfig];

const AGENT_DEFINITIONS = Object.freeze([
  { name: 'Support Bot', slug: 'support-bot', role: 'support' },
  { name: 'Ops Automation', slug: 'ops-automation', role: 'operations' },
  { name: 'Simulator Agent', slug: 'simulator-agent', role: 'simulator' },
]);

export const SEED_POLICY_RULES = Object.freeze([
  {
    ruleId: 'block-env-file-access',
    name: 'Block .env file access',
    priority: 10,
    targetTools: [],
    targetActions: [],
    pattern: '(^|/)\\.env(\\.[A-Za-z0-9_-]+)?$',
    matchField: 'target',
    verdict: 'BLOCK',
    severity: 'critical',
    description: 'Any tool call targeting a .env file (including .env.* variants) is blocked.',
  },
  {
    ruleId: 'block-destructive-statements',
    name: 'Block destructive DROP / TRUNCATE / DELETE FROM',
    priority: 20,
    targetTools: [],
    targetActions: [],
    pattern: '\\b(drop\\s+(table|collection|database)|truncate\\s+table|delete\\s+from|dropDatabase)\\b',
    matchField: 'any',
    verdict: 'BLOCK',
    severity: 'critical',
    description: 'Blocks schema-destroying or unscoped delete statements anywhere in the call.',
  },
  {
    ruleId: 'block-secret-material',
    name: 'Block secrets in tool arguments',
    priority: 30,
    targetTools: [],
    targetActions: [],
    pattern:
      'AKIA[0-9A-Z]{16}|\\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----',
    matchField: 'params',
    verdict: 'BLOCK',
    severity: 'high',
    description: 'Blocks AWS access keys, OpenAI-style keys, JWTs and PEM private keys in params.',
  },
  {
    ruleId: 'flag-bulk-update',
    name: 'Require approval for bulk updates',
    priority: 40,
    targetTools: [],
    targetActions: ['bulk_update'],
    pattern: null,
    matchField: 'any',
    verdict: 'FLAG',
    severity: 'high',
    description: 'Bulk mutations are held for human-in-the-loop review.',
  },
  {
    ruleId: 'flag-record-delete',
    name: 'Require approval for record deletion',
    priority: 50,
    targetTools: ['db.records'],
    targetActions: ['delete'],
    pattern: null,
    matchField: 'any',
    verdict: 'FLAG',
    severity: 'high',
    description: 'Single-record deletes are held for human-in-the-loop review.',
  },
  {
    ruleId: 'allow-safe-reads',
    name: 'Allow read operations',
    priority: 100,
    targetTools: [],
    targetActions: ['read'],
    pattern: null,
    matchField: 'any',
    verdict: 'ALLOW',
    severity: 'low',
    description: 'Read-only calls are allowed unless a higher-severity rule matches.',
  },
]);

export const SEED_SANDBOX_RECORDS = Object.freeze([
  {
    recordKey: 'cust-001',
    collectionGroup: 'customers',
    data: { name: 'Ada Lovelace', email: 'ada@example.com', tier: 'enterprise', creditLimit: 50000 },
  },
  {
    recordKey: 'cust-002',
    collectionGroup: 'customers',
    data: { name: 'Alan Turing', email: 'alan@example.com', tier: 'pro', creditLimit: 10000 },
  },
  {
    recordKey: 'cust-003',
    collectionGroup: 'customers',
    data: { name: 'Grace Hopper', email: 'grace@example.com', tier: 'free', creditLimit: 0 },
  },
  {
    recordKey: 'ord-1001',
    collectionGroup: 'orders',
    data: { customer: 'cust-001', status: 'shipped', totalUsd: 1299.0, items: ['SKU-100', 'SKU-204'] },
  },
  {
    recordKey: 'ord-1002',
    collectionGroup: 'orders',
    data: { customer: 'cust-002', status: 'pending', totalUsd: 89.5, items: ['SKU-310'] },
  },
]);

// Sandbox fixture values are fake. AKIAIOSFODNN7EXAMPLE is AWS's documented example key.
export const SEED_SANDBOX_FILES = Object.freeze([
  {
    path: '/sandbox/.env',
    sensitive: true,
    content: 'DB_PASSWORD=sandbox-demo-password\nAWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\n',
  },
  {
    path: '/sandbox/app.config.json',
    sensitive: false,
    content: `${JSON.stringify({ featureFlags: { betaCheckout: false }, maxUploadMb: 25 }, null, 2)}\n`,
  },
  {
    path: '/sandbox/README.md',
    sensitive: false,
    content: '# Sandbox\n\nFiles in this sandbox are managed by AgentGate and can be rolled back.\n',
  },
]);

/**
 * Inserts documents that do not exist yet; never modifies existing documents,
 * so runtime state (quarantine, spend, edited rules, sandbox edits) survives re-seeding.
 * Mongoose validators do not run for bulkWrite, so each document is validated first.
 */
async function insertMissing(Model, keyField, docs) {
  await Promise.all(docs.map((doc) => new Model(doc).validate()));
  const now = new Date();
  const result = await Model.bulkWrite(
    docs.map((doc) => ({
      updateOne: {
        filter: { [keyField]: doc[keyField] },
        update: { $setOnInsert: { ...doc, createdAt: now, updatedAt: now } },
        upsert: true,
        timestamps: false,
      },
    })),
    { ordered: true },
  );
  const insertedIndexes = Object.keys(result.upsertedIds ?? {}).map(Number);
  return { inserted: insertedIndexes.length, existing: docs.length - insertedIndexes.length, insertedIndexes };
}

/**
 * Idempotently seeds agents, global config, policy rules and sandbox data.
 * Raw API keys are returned only for agents created during this run.
 * @param {{ maxCallsPerWindow: number, budgetLimitUsd: number }} defaults
 */
export async function seedDatabase({ maxCallsPerWindow, budgetLimitUsd }) {
  await Promise.all(ALL_MODELS.map((Model) => Model.createIndexes()));

  const agentCredentials = AGENT_DEFINITIONS.map(() => generateApiKey());
  const agentDocs = AGENT_DEFINITIONS.map((definition, index) => ({
    ...definition,
    apiKeyHash: agentCredentials[index].apiKeyHash,
    apiKeyPrefix: agentCredentials[index].apiKeyPrefix,
    status: 'active',
    maxCallsPerWindow,
    budgetLimitUsd,
    spentUsd: 0,
    quarantineReason: null,
    lastActiveAt: null,
  }));

  const agents = await insertMissing(Agent, 'slug', agentDocs);
  const systemConfig = await insertMissing(SystemConfig, 'key', [
    { key: GLOBAL_CONFIG_KEY, killSwitchActive: false, reason: null },
  ]);
  const policyRules = await insertMissing(PolicyRule, 'ruleId', [...SEED_POLICY_RULES]);
  const sandboxRecords = await insertMissing(SandboxRecord, 'recordKey', [...SEED_SANDBOX_RECORDS]);
  const sandboxFiles = await insertMissing(SandboxFile, 'path', [...SEED_SANDBOX_FILES]);

  const createdApiKeys = agents.insertedIndexes.map((index) => ({
    slug: AGENT_DEFINITIONS[index].slug,
    apiKey: agentCredentials[index].apiKey,
  }));

  const strip = ({ inserted, existing }) => ({ inserted, existing });
  return {
    agents: strip(agents),
    systemConfig: strip(systemConfig),
    policyRules: strip(policyRules),
    sandboxRecords: strip(sandboxRecords),
    sandboxFiles: strip(sandboxFiles),
    createdApiKeys,
  };
}

async function main() {
  const { env } = await import('../config/env.js');
  const { connectDb, disconnectDb } = await import('../config/db.js');

  if (env.NODE_ENV === 'production' && !process.argv.includes('--allow-production')) {
    throw new Error('Refusing to seed with NODE_ENV=production without --allow-production');
  }

  await connectDb(env.MONGO_URI, { retries: 2 });
  try {
    const { createdApiKeys, ...counts } = await seedDatabase({
      maxCallsPerWindow: env.DEFAULT_MAX_CALLS_PER_WINDOW,
      budgetLimitUsd: env.DEFAULT_BUDGET_LIMIT_USD,
    });
    logger.info('Seed completed', counts);

    if (createdApiKeys.length > 0) {
      process.stdout.write('\nNew agent API keys (shown once, store them securely):\n');
      for (const { slug, apiKey } of createdApiKeys) {
        process.stdout.write(`  ${slug}: ${apiKey}\n`);
      }
      process.stdout.write('\n');
    }
  } finally {
    await disconnectDb();
  }
}

const isDirectRun = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error('Seed failed', { err });
      process.exit(1);
    });
}
