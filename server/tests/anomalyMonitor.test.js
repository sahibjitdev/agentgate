import { describe, expect, it } from 'vitest';
import { buildCallFingerprint, evaluateAnomalies } from '../src/services/anomalyMonitor.js';
import { hashParams } from '../src/utils/hash.js';

const NOW = 1_700_000_000_000;

const baseAgent = () => ({
  maxCallsPerWindow: 5,
  budgetLimitUsd: 2.0,
  spentUsd: 0.5,
});

describe('anomalyMonitor', () => {
  it('builds identical fingerprints regardless of parameter key ordering', () => {
    const fp1 = buildCallFingerprint({ tool: 'db.records', target: 'cust-1', params: { a: 1, b: 2 } });
    const fp2 = buildCallFingerprint({ tool: 'db.records', target: 'cust-1', params: { b: 2, a: 1 } });
    const fpDifferentTarget = buildCallFingerprint({ tool: 'db.records', target: 'cust-2', params: { a: 1, b: 2 } });

    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fpDifferentTarget);
  });

  it('allows normal calls within rate, budget, and loop thresholds', () => {
    const call = { tool: 'db.records', target: 'cust-1', params: { id: 1 }, estimatedCostUsd: 0.25 };
    const recentCalls = [
      { tool: 'db.records', target: 'cust-1', params: { id: 1 }, createdAt: NOW - 10_000 },
      { tool: 'db.records', target: 'cust-2', params: { id: 2 }, createdAt: NOW - 5_000 },
    ];

    const res = evaluateAnomalies({
      agent: baseAgent(),
      call,
      recentCalls,
      config: { windowMs: 60_000, loopRepeatThreshold: 4, nowMs: NOW },
    });

    expect(res.allowed).toBe(true);
    expect(res.reason).toBeNull();
    expect(res.shouldQuarantine).toBe(false);
    expect(res.metrics.windowCallCount).toBe(3);
    expect(res.metrics.identicalCallCount).toBe(2);
    expect(res.metrics.projectedSpendUsd).toBe(0.75);
  });

  it('ignores calls outside the sliding window', () => {
    const call = { tool: 'db.records', target: 'cust-1', params: { id: 1 } };
    const expiredCalls = Array.from({ length: 10 }, (_, idx) => ({
      tool: 'db.records',
      target: 'cust-1',
      paramsHash: hashParams({ id: 1 }),
      createdAt: NOW - 61_000 - idx * 1000,
    }));

    const res = evaluateAnomalies({
      agent: baseAgent(),
      call,
      recentCalls: expiredCalls,
      config: { windowMs: 60_000, loopRepeatThreshold: 4, nowMs: NOW },
    });

    expect(res.allowed).toBe(true);
    expect(res.metrics.windowCallCount).toBe(1);
    expect(res.metrics.identicalCallCount).toBe(1);
  });

  it('detects runaway identical-call loops at threshold and requests quarantine with 423', () => {
    const call = { tool: 'db.records', target: 'cust-1', params: { q: 'same' } };
    const recentCalls = Array.from({ length: 3 }, (_, idx) => ({
      tool: 'db.records',
      target: 'cust-1',
      paramsHash: hashParams({ q: 'same' }),
      createdAt: NOW - (idx + 1) * 1000,
    }));

    const res = evaluateAnomalies({
      agent: { maxCallsPerWindow: 20, budgetLimitUsd: 10, spentUsd: 0 },
      call,
      recentCalls,
      config: { windowMs: 60_000, loopRepeatThreshold: 4, nowMs: NOW },
    });

    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('RUNAWAY_LOOP_DETECTED');
    expect(res.statusCode).toBe(423);
    expect(res.shouldQuarantine).toBe(true);
    expect(res.metrics.identicalCallCount).toBe(4);
  });

  it('blocks with 429 when sliding-window call count exceeds maxCallsPerWindow', () => {
    const recentCalls = Array.from({ length: 5 }, (_, idx) => ({
      tool: 'db.records',
      target: `cust-${idx}`,
      params: { idx },
      createdAt: NOW - idx * 1000,
    }));

    const res = evaluateAnomalies({
      agent: baseAgent(), // maxCallsPerWindow = 5 -> 6th call exceeds
      call: { tool: 'db.records', target: 'cust-99', params: { idx: 99 } },
      recentCalls,
      config: { windowMs: 60_000, loopRepeatThreshold: 4, nowMs: NOW, quarantineOnRateExceed: true },
    });

    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('RATE_LIMIT_EXCEEDED');
    expect(res.statusCode).toBe(429);
    expect(res.shouldQuarantine).toBe(true);
  });

  it('blocks with 429 when cumulative spentUsd + estimatedCostUsd exceeds budgetLimitUsd', () => {
    const exactFit = evaluateAnomalies({
      agent: { maxCallsPerWindow: 20, budgetLimitUsd: 0.3, spentUsd: 0.1 },
      call: { tool: 'db.records', target: 'cust-1', estimatedCostUsd: 0.2 }, // 0.1 + 0.2 float edge case
      recentCalls: [],
      config: { nowMs: NOW },
    });
    expect(exactFit.allowed).toBe(true);

    const overBudget = evaluateAnomalies({
      agent: { maxCallsPerWindow: 20, budgetLimitUsd: 2.0, spentUsd: 1.8 },
      call: { tool: 'db.records', target: 'cust-1', estimatedCostUsd: 0.25 },
      recentCalls: [],
      config: { nowMs: NOW },
    });
    expect(overBudget.allowed).toBe(false);
    expect(overBudget.reason).toBe('BUDGET_LIMIT_EXCEEDED');
    expect(overBudget.statusCode).toBe(429);
  });

  it('fails closed on invalid input structures or negative limits', () => {
    expect(evaluateAnomalies(null).allowed).toBe(false);
    expect(
      evaluateAnomalies({
        agent: { maxCallsPerWindow: 0, budgetLimitUsd: 5 },
        call: { tool: 'db.records' },
        recentCalls: [],
      }).allowed,
    ).toBe(false);
    expect(
      evaluateAnomalies({
        agent: baseAgent(),
        call: { tool: 'db.records', estimatedCostUsd: -1 },
        recentCalls: [],
      }).allowed,
    ).toBe(false);
  });
});
