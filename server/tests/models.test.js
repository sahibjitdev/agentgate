import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActionLog, ImmutableActionLogError } from '../src/models/ActionLog.js';
import { Agent } from '../src/models/Agent.js';
import { PolicyRule } from '../src/models/PolicyRule.js';
import { isSafeSandboxPath, SandboxFile } from '../src/models/SandboxFile.js';
import { generateApiKey, hashParams } from '../src/utils/hash.js';
import { connectTestDb, dropTestDb } from './helpers/db.js';

const baseLog = () => ({
  traceId: 'trace-1',
  protocol: 'rest',
  tool: 'db.records',
  action: 'bulk_update',
  target: 'customers',
  params: { set: { tier: 'pro' } },
  paramsHash: hashParams({ set: { tier: 'pro' } }),
  decision: 'FLAG',
  approvalStatus: 'pending',
  statusCode: 202,
});

describe('models', () => {
  beforeAll(async () => {
    await connectTestDb('models');
    await ActionLog.createIndexes();
  });

  afterAll(async () => {
    await dropTestDb();
  });

  describe('ActionLog append-only guard', () => {
    it('allows updating HITL decision fields', async () => {
      const log = await ActionLog.create(baseLog());
      await ActionLog.updateOne(
        { _id: log._id },
        { $set: { approvalStatus: 'approved', reviewedAt: new Date(), reviewedBy: 'admin', reviewNote: 'ok' } },
      );
      const updated = await ActionLog.findById(log._id).lean();
      expect(updated.approvalStatus).toBe('approved');
      expect(updated.reviewNote).toBe('ok');
    });

    it('rejects query updates to immutable fields', async () => {
      const log = await ActionLog.create(baseLog());
      await expect(ActionLog.updateOne({ _id: log._id }, { $set: { decision: 'ALLOW' } })).rejects.toThrow(
        ImmutableActionLogError,
      );
      await expect(
        ActionLog.findOneAndUpdate({ _id: log._id }, { 'params.set.tier': 'free' }),
      ).rejects.toThrow(ImmutableActionLogError);
      await expect(
        ActionLog.updateOne({ _id: log._id }, { $set: { approvalStatus: 'denied' } }, { upsert: true }),
      ).rejects.toThrow(ImmutableActionLogError);
      await expect(
        ActionLog.updateMany({}, [{ $set: { decision: 'ALLOW' } }], { updatePipeline: true }),
      ).rejects.toThrow(ImmutableActionLogError);
      const unchanged = await ActionLog.findById(log._id).lean();
      expect(unchanged.decision).toBe('FLAG');
    });

    it('rejects document saves that modify immutable fields', async () => {
      const log = await ActionLog.create(baseLog());
      log.reason = 'tampered';
      await expect(log.save()).rejects.toThrow(ImmutableActionLogError);
    });

    it('rejects deletes and replacements', async () => {
      const log = await ActionLog.create(baseLog());
      await expect(ActionLog.deleteOne({ _id: log._id })).rejects.toThrow(ImmutableActionLogError);
      await expect(ActionLog.deleteMany({})).rejects.toThrow(ImmutableActionLogError);
      await expect(log.deleteOne()).rejects.toThrow(ImmutableActionLogError);
      await expect(ActionLog.replaceOne({ _id: log._id }, baseLog())).rejects.toThrow(ImmutableActionLogError);
      expect(await ActionLog.exists({ _id: log._id })).toBeTruthy();
    });
  });

  describe('Agent', () => {
    it('never serializes apiKeyHash and excludes it from default queries', async () => {
      const { apiKeyHash, apiKeyPrefix } = generateApiKey();
      const agent = await Agent.create({
        name: 'Test Agent',
        slug: 'test-agent',
        apiKeyHash,
        apiKeyPrefix,
        role: 'test',
        maxCallsPerWindow: 10,
        budgetLimitUsd: 1,
      });
      expect(agent.toJSON()).not.toHaveProperty('apiKeyHash');
      const fetched = await Agent.findById(agent._id);
      expect(fetched.apiKeyHash).toBeUndefined();
      const withHash = await Agent.findById(agent._id).select('+apiKeyHash');
      expect(withHash.apiKeyHash).toBe(apiKeyHash);
    });
  });

  describe('PolicyRule', () => {
    it('rejects invalid and overly long regex patterns', async () => {
      const base = { ruleId: 'bad-regex', name: 'Bad', priority: 1, verdict: 'BLOCK', severity: 'high' };
      await expect(new PolicyRule({ ...base, pattern: '([a-z' }).validate()).rejects.toThrow(/pattern/);
      await expect(new PolicyRule({ ...base, pattern: 'a'.repeat(513) }).validate()).rejects.toThrow(/pattern/);
      await expect(new PolicyRule({ ...base, pattern: '^safe$' }).validate()).resolves.toBeUndefined();
    });
  });

  describe('SandboxFile', () => {
    it('accepts only normalized paths inside /sandbox/', async () => {
      expect(isSafeSandboxPath('/sandbox/.env')).toBe(true);
      expect(isSafeSandboxPath('/sandbox/config/app.json')).toBe(true);
      expect(isSafeSandboxPath('/sandbox/../etc/passwd')).toBe(false);
      expect(isSafeSandboxPath('/sandbox//double')).toBe(false);
      expect(isSafeSandboxPath('/etc/passwd')).toBe(false);
      expect(isSafeSandboxPath('/sandbox/')).toBe(false);
      expect(isSafeSandboxPath('/sandbox/a\\b')).toBe(false);
      await expect(new SandboxFile({ path: '/sandbox/../x' }).validate()).rejects.toThrow(/path/);
    });
  });
});
