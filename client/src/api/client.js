import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api';
const adminKey = import.meta.env.VITE_ADMIN_API_KEY;
const REQUEST_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ status: number | null, code: string, details?: unknown }} info
   */
  constructor(message, { status, code, details }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function toApiError(error) {
  if (error.response) {
    const { status, data } = error.response;
    const payload = data?.error;
    return new ApiError(payload?.message || `Request failed with status ${status}`, {
      status,
      code: payload?.code || 'HTTP_ERROR',
      details: payload?.details,
    });
  }
  if (error.code === 'ECONNABORTED') {
    return new ApiError('The request timed out', { status: null, code: 'TIMEOUT' });
  }
  return new ApiError('Unable to reach the AgentGate API', { status: null, code: 'NETWORK_ERROR' });
}

const apiClient = axios.create({
  baseURL,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  if (adminKey) config.headers.set('x-admin-key', adminKey);
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => Promise.reject(axios.isCancel(error) ? error : toApiError(error)),
);

/** @param {unknown} error */
export const isRequestCanceled = (error) => axios.isCancel(error);

// --- Typed endpoint wrappers (all route through the shared apiClient) ---

export async function fetchHealth(signal) {
  const { data } = await apiClient.get('/health', { signal });
  return data;
}

export async function fetchLogStats(params = {}, signal) {
  const { data } = await apiClient.get('/logs/stats', { params, signal });
  return data.data;
}

export async function fetchLogs(params = {}, signal) {
  const { data } = await apiClient.get('/logs', { params, signal });
  return { items: data.data, meta: data.meta };
}

export async function fetchAgents(signal) {
  const { data } = await apiClient.get('/agents', { signal });
  return data.data;
}

export async function createAgentRequest(payload) {
  const { data } = await apiClient.post('/agents', payload);
  return data.data; // { agent, apiKey }
}

export async function quarantineAgentRequest(agentId, payload) {
  const { data } = await apiClient.patch(`/agents/${agentId}/quarantine`, payload);
  return data.data;
}

export async function rotateAgentKeyRequest(agentId) {
  const { data } = await apiClient.post(`/agents/${agentId}/rotate-key`);
  return data.data; // { agent, apiKey }
}

export async function fetchKillSwitch(signal) {
  const { data } = await apiClient.get('/agents/kill-switch', { signal });
  return data.data;
}

export async function updateKillSwitchRequest(payload) {
  const { data } = await apiClient.patch('/agents/kill-switch', payload);
  return data.data;
}

export async function fetchApprovals(params = { status: 'pending' }, signal) {
  const { data } = await apiClient.get('/approvals', { params, signal });
  return { items: data.data, meta: data.meta };
}

export async function submitApprovalDecision(logId, payload) {
  const { data } = await apiClient.post(`/approvals/${logId}/decision`, payload);
  return data.data;
}

export async function fetchRollbacks(params = {}, signal) {
  const { data } = await apiClient.get('/rollbacks', { params, signal });
  return { items: data.data, meta: data.meta };
}

export async function previewRollbackRequest(snapshotId, signal) {
  const { data } = await apiClient.get(`/rollbacks/${snapshotId}/preview`, { signal });
  return data.data;
}

export async function restoreRollbackRequest(snapshotId, payload = {}) {
  const { data } = await apiClient.post(`/rollbacks/${snapshotId}/restore`, payload);
  return data.data;
}

export async function fetchPolicies(signal) {
  const { data } = await apiClient.get('/policies', { signal });
  return data.data;
}

export async function createPolicyRequest(payload) {
  const { data } = await apiClient.post('/policies', payload);
  return data.data;
}

export async function updatePolicyRequest(policyId, payload) {
  const { data } = await apiClient.patch(`/policies/${policyId}`, payload);
  return data.data;
}

export async function deletePolicyRequest(policyId) {
  const { data } = await apiClient.delete(`/policies/${policyId}`);
  return data.data;
}

export async function fetchSimulatorScenarios(signal) {
  const { data } = await apiClient.get('/simulator/scenarios', { signal });
  return data.data;
}

export async function runSimulatorScenario(scenarioId) {
  const { data } = await apiClient.post('/simulator/run', { scenarioId });
  return data.data;
}

export default apiClient;
