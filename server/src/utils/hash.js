import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isPlainObject } from './object.js';

export const API_KEY_PREFIX = 'agk_';
const API_KEY_RANDOM_BYTES = 32;
const API_KEY_DISPLAY_PREFIX_LENGTH = 12;
const MAX_STRINGIFY_DEPTH = 64;

/**
 * @param {string} input
 * @returns {string} lowercase hex SHA-256 digest
 */
export function sha256(input) {
  if (typeof input !== 'string') {
    throw new TypeError('sha256 expects a string input');
  }
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Generates a new agent API key. Only `apiKeyHash` and `apiKeyPrefix` may be persisted;
 * `apiKey` must be returned to the caller exactly once.
 * @returns {{ apiKey: string, apiKeyHash: string, apiKeyPrefix: string }}
 */
export function generateApiKey() {
  const apiKey = `${API_KEY_PREFIX}${randomBytes(API_KEY_RANDOM_BYTES).toString('base64url')}`;
  return {
    apiKey,
    apiKeyHash: sha256(apiKey),
    apiKeyPrefix: apiKey.slice(0, API_KEY_DISPLAY_PREFIX_LENGTH),
  };
}

/**
 * Deterministic JSON serialization: object keys are sorted recursively so logically
 * equal values always produce the same string. Follows JSON semantics for
 * undefined/functions/symbols and non-finite numbers. Throws on cycles and on
 * nesting deeper than MAX_STRINGIFY_DEPTH.
 * @param {unknown} value
 * @returns {string}
 */
export function stableStringify(value) {
  const ancestors = new WeakSet();

  const normalize = (input, depth) => {
    if (input === null) return null;
    switch (typeof input) {
      case 'string':
      case 'boolean':
        return input;
      case 'number':
        return Number.isFinite(input) ? input : null;
      case 'bigint':
        return input.toString();
      case 'undefined':
      case 'function':
      case 'symbol':
        return undefined;
      default:
        break;
    }

    if (depth > MAX_STRINGIFY_DEPTH) {
      throw new RangeError(`Value exceeds maximum nesting depth of ${MAX_STRINGIFY_DEPTH}`);
    }
    if (input instanceof Date) {
      return Number.isNaN(input.getTime()) ? null : input.toISOString();
    }
    if (!Array.isArray(input) && !isPlainObject(input) && typeof input.toJSON === 'function') {
      return normalize(input.toJSON(), depth + 1);
    }
    if (ancestors.has(input)) {
      throw new TypeError('Cannot stringify a circular structure');
    }

    ancestors.add(input);
    let output;
    if (Array.isArray(input)) {
      output = input.map((item) => {
        const normalized = normalize(item, depth + 1);
        return normalized === undefined ? null : normalized;
      });
    } else {
      output = {};
      for (const key of Object.keys(input).sort()) {
        const normalized = normalize(input[key], depth + 1);
        if (normalized !== undefined) output[key] = normalized;
      }
    }
    ancestors.delete(input);
    return output;
  };

  return JSON.stringify(normalize(value, 0)) ?? 'null';
}

/**
 * Stable fingerprint for tool-call params (used for loop detection and audit).
 * @param {unknown} params
 */
export function hashParams(params) {
  return sha256(stableStringify(params ?? {}));
}

/**
 * Constant-time string comparison. Inputs are hashed first so differing lengths
 * do not leak timing information.
 * @param {unknown} a
 * @param {unknown} b
 */
export function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const digestA = createHash('sha256').update(a, 'utf8').digest();
  const digestB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(digestA, digestB);
}
