import { stableStringify } from './hash.js';
import { isPlainObject } from './object.js';

const MAX_DIFF_DEPTH = 64;

/**
 * @typedef {Object} DiffEntry
 * @property {(string|number)[]} path  Segments from the root; `[]` means the root value itself.
 * @property {'added'|'removed'|'changed'} op
 * @property {unknown} [before]
 * @property {unknown} [after]
 */

function toComparable(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (value !== null && typeof value === 'object' && typeof value.toHexString === 'function') {
    return value.toHexString();
  }
  return value;
}

function walk(beforeValue, afterValue, path, depth, changes) {
  const before = toComparable(beforeValue);
  const after = toComparable(afterValue);

  if (before === undefined && after === undefined) return;
  if (before === undefined) {
    changes.push({ path, op: 'added', after });
    return;
  }
  if (after === undefined) {
    changes.push({ path, op: 'removed', before });
    return;
  }
  if (before === after) return;
  if (Number.isNaN(before) && Number.isNaN(after)) return;

  if (depth < MAX_DIFF_DEPTH) {
    if (isPlainObject(before) && isPlainObject(after)) {
      const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
      for (const key of keys) {
        walk(before[key], after[key], [...path, key], depth + 1, changes);
      }
      return;
    }
    if (Array.isArray(before) && Array.isArray(after)) {
      const length = Math.max(before.length, after.length);
      for (let index = 0; index < length; index += 1) {
        walk(
          index < before.length ? before[index] : undefined,
          index < after.length ? after[index] : undefined,
          [...path, index],
          depth + 1,
          changes,
        );
      }
      return;
    }
  }

  const bothObjects = typeof before === 'object' && typeof after === 'object';
  if (bothObjects && before !== null && after !== null && stableStringify(before) === stableStringify(after)) {
    return;
  }
  changes.push({ path, op: 'changed', before, after });
}

/**
 * Computes a deep, field-level diff between two JSON-like values.
 * Treats `undefined` as "absent"; `null` is a concrete value.
 * @param {unknown} before
 * @param {unknown} after
 * @returns {DiffEntry[]}
 */
export function computeDiff(before, after) {
  const changes = [];
  walk(before, after, [], 0, changes);
  return changes;
}
