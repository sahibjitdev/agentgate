import { stableStringify } from '../utils/hash.js';

export const MAX_REGEX_PATTERN_LENGTH = 512;
export const MAX_SUBJECT_LENGTH = 65_536;

const VERDICT_RANK = Object.freeze({
  ALLOW: 1,
  FLAG: 2,
  BLOCK: 3,
});

const VALID_MATCH_FIELDS = new Set(['params', 'target', 'any']);

/**
 * Safely compiles a policy rule regex pattern.
 * Rejects non-strings, patterns longer than MAX_REGEX_PATTERN_LENGTH, or invalid syntax.
 * @param {string} pattern
 * @returns {{ ok: true, regex: RegExp } | { ok: false, reason: string }}
 */
export function compilePolicyRegex(pattern) {
  if (typeof pattern !== 'string') {
    return { ok: false, reason: 'INVALID_PATTERN_TYPE' };
  }
  if (pattern.length > MAX_REGEX_PATTERN_LENGTH) {
    return { ok: false, reason: 'PATTERN_TOO_LONG' };
  }
  try {
    return { ok: true, regex: new RegExp(pattern, 'i') };
  } catch {
    return { ok: false, reason: 'MALFORMED_REGEX' };
  }
}

function matchesListFilter(list, candidate) {
  if (list === undefined || list === null) return true;
  if (!Array.isArray(list)) return null; // Signals malformed rule
  if (list.length === 0) return true;
  return list.some(
    (item) => typeof item === 'string' && (item === '*' || item === candidate),
  );
}

function buildMatchSubjects(call) {
  const tool = typeof call.tool === 'string' ? call.tool : '';
  const action = typeof call.action === 'string' ? call.action : '';
  const target = typeof call.target === 'string' ? call.target : '';
  const paramsText = stableStringify(call.params ?? {});

  const anyText = `${tool}\n${action}\n${target}\n${paramsText}`;
  if (
    target.length > MAX_SUBJECT_LENGTH ||
    paramsText.length > MAX_SUBJECT_LENGTH ||
    anyText.length > MAX_SUBJECT_LENGTH
  ) {
    throw new RangeError('Call payload exceeds maximum policy inspection size');
  }

  return { target, params: paramsText, any: anyText };
}

/**
 * Deterministically evaluates a normalized tool call against policy rules.
 * Pure function: zero DB queries, zero network calls.
 *
 * Rules:
 * - Only rules with `enabled !== false` are evaluated.
 * - Sorted by `priority` ascending (ties broken by `ruleId` lexicographically).
 * - Highest-severity verdict wins across all matching rules: `BLOCK > FLAG > ALLOW`.
 * - If no rules match, returns `defaultVerdict` (defaults to `'ALLOW'`).
 * - Any malformed active rule, invalid verdict, oversized payload, or unexpected error
 *   fails closed with `decision: 'BLOCK'`.
 *
 * @param {{ tool: string, action: string, target?: string, params?: unknown }} call
 * @param {Array<Record<string, unknown>>} rules
 * @param {{ defaultVerdict?: 'ALLOW' | 'FLAG' | 'BLOCK' }} [options]
 * @returns {{
 *   decision: 'ALLOW' | 'FLAG' | 'BLOCK',
 *   matchedRuleIds: string[],
 *   reason: string
 * }}
 */
export function evaluatePolicies(call, rules, options = {}) {
  try {
    if (!call || typeof call !== 'object') {
      return { decision: 'BLOCK', matchedRuleIds: [], reason: 'INVALID_CALL_PAYLOAD' };
    }
    if (typeof call.tool !== 'string' || call.tool.trim() === '') {
      return { decision: 'BLOCK', matchedRuleIds: [], reason: 'INVALID_CALL_TOOL' };
    }
    if (typeof call.action !== 'string' || call.action.trim() === '') {
      return { decision: 'BLOCK', matchedRuleIds: [], reason: 'INVALID_CALL_ACTION' };
    }
    if (!Array.isArray(rules)) {
      return { decision: 'BLOCK', matchedRuleIds: [], reason: 'INVALID_RULES_LIST' };
    }

    const defaultVerdict = options.defaultVerdict ?? 'ALLOW';
    if (!Object.hasOwn(VERDICT_RANK, defaultVerdict)) {
      return { decision: 'BLOCK', matchedRuleIds: [], reason: 'INVALID_DEFAULT_VERDICT' };
    }

    const subjects = buildMatchSubjects(call);

    const activeRules = rules
      .filter((rule) => {
        if (!rule || typeof rule !== 'object') {
          throw new TypeError('Malformed rule entry');
        }
        return rule.enabled !== false;
      })
      .slice()
      .sort((a, b) => {
        const prioA = typeof a.priority === 'number' && Number.isFinite(a.priority) ? a.priority : Number.MAX_SAFE_INTEGER;
        const prioB = typeof b.priority === 'number' && Number.isFinite(b.priority) ? b.priority : Number.MAX_SAFE_INTEGER;
        if (prioA !== prioB) return prioA - prioB;
        return String(a.ruleId ?? '').localeCompare(String(b.ruleId ?? ''));
      });

    const matchedRules = [];

    for (const rule of activeRules) {
      const ruleId = typeof rule.ruleId === 'string' && rule.ruleId.trim() !== '' ? rule.ruleId : null;
      if (!ruleId || !Object.hasOwn(VERDICT_RANK, rule.verdict)) {
        return {
          decision: 'BLOCK',
          matchedRuleIds: ruleId ? [ruleId] : [],
          reason: `POLICY_EVALUATION_ERROR:INVALID_RULE:${ruleId ?? 'unknown'}`,
        };
      }

      const toolMatch = matchesListFilter(rule.targetTools, call.tool);
      const actionMatch = matchesListFilter(rule.targetActions, call.action);
      if (toolMatch === null || actionMatch === null) {
        return {
          decision: 'BLOCK',
          matchedRuleIds: [ruleId],
          reason: `POLICY_EVALUATION_ERROR:INVALID_TARGET_LIST:${ruleId}`,
        };
      }

      // Compile/validate pattern BEFORE continuing on tool/action filter so malformed
      // regexes in active rules always fail closed deterministically.
      let compiledRegex = null;
      if (rule.pattern !== null && rule.pattern !== undefined && rule.pattern !== '') {
        const compiled = compilePolicyRegex(rule.pattern);
        if (!compiled.ok) {
          return {
            decision: 'BLOCK',
            matchedRuleIds: [ruleId],
            reason: `POLICY_EVALUATION_ERROR:${compiled.reason}:${ruleId}`,
          };
        }
        compiledRegex = compiled.regex;
      }

      const matchField = rule.matchField ?? 'any';
      if (!VALID_MATCH_FIELDS.has(matchField)) {
        return {
          decision: 'BLOCK',
          matchedRuleIds: [ruleId],
          reason: `POLICY_EVALUATION_ERROR:INVALID_MATCH_FIELD:${ruleId}`,
        };
      }

      if (!toolMatch || !actionMatch) {
        continue;
      }

      if (compiledRegex && !compiledRegex.test(subjects[matchField])) {
        continue;
      }

      matchedRules.push({ ruleId, verdict: rule.verdict, name: rule.name });
    }

    if (matchedRules.length === 0) {
      return {
        decision: defaultVerdict,
        matchedRuleIds: [],
        reason: `DEFAULT_${defaultVerdict}`,
      };
    }

    let winningRule = matchedRules[0];
    for (const candidate of matchedRules) {
      if (VERDICT_RANK[candidate.verdict] > VERDICT_RANK[winningRule.verdict]) {
        winningRule = candidate;
      }
    }

    return {
      decision: winningRule.verdict,
      matchedRuleIds: matchedRules.map((r) => r.ruleId),
      reason: `MATCHED_RULE:${winningRule.ruleId}`,
    };
  } catch {
    return {
      decision: 'BLOCK',
      matchedRuleIds: [],
      reason: 'POLICY_ENGINE_FAIL_CLOSED',
    };
  }
}
