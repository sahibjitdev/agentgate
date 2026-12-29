import { isPlainObject } from '../utils/object.js';

export const REDACTION_TOKEN = '[REDACTED]';
export const MAX_SCAN_DEPTH = 64;
export const MAX_SCAN_STRING_LENGTH = 262_144;
export const MAX_SCAN_NODES = 10_000;

const SENSITIVE_OBJECT_KEY_PATTERN =
  /^(?:password|passwd|pwd|secret|api[-_]?key|access[-_]?token|auth[-_]?token|refresh[-_]?token|private[-_]?key|client[-_]?secret|authorization)$/i;

const ENV_PATH_PATTERN = /(?:^|[/\\])\.env(?:\.[A-Za-z0-9_-]+)?(?:$|[/\\?#])/i;

const SECRET_DETECTORS = Object.freeze([
  {
    id: 'AWS_ACCESS_KEY',
    createRegex: () => /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replace: () => REDACTION_TOKEN,
  },
  {
    id: 'OPENAI_API_KEY',
    createRegex: () => /\bsk-(?:proj-|svcacct-|admin-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
    replace: () => REDACTION_TOKEN,
  },
  {
    id: 'ANTHROPIC_API_KEY',
    createRegex: () => /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
    replace: () => REDACTION_TOKEN,
  },
  {
    id: 'GITHUB_TOKEN',
    createRegex: () => /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g,
    replace: () => REDACTION_TOKEN,
  },
  {
    id: 'JWT_TOKEN',
    createRegex: () => /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replace: () => REDACTION_TOKEN,
  },
  {
    id: 'PRIVATE_KEY_BLOCK',
    createRegex: () =>
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => REDACTION_TOKEN,
  },
  {
    id: 'BEARER_TOKEN',
    createRegex: () => /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}/gi,
    replace: (_match, prefix) => `${prefix}${REDACTION_TOKEN}`,
  },
  {
    id: 'GENERIC_CREDENTIAL',
    createRegex: () =>
      /\b((?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\s*[:=]\s*)(['"]?)([^\s'",;&]{6,})\2/gi,
    replace: (match, prefix, quote, value) => {
      if (value === REDACTION_TOKEN) return match;
      return `${prefix}${quote}${REDACTION_TOKEN}${quote}`;
    },
  },
  {
    id: 'PII_SSN',
    createRegex: () => /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g,
    replace: () => REDACTION_TOKEN,
  },
]);

/**
 * Checks whether a target or string references a `.env` file path.
 * Pure, deterministic, zero I/O.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isEnvFilePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SCAN_STRING_LENGTH) {
    return false;
  }
  return ENV_PATH_PATTERN.test(value.trim());
}

function scanString(text, path, findings, checkEnvPaths) {
  if (text.length > MAX_SCAN_STRING_LENGTH) {
    findings.push({ type: 'SCAN_LIMIT_EXCEEDED', path, detail: 'String exceeds max scan length' });
    return { redactedText: REDACTION_TOKEN, changed: true };
  }

  let current = text;
  let changed = false;

  if (checkEnvPaths && isEnvFilePath(current)) {
    findings.push({ type: 'ENV_FILE_PATH', path });
  }

  for (const detector of SECRET_DETECTORS) {
    const detectRe = detector.createRegex();
    if (detectRe.test(current)) {
      // For GENERIC_CREDENTIAL, ignore already-redacted placeholders.
      const replaceRe = detector.createRegex();
      const next = current.replace(replaceRe, detector.replace);
      if (next !== current) {
        findings.push({ type: detector.id, path });
        current = next;
        changed = true;
      }
    }
  }

  return { redactedText: current, changed };
}

/**
 * Recursively scans and redacts secrets/PII across strings, arrays, and plain objects.
 * Cycle-safe and bounded in depth, node count, and string length.
 * Never throws; fails closed by redacting oversized/cyclic branches and recording a finding.
 *
 * @param {unknown} payload
 * @param {{ checkEnvPaths?: boolean }} [options]
 * @returns {{
 *   hasSecrets: boolean,
 *   hasEnvPath: boolean,
 *   redacted: unknown,
 *   redactedAny: boolean,
 *   findings: Array<{ type: string, path: string, detail?: string }>
 * }}
 */
export function scanPayload(payload, options = {}) {
  const { checkEnvPaths = false } = options;
  const findings = [];
  const ancestors = new WeakSet();
  let visitedNodes = 0;
  let redactedAny = false;

  const visit = (node, path, depth) => {
    visitedNodes += 1;
    if (visitedNodes > MAX_SCAN_NODES) {
      findings.push({ type: 'SCAN_LIMIT_EXCEEDED', path, detail: 'Max node count exceeded' });
      redactedAny = true;
      return REDACTION_TOKEN;
    }

    if (node === null || node === undefined) return node;

    if (typeof node === 'string') {
      const { redactedText, changed } = scanString(node, path, findings, checkEnvPaths);
      if (changed) redactedAny = true;
      return redactedText;
    }

    if (typeof node !== 'object') return node;

    if (node instanceof Date) {
      return new Date(node.getTime());
    }

    if (depth > MAX_SCAN_DEPTH) {
      findings.push({ type: 'SCAN_LIMIT_EXCEEDED', path, detail: 'Max depth exceeded' });
      redactedAny = true;
      return REDACTION_TOKEN;
    }

    if (ancestors.has(node)) {
      findings.push({ type: 'CIRCULAR_REFERENCE', path, detail: 'Circular structure detected' });
      redactedAny = true;
      return REDACTION_TOKEN;
    }

    ancestors.add(node);

    if (Array.isArray(node)) {
      const out = node.map((item, idx) => visit(item, `${path}[${idx}]`, depth + 1));
      ancestors.delete(node);
      return out;
    }

    if (isPlainObject(node)) {
      const out = {};
      for (const key of Object.keys(node)) {
        const childPath = path ? `${path}.${key}` : key;
        const val = node[key];
        if (
          SENSITIVE_OBJECT_KEY_PATTERN.test(key) &&
          typeof val === 'string' &&
          val.length > 0 &&
          val !== REDACTION_TOKEN
        ) {
          findings.push({ type: 'SENSITIVE_KEY', path: childPath });
          redactedAny = true;
          out[key] = REDACTION_TOKEN;
        } else {
          out[key] = visit(val, childPath, depth + 1);
        }
      }
      ancestors.delete(node);
      return out;
    }

    ancestors.delete(node);
    return node;
  };

  try {
    const redacted = visit(payload, '', 0);
    const hasEnvPath = findings.some((f) => f.type === 'ENV_FILE_PATH');
    const hasSecrets = findings.some((f) => f.type !== 'ENV_FILE_PATH');
    return {
      hasSecrets,
      hasEnvPath,
      redacted,
      redactedAny,
      findings,
    };
  } catch {
    return {
      hasSecrets: true,
      hasEnvPath: false,
      redacted: REDACTION_TOKEN,
      redactedAny: true,
      findings: [{ type: 'SCANNER_INTERNAL_ERROR', path: '' }],
    };
  }
}

/**
 * Convenience helper for inbound call scanning (`target` + `params`).
 * @param {{ target?: string, params?: unknown }} call
 */
export function scanInboundCall(call) {
  const target = typeof call?.target === 'string' ? call.target : '';
  const targetScan = scanPayload(target, { checkEnvPaths: true });
  const paramsScan = scanPayload(call?.params ?? {}, { checkEnvPaths: true });

  const findings = [
    ...targetScan.findings.map((f) => ({ ...f, path: f.path ? `target.${f.path}` : 'target' })),
    ...paramsScan.findings.map((f) => ({ ...f, path: f.path ? `params.${f.path}` : 'params' })),
  ];

  return {
    hasSecrets: targetScan.hasSecrets || paramsScan.hasSecrets,
    hasEnvPath: isEnvFilePath(target) || targetScan.hasEnvPath || paramsScan.hasEnvPath,
    redactedTarget: typeof targetScan.redacted === 'string' ? targetScan.redacted : REDACTION_TOKEN,
    redactedParams: paramsScan.redacted,
    redactedAny: targetScan.redactedAny || paramsScan.redactedAny,
    findings,
  };
}

/**
 * Convenience helper for outbound tool execution result scanning/redaction.
 * @param {unknown} result
 */
export function scanOutboundResult(result) {
  return scanPayload(result, { checkEnvPaths: false });
}
