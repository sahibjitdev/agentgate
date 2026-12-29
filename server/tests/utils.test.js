import { describe, expect, it } from 'vitest';
import { computeDiff } from '../src/utils/diff.js';
import { generateApiKey, hashParams, safeCompare, sha256, stableStringify } from '../src/utils/hash.js';

describe('hash utils', () => {
  it('sha256 returns the known digest', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('sha256 rejects non-string input', () => {
    expect(() => sha256(42)).toThrow(TypeError);
  });

  it('generateApiKey returns a matching hash and prefix', () => {
    const { apiKey, apiKeyHash, apiKeyPrefix } = generateApiKey();
    expect(apiKey.startsWith('agk_')).toBe(true);
    expect(apiKey.length).toBeGreaterThan(40);
    expect(apiKeyHash).toBe(sha256(apiKey));
    expect(apiKeyPrefix).toBe(apiKey.slice(0, 12));
    expect(generateApiKey().apiKey).not.toBe(apiKey);
  });

  it('stableStringify is independent of key order', () => {
    expect(stableStringify({ b: 1, a: { d: [1, 2], c: 'x' } })).toBe(
      stableStringify({ a: { c: 'x', d: [1, 2] }, b: 1 }),
    );
  });

  it('stableStringify follows JSON semantics for special values', () => {
    expect(stableStringify({ u: undefined, f: () => 1, n: Number.NaN, arr: [undefined] })).toBe(
      '{"arr":[null],"n":null}',
    );
    expect(stableStringify(new Date('2026-01-01T00:00:00.000Z'))).toBe('"2026-01-01T00:00:00.000Z"');
    expect(stableStringify(undefined)).toBe('null');
  });

  it('stableStringify allows shared references but rejects cycles and excessive depth', () => {
    const shared = { x: 1 };
    expect(() => stableStringify({ a: shared, b: shared })).not.toThrow();

    const cyclic = { name: 'loop' };
    cyclic.self = cyclic;
    expect(() => stableStringify(cyclic)).toThrow(TypeError);

    let deep = {};
    for (let i = 0; i < 100; i += 1) deep = { child: deep };
    expect(() => stableStringify(deep)).toThrow(RangeError);
  });

  it('hashParams is stable and treats nullish params as an empty object', () => {
    expect(hashParams({ a: 1, b: 2 })).toBe(hashParams({ b: 2, a: 1 }));
    expect(hashParams(undefined)).toBe(hashParams({}));
    expect(hashParams({ a: 1 })).not.toBe(hashParams({ a: 2 }));
  });

  it('safeCompare compares strings and rejects non-strings', () => {
    expect(safeCompare('secret-key', 'secret-key')).toBe(true);
    expect(safeCompare('secret-key', 'secret-kez')).toBe(false);
    expect(safeCompare('short', 'a-much-longer-value')).toBe(false);
    expect(safeCompare(undefined, 'x')).toBe(false);
  });
});

describe('computeDiff', () => {
  it('returns no changes for deeply equal values', () => {
    expect(computeDiff({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toEqual([]);
  });

  it('reports added, removed and changed nested fields with paths', () => {
    const before = { name: 'Ada', tier: 'pro', tags: ['a', 'b'], meta: { limit: 1 } };
    const after = { name: 'Ada', tags: ['a', 'c', 'd'], meta: { limit: 2 }, email: 'ada@example.com' };
    expect(computeDiff(before, after)).toEqual([
      { path: ['email'], op: 'added', after: 'ada@example.com' },
      { path: ['meta', 'limit'], op: 'changed', before: 1, after: 2 },
      { path: ['tags', 1], op: 'changed', before: 'b', after: 'c' },
      { path: ['tags', 2], op: 'added', after: 'd' },
      { path: ['tier'], op: 'removed', before: 'pro' },
    ]);
  });

  it('treats null as a value and undefined as absent', () => {
    expect(computeDiff(undefined, { a: 1 })).toEqual([{ path: [], op: 'added', after: { a: 1 } }]);
    expect(computeDiff(null, { a: 1 })).toEqual([{ path: [], op: 'changed', before: null, after: { a: 1 } }]);
    expect(computeDiff({ a: 1 }, undefined)).toEqual([{ path: [], op: 'removed', before: { a: 1 } }]);
  });

  it('compares dates by instant and reports type changes', () => {
    expect(computeDiff({ at: new Date(0) }, { at: new Date(0) })).toEqual([]);
    expect(computeDiff({ v: 1 }, { v: '1' })).toEqual([{ path: ['v'], op: 'changed', before: 1, after: '1' }]);
    expect(computeDiff({ v: [1] }, { v: { 0: 1 } })).toHaveLength(1);
  });
});
