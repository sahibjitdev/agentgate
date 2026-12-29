import { isPlainObject } from '../utils/object.js';

export const JSONRPC_VERSION = '2.0';

export const MCP_ERROR_CODES = Object.freeze({
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
});

export const MAX_ESTIMATED_COST_USD = 1_000;

function extractSafeId(payload) {
  if (!isPlainObject(payload) || !Object.hasOwn(payload, 'id')) return null;
  const { id } = payload;
  if (id === null || typeof id === 'string') return id;
  if (typeof id === 'number' && Number.isFinite(id)) return id;
  return undefined; // signals invalid id type
}

/**
 * Formats a JSON-RPC 2.0 success response wrapping an MCP tool result.
 * @param {string | number | null} id
 * @param {unknown} payload
 * @param {{ isError?: boolean }} [options]
 */
export function formatMcpResult(id, payload, options = {}) {
  const { isError = false } = options;
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload ?? null);
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    result: {
      content: [{ type: 'text', text }],
      structuredContent: isPlainObject(payload) ? payload : { value: payload ?? null },
      isError: Boolean(isError),
    },
  };
}

/**
 * Formats a JSON-RPC 2.0 error envelope.
 * @param {string | number | null} id
 * @param {number} code
 * @param {string} message
 * @param {unknown} [data]
 */
export function formatMcpError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    error,
  };
}

/**
 * Resolves `{ tool, action }` from an MCP `params.name` + `params.arguments`.
 * Supports:
 * - Combined tool+action names with 3 segments: `"db.records.read"` or `"db.records/read"` or `"db.records:read"`
 * - Explicit `tool` name (`"db.records"`) with `arguments.action` (`"read"`).
 */
function resolveToolAndAction(rawName, args) {
  const trimmedName = rawName.trim();

  // Separator `/` or `:` unambiguously splits `<tool>/<action>` or `<tool>:<action>`.
  const slashOrColonMatch = /^([A-Za-z0-9._-]+)[/:]([A-Za-z0-9_-]+)$/.exec(trimmedName);
  if (slashOrColonMatch) {
    return { tool: slashOrColonMatch[1], action: slashOrColonMatch[2], stripActionFromArgs: false };
  }

  // If arguments explicitly carries a string `action`, keep `trimmedName` as tool (unless name also has 3 dot segments matching it).
  if (typeof args.action === 'string' && args.action.trim() !== '') {
    return { tool: trimmedName, action: args.action.trim(), stripActionFromArgs: true };
  }

  // 3+ dot segments: `<namespace>.<resource>.<action>`, e.g. `db.records.read` -> tool `db.records`, action `read`.
  const dotParts = trimmedName.split('.');
  if (dotParts.length >= 3 && dotParts.every((part) => part.length > 0)) {
    const action = dotParts[dotParts.length - 1];
    const tool = dotParts.slice(0, -1).join('.');
    return { tool, action, stripActionFromArgs: false };
  }

  return null;
}

/**
 * Validates and normalizes an incoming MCP JSON-RPC 2.0 `tools/call` payload
 * into AgentGate's internal tool-call representation:
 * `{ tool, action, target, params, estimatedCostUsd }`.
 *
 * Pure function: zero DB queries, zero HTTP calls, never throws.
 *
 * @param {unknown} body
 * @returns {
 *   | {
 *       ok: true,
 *       id: string | number | null,
 *       call: {
 *         tool: string,
 *         action: string,
 *         target: string,
 *         params: Record<string, unknown>,
 *         estimatedCostUsd: number
 *       }
 *     }
 *   | {
 *       ok: false,
 *       id: string | number | null,
 *       httpStatus: number,
 *       rpcError: { jsonrpc: '2.0', id: string | number | null, error: { code: number, message: string, data?: unknown } }
 *     }
 * }
 */
export function parseMcpToolCall(body) {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      id: null,
      httpStatus: 400,
      rpcError: formatMcpError(null, MCP_ERROR_CODES.INVALID_REQUEST, 'JSON-RPC request must be an object'),
    };
  }

  const id = extractSafeId(body);
  if (id === undefined) {
    return {
      ok: false,
      id: null,
      httpStatus: 400,
      rpcError: formatMcpError(
        null,
        MCP_ERROR_CODES.INVALID_REQUEST,
        'JSON-RPC id must be a string, finite number, or null',
      ),
    };
  }

  if (body.jsonrpc !== JSONRPC_VERSION) {
    return {
      ok: false,
      id,
      httpStatus: 400,
      rpcError: formatMcpError(id, MCP_ERROR_CODES.INVALID_REQUEST, 'jsonrpc version must be "2.0"'),
    };
  }

  if (typeof body.method !== 'string' || body.method.trim() === '') {
    return {
      ok: false,
      id,
      httpStatus: 400,
      rpcError: formatMcpError(id, MCP_ERROR_CODES.INVALID_REQUEST, 'method must be a non-empty string'),
    };
  }

  if (body.method !== 'tools/call') {
    return {
      ok: false,
      id,
      httpStatus: 400,
      rpcError: formatMcpError(
        id,
        MCP_ERROR_CODES.METHOD_NOT_FOUND,
        `Unsupported MCP method "${body.method}"; expected "tools/call"`,
      ),
    };
  }

  if (!isPlainObject(body.params)) {
    return {
      ok: false,
      id,
      httpStatus: 400,
      rpcError: formatMcpError(id, MCP_ERROR_CODES.INVALID_PARAMS, 'params must be an object'),
    };
  }

  const { name, arguments: rawArguments } = body.params;
  if (typeof name !== 'string' || name.trim() === '' || name.length > 160) {
    return {
      ok: false,
      id,
      httpStatus: 400,
      rpcError: formatMcpError(
        id,
        MCP_ERROR_CODES.INVALID_PARAMS,
        'params.name must be a non-empty string up to 160 characters',
      ),
    };
  }

  if (rawArguments !== undefined && !isPlainObject(rawArguments)) {
    return {
      ok: false,
      id,
      httpStatus: 400,
      rpcError: formatMcpError(
        id,
        MCP_ERROR_CODES.INVALID_PARAMS,
        'params.arguments must be a plain object when provided',
      ),
    };
  }

  const args = rawArguments ?? {};
  const resolved = resolveToolAndAction(name, args);
  if (!resolved) {
    return {
      ok: false,
      id,
      httpStatus: 400,
      rpcError: formatMcpError(
        id,
        MCP_ERROR_CODES.INVALID_PARAMS,
        'Unable to resolve tool and action: supply a qualified name (e.g. "db.records.read") or arguments.action',
      ),
    };
  }

  let target = '';
  let stripTargetFromArgs = false;
  if (args.target !== undefined) {
    if (typeof args.target !== 'string' || args.target.length > 1024) {
      return {
        ok: false,
        id,
        httpStatus: 400,
        rpcError: formatMcpError(
          id,
          MCP_ERROR_CODES.INVALID_PARAMS,
          'arguments.target must be a string up to 1024 characters',
        ),
      };
    }
    target = args.target;
    stripTargetFromArgs = true;
  } else if (typeof args.path === 'string' && args.path.length <= 1024) {
    target = args.path;
  } else if (typeof args.recordKey === 'string' && args.recordKey.length <= 1024) {
    target = args.recordKey;
  } else if (typeof args.collectionGroup === 'string' && args.collectionGroup.length <= 1024) {
    target = args.collectionGroup;
  }

  let estimatedCostUsd = 0;
  let stripCostFromArgs = false;
  if (args.estimatedCostUsd !== undefined) {
    if (
      typeof args.estimatedCostUsd !== 'number' ||
      !Number.isFinite(args.estimatedCostUsd) ||
      args.estimatedCostUsd < 0 ||
      args.estimatedCostUsd > MAX_ESTIMATED_COST_USD
    ) {
      return {
        ok: false,
        id,
        httpStatus: 400,
        rpcError: formatMcpError(
          id,
          MCP_ERROR_CODES.INVALID_PARAMS,
          `arguments.estimatedCostUsd must be a number between 0 and ${MAX_ESTIMATED_COST_USD}`,
        ),
      };
    }
    estimatedCostUsd = args.estimatedCostUsd;
    stripCostFromArgs = true;
  }

  let normalizedParams;
  if (isPlainObject(args.params)) {
    normalizedParams = { ...args.params };
  } else {
    normalizedParams = {};
    for (const [key, value] of Object.entries(args)) {
      if (resolved.stripActionFromArgs && key === 'action') continue;
      if (stripTargetFromArgs && key === 'target') continue;
      if (stripCostFromArgs && key === 'estimatedCostUsd') continue;
      normalizedParams[key] = value;
    }
  }

  return {
    ok: true,
    id,
    call: {
      tool: resolved.tool,
      action: resolved.action,
      target,
      params: normalizedParams,
      estimatedCostUsd,
    },
  };
}
