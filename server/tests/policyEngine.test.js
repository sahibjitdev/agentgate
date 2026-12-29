import { describe, expect, it } from 'vitest';
import { SEED_POLICY_RULES } from '../src/seed/seed.js';
import {
  compilePolicyRegex,
  evaluatePolicies,
  MAX_REGEX_PATTERN_LENGTH,
} from '../src/services/policyEngine.js';

describe('policyEngine', () => {
  describe('starter seed rule alignment', () => {
    it('blocks .env target access, destructive statements, and secret material', () => {
      const envRes = evaluatePolicies(
        { tool: 'fs.files', action: 'read', target: '/sandbox/.env', params: {} },
        SEED_POLICY_RULES,
      );
      expect(envRes.decision).toBe('BLOCK');
      expect(envRes.matchedRuleIds).toContain('block-env-file-access');

      const dropRes = evaluatePolicies(
        { tool: 'db.records', action: 'delete', target: 'customers', params: { sql: 'DROP TABLE customers' } },
        SEED_POLICY_RULES,
      );
      expect(dropRes.decision).toBe('BLOCK');
      expect(dropRes.matchedRuleIds).toContain('block-destructive-statements');

      const secretRes = evaluatePolicies(
        { tool: 'db.records', action: 'write', target: 'cust-009', params: { awsKey: 'AKIAIOSFODNN7EXAMPLE' } },
        SEED_POLICY_RULES,
      );
      expect(secretRes.decision).toBe('BLOCK');
      expect(secretRes.matchedRuleIds).toContain('block-secret-material');
    });

    it('flags bulk updates and single record deletes for HITL review', () => {
      const bulkRes = evaluatePolicies(
        { tool: 'db.records', action: 'bulk_update', target: 'customers', params: { set: { tier: 'pro' } } },
        SEED_POLICY_RULES,
      );
      expect(bulkRes.decision).toBe('FLAG');
      expect(bulkRes.matchedRuleIds).toEqual(['flag-bulk-update']);

      const delRes = evaluatePolicies(
        { tool: 'db.records', action: 'delete', target: 'cust-001', params: { recordKey: 'cust-001' } },
        SEED_POLICY_RULES,
      );
      expect(delRes.decision).toBe('FLAG');
      expect(delRes.matchedRuleIds).toEqual(['flag-record-delete']);
    });

    it('allows safe read operations when no blocking or flagging rule matches', () => {
      const readRes = evaluatePolicies(
        { tool: 'db.records', action: 'read', target: 'cust-001', params: { recordKey: 'cust-001' } },
        SEED_POLICY_RULES,
      );
      expect(readRes.decision).toBe('ALLOW');
      expect(readRes.matchedRuleIds).toEqual(['allow-safe-reads']);
    });
  });

  describe('severity precedence and priority ordering', () => {
    it('enforces BLOCK > FLAG > ALLOW even when ALLOW has higher priority (lower number)', () => {
      const rules = [
        {
          ruleId: 'prio-1-allow',
          name: 'Allow all reads first',
          enabled: true,
          priority: 1,
          targetTools: ['*'],
          targetActions: ['read'],
          verdict: 'ALLOW',
        },
        {
          ruleId: 'prio-50-flag',
          name: 'Flag customer reads',
          enabled: true,
          priority: 50,
          targetTools: ['db.records'],
          targetActions: ['read'],
          pattern: 'cust-',
          matchField: 'target',
          verdict: 'FLAG',
        },
        {
          ruleId: 'prio-200-block',
          name: 'Block VIP customer',
          enabled: true,
          priority: 200,
          targetTools: ['db.records'],
          targetActions: ['read'],
          pattern: 'cust-vip',
          matchField: 'target',
          verdict: 'BLOCK',
        },
      ];

      const vip = evaluatePolicies(
        { tool: 'db.records', action: 'read', target: 'cust-vip-1', params: {} },
        rules,
      );
      expect(vip.decision).toBe('BLOCK');
      expect(vip.matchedRuleIds).toEqual(['prio-1-allow', 'prio-50-flag', 'prio-200-block']);
      expect(vip.reason).toBe('MATCHED_RULE:prio-200-block');

      const regularCust = evaluatePolicies(
        { tool: 'db.records', action: 'read', target: 'cust-001', params: {} },
        rules,
      );
      expect(regularCust.decision).toBe('FLAG');
      expect(regularCust.matchedRuleIds).toEqual(['prio-1-allow', 'prio-50-flag']);
    });

    it('skips disabled rules and respects matchField scoping', () => {
      const rules = [
        {
          ruleId: 'disabled-block',
          name: 'Disabled block',
          enabled: false,
          priority: 1,
          verdict: 'BLOCK',
        },
        {
          ruleId: 'target-only-rule',
          name: 'Match secret word in target only',
          enabled: true,
          priority: 10,
          pattern: 'restricted',
          matchField: 'target',
          verdict: 'BLOCK',
        },
      ];

      // 'restricted' is in params, not target -> should not match target-only-rule
      const res = evaluatePolicies(
        { tool: 'db.records', action: 'read', target: 'cust-001', params: { note: 'restricted' } },
        rules,
      );
      expect(res.decision).toBe('ALLOW');
      expect(res.matchedRuleIds).toEqual([]);
      expect(res.reason).toBe('DEFAULT_ALLOW');
    });
  });

  describe('regex safety and fail-closed invariants', () => {
    it('rejects malformed or overly long regexes in compilePolicyRegex', () => {
      expect(compilePolicyRegex('([unclosed').ok).toBe(false);
      expect(compilePolicyRegex('a'.repeat(MAX_REGEX_PATTERN_LENGTH + 1))).toEqual({
        ok: false,
        reason: 'PATTERN_TOO_LONG',
      });
      expect(compilePolicyRegex(123).ok).toBe(false);
      expect(compilePolicyRegex('^cust-[0-9]+$').ok).toBe(true);
    });

    it('fails closed (BLOCK) when an active rule has a malformed or overly long regex', () => {
      const badRegexRules = [
        {
          ruleId: 'broken-rule',
          name: 'Broken regex',
          enabled: true,
          priority: 10,
          targetTools: ['other.tool'],
          pattern: '(?invalid',
          verdict: 'ALLOW',
        },
      ];
      const res = evaluatePolicies(
        { tool: 'db.records', action: 'read', target: 'cust-001', params: {} },
        badRegexRules,
      );
      expect(res.decision).toBe('BLOCK');
      expect(res.reason).toContain('MALFORMED_REGEX');
    });

    it('fails closed (BLOCK) on invalid call objects, circular params, or throwing getters', () => {
      expect(evaluatePolicies(null, []).decision).toBe('BLOCK');
      expect(evaluatePolicies({ tool: '', action: 'read' }, []).decision).toBe('BLOCK');
      expect(evaluatePolicies({ tool: 'db.records', action: 'read' }, null).decision).toBe('BLOCK');

      const cyclic = {};
      cyclic.self = cyclic;
      expect(
        evaluatePolicies({ tool: 'db.records', action: 'read', params: cyclic }, SEED_POLICY_RULES).decision,
      ).toBe('BLOCK');

      const poisonedRule = {};
      Object.defineProperty(poisonedRule, 'enabled', {
        get() {
          throw new Error('unexpected getter crash');
        },
      });
      const poisonedRes = evaluatePolicies(
        { tool: 'db.records', action: 'read', target: 'cust-001', params: {} },
        [poisonedRule],
      );
      expect(poisonedRes.decision).toBe('BLOCK');
      expect(poisonedRes.reason).toBe('POLICY_ENGINE_FAIL_CLOSED');
    });
  });
});
