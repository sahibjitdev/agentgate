import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import apiClient, { isRequestCanceled } from './api/client.js';

function SystemStatus() {
  const [health, setHealth] = useState({ state: 'loading', data: null, error: null });

  const loadHealth = useCallback(async (signal) => {
    setHealth((previous) => ({ ...previous, state: 'loading', error: null }));
    try {
      const { data } = await apiClient.get('/health', { signal });
      setHealth({ state: 'ready', data, error: null });
    } catch (error) {
      if (isRequestCanceled(error)) return;
      setHealth({ state: 'error', data: null, error: error.message });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadHealth(controller.signal);
    return () => controller.abort();
  }, [loadHealth]);

  return (
    <div className="card shadow-sm">
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h2 className="h5 mb-0">API status</h2>
          <button
            type="button"
            className="btn btn-outline-primary btn-sm"
            onClick={() => loadHealth()}
            disabled={health.state === 'loading'}
          >
            Refresh
          </button>
        </div>

        {health.state === 'loading' && (
          <div className="d-flex align-items-center gap-2 text-secondary">
            <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
            Checking backend health…
          </div>
        )}

        {health.state === 'error' && (
          <div className="alert alert-danger mb-0" role="alert">
            {health.error}
          </div>
        )}

        {health.state === 'ready' && (
          <dl className="row mb-0">
            <dt className="col-sm-4">Status</dt>
            <dd className="col-sm-8">
              <span className="badge text-bg-success">{health.data.status}</span>
            </dd>
            <dt className="col-sm-4">Database</dt>
            <dd className="col-sm-8">{health.data.database}</dd>
            <dt className="col-sm-4">Uptime</dt>
            <dd className="col-sm-8">{health.data.uptimeSeconds}s</dd>
          </dl>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <nav className="navbar navbar-dark bg-dark">
        <div className="container-fluid">
          <span className="navbar-brand fw-semibold">AgentGate</span>
        </div>
      </nav>
      <main className="container-fluid py-4">
        <div className="row justify-content-center">
          <div className="col-12 col-md-8 col-lg-6">
            <Routes>
              <Route path="/" element={<SystemStatus />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </div>
      </main>
    </>
  );
}
