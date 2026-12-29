import { hashParams, sha256 } from '../utils/hash.js';

const EPSILON_USD = 1e-9;

/**
 * Computes a deterministic fingerprint for `(tool, target, paramsHash)`.
 * Accepts a precomputed `paramsHash` when available to avoid double hashing.
 * @param {{ tool?: string, target?: string, params?: unknown, paramsHash?: string }} call
 * @returns {string}
 */
export function buildCallFingerprint(call) {
  const tool = typeof call?.tool === 'string' ? call.tool.trim() : '';
  const target = typeof call?.target === 'string' ? call.target : '';
  const pHash =
    typeof call?.paramsHash === 'string' && /^[a-f0-9]{64}$/.test(call.paramsHash)
      ? call.paramsHash
      : hashParams(call?.params ?? {});
  return sha256(`${tool}\u0000${target}\u0000${pHash}`);
}

function toTimestampMs(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') return Date.parse(value);
  return Number.NaN;
}

/**
 * Pure behavioral anomaly evaluator:
 * 1. Repeated identical call/loop detection within the sliding window (`423`, auto-quarantine).
 * 2. Sliding-window call rate cap (`429`, optional auto-quarantine).
 * 3. Per-agent estimated dollar budget cap (`429`, optional auto-quarantine).
 *
 * Fails closed (`allowed: false`, status `423`) on invalid inputs or unexpected errors.
 *
 * @param {{
 *   agent: { maxCallsPerWindow: number, budgetLimitUsd: number, spentUsd?: number },
 *   call: { tool: string, target?: string, params?: unknown, paramsHash?: string, estimatedCostUsd?: number },
 *   recentCalls: Array<{ tool: string, target?: string, params?: unknown, paramsHash?: string, createdAt?: Date | string | number }>,
 *   config?: {
 *     windowMs?: number,
 *     loopRepeatThreshold?: number,
 *     nowMs?: number,
 *     quarantineOnRateExceed?: boolean,
 *     quarantineOnBudgetExceed?: boolean,
 *     quarantineOnLoop?: boolean
 *   }
 * }} input
 * @returns {{
 *   allowed: boolean,
 *   reason: string | null,
 *   statusCode: number | null,
 *   shouldQuarantine: boolean,
 *   metrics: {
 *     windowCallCount: number,
 *     identicalCallCount: number,
 *     projectedSpendUsd: number,
 *     fingerprint: string
 *   }
 * }}
 */
export function evaluateAnomalies(input) {
  try {
    if (!input || typeof input !== 'object') {
      return failClosed('INVALID_ANOMALY_INPUT');
    }
    const { agent, call, recentCalls, config = {} } = input;

    if (!agent || typeof agent !== 'object' || !call || typeof call !== 'object' || !Array.isArray(recentCalls)) {
      return failClosed('INVALID_ANOMALY_ARGUMENTS');
    }

    const maxCallsPerWindow = agent.maxCallsPerWindow;
    const budgetLimitUsd = agent.budgetLimitUsd;
    const spentUsd = agent.spentUsd ?? 0;
    const estimatedCostUsd = call.estimatedCostUsd ?? 0;

    if (
      typeof maxCallsPerWindow !== 'number' ||
      !Number.isInteger(maxCallsPerWindow) ||
      maxCallsPerWindow < 1 ||
      typeof budgetLimitUsd !== 'number' ||
      !Number.isFinite(budgetLimitUsd) ||
      budgetLimitUsd < 0 ||
      typeof spentUsd !== 'number' ||
      !Number.isFinite(spentUsd) ||
      spentUsd < 0 ||
      typeof estimatedCostUsd !== 'number' ||
      !Number.isFinite(estimatedCostUsd) ||
      estimatedCostUsd < 0
    ) {
      return failClosed('INVALID_AGENT_OR_COST_LIMITS');
    }

    const windowMs = config.windowMs ?? 60_000;
    const loopRepeatThreshold = config.loopRepeatThreshold ?? 4;
    const nowMs = config.nowMs ?? Date.now();
    const quarantineOnLoop = config.quarantineOnLoop ?? true;
    const quarantineOnRateExceed = config.quarantineOnRateExceed ?? false;
    const quarantineOnBudgetExceed = config.quarantineOnBudgetExceed ?? false;

    if (
      typeof windowMs !== 'number' ||
      !Number.isFinite(windowMs) ||
      windowMs <= 0 ||
      typeof loopRepeatThreshold !== 'number' ||
      !Number.isInteger(loopRepeatThreshold) ||
      loopRepeatThreshold < 2 ||
      typeof nowMs !== 'number' ||
      !Number.isFinite(nowMs)
    ) {
      return failClosed('INVALID_ANOMALY_CONFIG');
    }

    const windowStartMs = nowMs - windowMs;
    const currentFingerprint = buildCallFingerprint(call);

    let priorWindowCalls = 0;
    let priorIdenticalCalls = 0;

    for (const entry of recentCalls) {
      if (!entry || typeof entry !== 'object') {
        return failClosed('INVALID_RECENT_CALL_ENTRY');
      }
      const ts = toTimestampMs(entry.createdAt);
      if (ts !== null) {
        if (Number.isNaN(ts)) return failClosed('INVALID_RECENT_CALL_TIMESTAMP');
        if (ts < windowStartMs || ts > nowMs + 5_000) continue;
      }

      priorWindowCalls += 1;
      if (buildCallFingerprint(entry) === currentFingerprint) {
        priorIdenticalCalls += 1;
      }
    }

    const windowCallCount = priorWindowCalls + 1;
    const identicalCallCount = priorIdenticalCalls + 1;
    const projectedSpendUsd = Number((spentUsd + estimatedCostUsd).toFixed(6));

    const metrics = {
      windowCallCount,
      identicalCallCount,
      projectedSpendUsd,
      fingerprint: currentFingerprint,
    };

    if (identicalCallCount >= loopRepeatThreshold) {
      return {
        allowed: false,
        reason: 'RUNAWAY_LOOP_DETECTED',
        statusCode: 423,
        shouldQuarantine: Boolean(quarantineOnLoop),
        metrics,
      };
    }

    if (windowCallCount > maxCallsPerWindow) {
      return {
        allowed: false,
        reason: 'RATE_LIMIT_EXCEEDED',
        statusCode: 429,
        shouldQuarantine: Boolean(quarantineOnRateExceed),
        metrics,
      };
    }

    if (spentUsd + estimatedCostUsd > budgetLimitUsd + EPSILON_USD) {
      return {
        allowed: false,
        reason: 'BUDGET_LIMIT_EXCEEDED',
        statusCode: 429,
        shouldQuarantine: Boolean(quarantineOnBudgetExceed),
        metrics,
      };
    }

    return {
      allowed: true,
      reason: null,
      statusCode: null,
      shouldQuarantine: false,
      metrics,
    };
  } catch {
    return failClosed('ANOMALY_MONITOR_FAIL_CLOSED');
  }
}

function failClosed(reason) {
  return {
    allowed: false,
    reason,
    statusCode: 423,
    shouldQuarantine: false,
    metrics: {
      windowCallCount: 0,
      identicalCallCount: 0,
      projectedSpendUsd: 0,
      fingerprint: '',
    },
  };
}
