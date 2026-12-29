import { describe, expect, it } from 'vitest';
import {
  formatMcpError,
  formatMcpResult,
  MCP_ERROR_CODES,
  parseMcpToolCall,
} from '../src/services/mcpAdapter.js';

describe('mcpAdapter', () => {
  describe('parseMcpToolCall normalization', () => {
    it('normalizes qualified 3-segment tool names (e.g. db.records.read)', () => {
      const res = parseMcpToolCall({
        jsonrpc: '2.0',
        id: 'req-1',
        method: 'tools/call',
        params: {
          name: 'db.records.read',
          arguments: {
            recordKey: 'cust-001',
            estimatedCostUsd: 0.02,
          },
        },
      });

      expect(res).toEqual({
        ok: true,
        id: 'req-1',
        call: {
          tool: 'db.records',
          action: 'read',
          target: 'cust-001',
          params: { recordKey: 'cust-001' },
          estimatedCostUsd: 0.02,
        },
      });
    });

    it('normalizes tool name + explicit arguments.action + arguments.target', () => {
      const res = parseMcpToolCall({
        jsonrpc: '2.0',
        id: 42,
        method: 'tools/call',
        params: {
          name: 'fs.files',
          arguments: {
            action: 'write',
            target: '/sandbox/app.config.json',
            content: '{"ok":true}',
          },
        },
      });

      expect(res).toEqual({
        ok: true,
        id: 42,
        call: {
          tool: 'fs.files',
          action: 'write',
          target: '/sandbox/app.config.json',
          params: { content: '{"ok":true}' },
          estimatedCostUsd: 0,
        },
      });
    });

    it('normalizes slash/colon qualified tool names and nested params object', () => {
      const res = parseMcpToolCall({
        jsonrpc: '2.0',
        id: null,
        method: 'tools/call',
        params: {
          name: 'db.records/bulk_update',
          arguments: {
            target: 'customers',
            params: { filter: { tier: 'free' }, set: { tier: 'pro' } },
          },
        },
      });

      expect(res).toEqual({
        ok: true,
        id: null,
        call: {
          tool: 'db.records',
          action: 'bulk_update',
          target: 'customers',
          params: { filter: { tier: 'free' }, set: { tier: 'pro' } },
          estimatedCostUsd: 0,
        },
      });
    });
  });

  describe('JSON-RPC 2.0 error envelopes', () => {
    it('returns -32600 INVALID_REQUEST on non-object body, wrong jsonrpc version, or invalid id', () => {
      const notObj = parseMcpToolCall(null);
      expect(notObj.ok).toBe(false);
      expect(notObj.rpcError.error.code).toBe(MCP_ERROR_CODES.INVALID_REQUEST);

      const badVer = parseMcpToolCall({ jsonrpc: '1.0', id: 1, method: 'tools/call', params: {} });
      expect(badVer.ok).toBe(false);
      expect(badVer.rpcError).toMatchObject({
        jsonrpc: '2.0',
        id: 1,
        error: { code: MCP_ERROR_CODES.INVALID_REQUEST },
      });

      const badId = parseMcpToolCall({ jsonrpc: '2.0', id: { nested: true }, method: 'tools/call', params: {} });
      expect(badId.ok).toBe(false);
      expect(badId.rpcError.error.code).toBe(MCP_ERROR_CODES.INVALID_REQUEST);
    });

    it('returns -32601 METHOD_NOT_FOUND for unsupported methods', () => {
      const res = parseMcpToolCall({
        jsonrpc: '2.0',
        id: 'abc',
        method: 'tools/list',
        params: {},
      });
      expect(res.ok).toBe(false);
      expect(res.rpcError).toMatchObject({
        jsonrpc: '2.0',
        id: 'abc',
        error: { code: MCP_ERROR_CODES.METHOD_NOT_FOUND },
      });
    });

    it('returns -32602 INVALID_PARAMS when params, name, action, or estimatedCostUsd are invalid', () => {
      const missingAction = parseMcpToolCall({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'db.records', arguments: { recordKey: 'cust-001' } },
      });
      expect(missingAction.ok).toBe(false);
      expect(missingAction.rpcError.error.code).toBe(MCP_ERROR_CODES.INVALID_PARAMS);

      const negativeCost = parseMcpToolCall({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: {
          name: 'db.records.read',
          arguments: { recordKey: 'cust-001', estimatedCostUsd: -5 },
        },
      });
      expect(negativeCost.ok).toBe(false);
      expect(negativeCost.rpcError.error.code).toBe(MCP_ERROR_CODES.INVALID_PARAMS);

      const arrayArgs = parseMcpToolCall({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'db.records.read', arguments: ['bad'] },
      });
      expect(arrayArgs.ok).toBe(false);
      expect(arrayArgs.rpcError.error.code).toBe(MCP_ERROR_CODES.INVALID_PARAMS);
    });
  });

  describe('response formatters', () => {
    it('formats MCP result and error envelopes cleanly', () => {
      const okEnvelope = formatMcpResult('req-9', { recordKey: 'cust-001' });
      expect(okEnvelope).toEqual({
        jsonrpc: '2.0',
        id: 'req-9',
        result: {
          content: [{ type: 'text', text: '{"recordKey":"cust-001"}' }],
          structuredContent: { recordKey: 'cust-001' },
          isError: false,
        },
      });

      const errEnvelope = formatMcpError('req-9', -32000, 'Policy blocked call', { decision: 'BLOCK' });
      expect(errEnvelope).toEqual({
        jsonrpc: '2.0',
        id: 'req-9',
        error: {
          code: -32000,
          message: 'Policy blocked call',
          data: { decision: 'BLOCK' },
        },
      });
    });
  });
});
