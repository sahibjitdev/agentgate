import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Agent } from '../src/models/Agent.js';
import { PolicyRule } from '../src/models/PolicyRule.js';
import { SandboxFile } from '../src/models/SandboxFile.js';
import { SandboxRecord } from '../src/models/SandboxRecord.js';
import { SystemConfig } from '../src/models/SystemConfig.js';
import {
  SEED_POLICY_RULES,
  SEED_SANDBOX_FILES,
  SEED_SANDBOX_RECORDS,
  seedDatabase,
} from '../src/seed/seed.js';
import { sha256 } from '../src/utils/hash.js';
import { connectTestDb, dropTestDb } from './helpers/db.js';

const DEFAULTS = { maxCallsPerWindow: 20, budgetLimitUsd: 5 };

async function counts() {
  const [agents, configs, rules, records, files] = await Promise.all([
    Agent.countDocuments(),
    SystemConfig.countDocuments(),
    PolicyRule.countDocuments(),
    SandboxRecord.countDocuments(),
    SandboxFile.countDocuments(),
  ]);
  return { agents, configs, rules, records, files };
}

describe('seedDatabase', () => {
  beforeAll(async () => {
    await connectTestDb('seed');
  });

  afterAll(async () => {
    await dropTestDb();
  });

  it('seeds all collections and returns raw keys only for new agents', async () => {
    const summary = await seedDatabase(DEFAULTS);

    expect(summary.agents).toEqual({ inserted: 3, existing: 0 });
    expect(summary.systemConfig).toEqual({ inserted: 1, existing: 0 });
    expect(summary.policyRules.inserted).toBe(SEED_POLICY_RULES.length);
    expect(summary.sandboxRecords.inserted).toBe(SEED_SANDBOX_RECORDS.length);
    expect(summary.sandboxFiles.inserted).toBe(SEED_SANDBOX_FILES.length);
    expect(summary.createdApiKeys).toHaveLength(3);

    for (const { slug, apiKey } of summary.createdApiKeys) {
      const agent = await Agent.findOne({ slug }).select('+apiKeyHash').lean();
      expect(agent.apiKeyHash).toBe(sha256(apiKey));
      expect(agent.apiKeyHash).not.toBe(apiKey);
      expect(agent.createdAt).toBeInstanceOf(Date);
    }

    const config = await SystemConfig.findOne({ key: 'global' }).lean();
    expect(config.killSwitchActive).toBe(false);
  });

  it('is idempotent and preserves runtime state on re-run', async () => {
    const before = await counts();
    await Agent.updateOne({ slug: 'support-bot' }, { $set: { status: 'quarantined', spentUsd: 2.5 } });
    const hashBefore = (await Agent.findOne({ slug: 'support-bot' }).select('+apiKeyHash').lean()).apiKeyHash;

    const summary = await seedDatabase(DEFAULTS);

    expect(summary.agents).toEqual({ inserted: 0, existing: 3 });
    expect(summary.policyRules.inserted).toBe(0);
    expect(summary.sandboxRecords.inserted).toBe(0);
    expect(summary.sandboxFiles.inserted).toBe(0);
    expect(summary.createdApiKeys).toEqual([]);
    expect(await counts()).toEqual(before);

    const agent = await Agent.findOne({ slug: 'support-bot' }).select('+apiKeyHash').lean();
    expect(agent.status).toBe('quarantined');
    expect(agent.spentUsd).toBe(2.5);
    expect(agent.apiKeyHash).toBe(hashBefore);
  });

  it('seeds policy rules with compilable patterns', () => {
    for (const rule of SEED_POLICY_RULES) {
      if (rule.pattern) expect(() => new RegExp(rule.pattern, 'i')).not.toThrow();
    }
    const envRule = new RegExp(SEED_POLICY_RULES.find((r) => r.ruleId === 'block-env-file-access').pattern, 'i');
    expect(envRule.test('/sandbox/.env')).toBe(true);
    expect(envRule.test('/sandbox/.env.local')).toBe(true);
    expect(envRule.test('/sandbox/environment.json')).toBe(false);

    const secretRule = new RegExp(SEED_POLICY_RULES.find((r) => r.ruleId === 'block-secret-material').pattern, 'i');
    expect(secretRule.test('AKIAIOSFODNN7EXAMPLE')).toBe(true);
    expect(secretRule.test('risk-assessment-for-customer-accounts')).toBe(false);
  });
});
