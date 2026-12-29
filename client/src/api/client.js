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

export default apiClient;
