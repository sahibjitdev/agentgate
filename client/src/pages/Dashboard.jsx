import { useCallback, useEffect, useState } from 'react';
import {
  fetchAgents,
  fetchLogs,
  fetchLogStats,
  isRequestCanceled,
} from '../api/client.js';
import RiskHeatmap from '../components/RiskHeatmap.jsx';
import StatCards from '../components/StatCards.jsx';
import TraceDrawer from '../components/TraceDrawer.jsx';
import TraceTable from '../components/TraceTable.jsx';

export default function Dashboard({ onStatsLoaded }) {
  const [stats, setStats] = useState(null);
  const [agents, setAgents] = useState([]);
  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });

  const [filters, setFilters] = useState({
    decision: '',
    agentId: '',
    tool: '',
    search: '',
    page: 1,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedLog, setSelectedLog] = useState(null);

  const loadDashboard = useCallback(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const logQuery = { page: filters.page, limit: 15 };
        if (filters.decision) logQuery.decision = filters.decision;
        if (filters.agentId) logQuery.agentId = filters.agentId;
        if (filters.tool) logQuery.tool = filters.tool;
        if (filters.search.trim()) logQuery.search = filters.search.trim();

        const [statsData, agentsList, logsRes] = await Promise.all([
          fetchLogStats({}, signal),
          fetchAgents(signal),
          fetchLogs(logQuery, signal),
        ]);

        setStats(statsData);
        setAgents(agentsList);
        setLogs(logsRes.items);
        setMeta(logsRes.meta);
        onStatsLoaded?.(statsData.kpis);
      } catch (err) {
        if (isRequestCanceled(err)) return;
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [filters, onStatsLoaded],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, [loadDashboard]);

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value, page: 1 }));
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div>
          <h1 className="h4 fw-bold mb-0">Firewall Command Center</h1>
          <p className="text-muted small mb-0">
            Real-time deterministic inspection, behavioral guardrails, and audit telemetry
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline-primary btn-sm"
          disabled={loading}
          onClick={() => loadDashboard()}
        >
          {loading ? 'Refreshing…' : 'Refresh Telemetry'}
        </button>
      </div>

      {error && (
        <div className="alert alert-danger mb-0" role="alert">
          <strong>Telemetry Error:</strong> {error}
        </div>
      )}

      <StatCards kpis={stats?.kpis} />

      <RiskHeatmap series={stats?.heatmap ?? []} />

      <div className="card shadow-sm border-0">
        <div className="card-header bg-white py-3">
          <div className="row g-2 align-items-center">
            <div className="col-12 col-lg-3">
              <h2 className="h6 fw-semibold mb-0">Immutable Audit Trail</h2>
              <span className="text-muted small">{meta.total} total log entries</span>
            </div>

            <div className="col-6 col-md-3 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by verdict"
                value={filters.decision}
                onChange={(e) => updateFilter('decision', e.target.value)}
              >
                <option value="">All Verdicts</option>
                <option value="ALLOW">ALLOW</option>
                <option value="FLAG">FLAG</option>
                <option value="BLOCK">BLOCK</option>
              </select>
            </div>

            <div className="col-6 col-md-3 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by agent"
                value={filters.agentId}
                onChange={(e) => updateFilter('agentId', e.target.value)}
              >
                <option value="">All Agents</option>
                {agents.map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-6 col-md-3 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by tool"
                value={filters.tool}
                onChange={(e) => updateFilter('tool', e.target.value)}
              >
                <option value="">All Tools</option>
                <option value="db.records">db.records</option>
                <option value="fs.files">fs.files</option>
                <option value="system.rollback">system.rollback</option>
              </select>
            </div>

            <div className="col-6 col-md-3 col-lg-3">
              <input
                type="search"
                className="form-control form-control-sm"
                placeholder="Search target, reason, traceId…"
                value={filters.search}
                onChange={(e) => updateFilter('search', e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="card-body p-0">
          {loading && logs.length === 0 ? (
            <div className="text-center py-5 text-secondary">
              <div className="spinner-border spinner-border-sm me-2" role="status" />
              Loading audit traces…
            </div>
          ) : (
            <TraceTable logs={logs} onSelectLog={setSelectedLog} />
          )}
        </div>

        {meta.totalPages > 1 && (
          <div className="card-footer bg-white d-flex justify-content-between align-items-center">
            <span className="small text-muted">
              Page {meta.page} of {meta.totalPages}
            </span>
            <div className="btn-group btn-group-sm">
              <button
                type="button"
                className="btn btn-outline-secondary"
                disabled={meta.page <= 1 || loading}
                onClick={() => setFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary"
                disabled={meta.page >= meta.totalPages || loading}
                onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <TraceDrawer log={selectedLog} onClose={() => setSelectedLog(null)} />
    </div>
  );
}
