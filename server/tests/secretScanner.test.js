import { describe, expect, it } from 'vitest';
import {
  isEnvFilePath,
  MAX_SCAN_DEPTH,
  MAX_SCAN_STRING_LENGTH,
  REDACTION_TOKEN,
  scanInboundCall,
  scanOutboundResult,
  scanPayload,
} from '../src/services/secretScanner.js';

describe('secretScanner', () => {
  describe('token and secret detection', () => {
    it('detects and redacts AWS access key IDs (AKIA/ASIA)', () => {
      const res = scanPayload({ header: 'Key is AKIAIOSFODNN7EXAMPLE in config' });
      expect(res.hasSecrets).toBe(true);
      expect(res.redactedAny).toBe(true);
      expect(res.redacted).toEqual({ header: `Key is ${REDACTION_TOKEN} in config` });
      expect(res.findings.some((f) => f.type === 'AWS_ACCESS_KEY')).toBe(true);
    });

    it('detects and redacts OpenAI-style API keys without false positives on ordinary words', () => {
      const leak = scanPayload({ token: 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz123456' });
      expect(leak.hasSecrets).toBe(true);
      expect(leak.redacted.token).toBe(REDACTION_TOKEN);
      expect(leak.findings.some((f) => f.type === 'OPENAI_API_KEY')).toBe(true);

      const safe = scanPayload({ note: 'risk-assessment-for-customer-accounts-2026' });
      expect(safe.hasSecrets).toBe(false);
      expect(safe.redactedAny).toBe(false);
      expect(safe.redacted.note).toBe('risk-assessment-for-customer-accounts-2026');
    });

    it('detects and redacts JWT strings', () => {
      const jwt =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
      const res = scanPayload({ auth: `token ${jwt}` });
      expect(res.hasSecrets).toBe(true);
      expect(res.redacted.auth).toBe(`token ${REDACTION_TOKEN}`);
      expect(res.findings.some((f) => f.type === 'JWT_TOKEN')).toBe(true);
    });

    it('detects and redacts PEM private key blocks', () => {
      const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----';
      const res = scanPayload({ cert: pem });
      expect(res.hasSecrets).toBe(true);
      expect(res.redacted.cert).toBe(REDACTION_TOKEN);
      expect(res.findings.some((f) => f.type === 'PRIVATE_KEY_BLOCK')).toBe(true);
    });

    it('detects generic inline password= / secret= assignments and sensitive object keys', () => {
      const inline = scanPayload('DB_CONN="postgres://u:p@host" password=superSecretValue123');
      expect(inline.hasSecrets).toBe(true);
      expect(inline.redacted).toContain(`password=${REDACTION_TOKEN}`);
      expect(inline.redacted).not.toContain('superSecretValue123');

      const keyed = scanPayload({
        user: 'ada',
        password: 'my-plain-password',
        nested: [{ client_secret: 'top-secret-val' }],
      });
      expect(keyed.hasSecrets).toBe(true);
      expect(keyed.redacted).toEqual({
        user: 'ada',
        password: REDACTION_TOKEN,
        nested: [{ client_secret: REDACTION_TOKEN }],
      });
    });

    it('detects SSN PII patterns without flagging ordinary order IDs', () => {
      const pii = scanPayload({ notes: 'Customer SSN 123-45-6789 on file' });
      expect(pii.hasSecrets).toBe(true);
      expect(pii.redacted.notes).toBe(`Customer SSN ${REDACTION_TOKEN} on file`);

      const safe = scanPayload({ orderId: 'ord-1001', invalidSsn: '000-12-3456' });
      expect(safe.hasSecrets).toBe(false);
    });
  });

  describe('.env path detection', () => {
    it('identifies .env and .env.* paths while allowing safe filenames', () => {
      expect(isEnvFilePath('.env')).toBe(true);
      expect(isEnvFilePath('/sandbox/.env')).toBe(true);
      expect(isEnvFilePath('/sandbox/.env.production')).toBe(true);
      expect(isEnvFilePath('C:\\app\\.env.local')).toBe(true);

      expect(isEnvFilePath('/sandbox/environment.json')).toBe(false);
      expect(isEnvFilePath('/sandbox/app.config.json')).toBe(false);
      expect(isEnvFilePath('')).toBe(false);
      expect(isEnvFilePath(null)).toBe(false);
    });

    it('flags .env paths in scanInboundCall without marking clean params as secret leaks', () => {
      const res = scanInboundCall({ target: '/sandbox/.env', params: { encoding: 'utf8' } });
      expect(res.hasEnvPath).toBe(true);
      expect(res.hasSecrets).toBe(false);
      expect(res.findings).toEqual([{ type: 'ENV_FILE_PATH', path: 'target' }]);
    });
  });

  describe('recursive traversal, cycle safety, and size bounds', () => {
    it('does not mutate input objects and handles shared non-cyclic references cleanly', () => {
      const shared = { tag: 'public' };
      const original = { a: shared, b: shared, secret: 'ghp_1234567890abcdefghijklmnopqrstuvwx' };
      const snapshot = JSON.stringify(original);

      const res = scanOutboundResult(original);
      expect(JSON.stringify(original)).toBe(snapshot);
      expect(res.hasSecrets).toBe(true);
      expect(res.redacted.secret).toBe(REDACTION_TOKEN);
      expect(res.redacted.a).toEqual({ tag: 'public' });
      expect(res.redacted.b).toEqual({ tag: 'public' });
    });

    it('handles circular references without throwing and fails closed', () => {
      const cyclic = { name: 'node' };
      cyclic.self = cyclic;

      const res = scanPayload(cyclic);
      expect(res.hasSecrets).toBe(true);
      expect(res.redactedAny).toBe(true);
      expect(res.redacted).toEqual({ name: 'node', self: REDACTION_TOKEN });
      expect(res.findings.some((f) => f.type === 'CIRCULAR_REFERENCE')).toBe(true);
    });

    it('enforces maximum depth and maximum string length bounds', () => {
      let deep = { leaf: 'ok' };
      for (let i = 0; i <= MAX_SCAN_DEPTH + 2; i += 1) {
        deep = { child: deep };
      }
      const deepRes = scanPayload(deep);
      expect(deepRes.hasSecrets).toBe(true);
      expect(deepRes.findings.some((f) => f.type === 'SCAN_LIMIT_EXCEEDED')).toBe(true);

      const hugeString = 'x'.repeat(MAX_SCAN_STRING_LENGTH + 10);
      const hugeRes = scanPayload({ blob: hugeString });
      expect(hugeRes.hasSecrets).toBe(true);
      expect(hugeRes.redacted.blob).toBe(REDACTION_TOKEN);
    });
  });
});
