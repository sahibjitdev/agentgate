import { useCallback, useEffect, useState } from 'react';
import {
  createAgentRequest,
  fetchAgents,
  isRequestCanceled,
  quarantineAgentRequest,
  rotateAgentKeyRequest,
} from '../api/client.js';
import AgentBadge from '../components/AgentBadge.jsx';

export default function Agents({ killSwitch, onToggleKillSwitch, killSwitchBusy, onStateChanged }) {
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyAgentId, setBusyAgentId] = useState(null);

  const [form, setForm] = useState({
    name: '',
    role: 'operations',
    maxCallsPerWindow: 20,
    budgetLimitUsd: 5,
  });
  const [creating, setCreating] = useState(false);

  // Copyable modal shown ONCE when a raw key is issued on create or rotate-key
  const [issuedKeyModal, setIssuedKeyModal] = useState(null);
  const [copied, setCopied] = useState(false);

  const loadAgents = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAgents(signal);
      setAgents(list);
    } catch (err) {
      if (isRequestCanceled(err)) return;
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadAgents(controller.signal);
    return () => controller.abort();
  }, [loadAgents]);

  const handleCreate = async (event) => {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await createAgentRequest({
        name: form.name.trim(),
        role: form.role.trim() || 'general',
        maxCallsPerWindow: Number(form.maxCallsPerWindow),
        budgetLimitUsd: Number(form.budgetLimitUsd),
      });
      setForm({ name: '', role: 'operations', maxCallsPerWindow: 20, budgetLimitUsd: 5 });
      setCopied(false);
      setIssuedKeyModal({
        title: `API Key Created for ${res.agent.name}`,
        slug: res.agent.slug,
        apiKey: res.apiKey,
      });
      await loadAgents();
      onStateChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleToggleQuarantine = async (agent) => {
    setBusyAgentId(agent._id);
    setError(null);
    try {
      const nextQuarantined = agent.status !== 'quarantined';
      await quarantineAgentRequest(agent._id, {
        quarantined: nextQuarantined,
        reason: nextQuarantined ? 'Manual operator quarantine' : undefined,
      });
      await loadAgents();
      onStateChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAgentId(null);
    }
  };

  const handleRotateKey = async (agent) => {
    setBusyAgentId(agent._id);
    setError(null);
    try {
      const res = await rotateAgentKeyRequest(agent._id);
      setCopied(false);
      setIssuedKeyModal({
        title: `Rotated API Key for ${res.agent.name}`,
        slug: res.agent.slug,
        apiKey: res.apiKey,
      });
      await loadAgents();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAgentId(null);
    }
  };

  const copyIssuedKey = async () => {
    if (!issuedKeyModal?.apiKey) return;
    try {
      await navigator.clipboard.writeText(issuedKeyModal.apiKey);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div>
          <h1 className="h4 fw-bold mb-0">Agent Registry & Emergency Controls</h1>
          <p className="text-muted small mb-0">
            Manage SHA-256 authenticated identities, rate/budget ceilings, individual quarantine, and the Global Kill Switch
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          disabled={loading}
          onClick={() => loadAgents()}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-danger mb-0" role="alert">
          {error}
        </div>
      )}

      {/* Global Kill Switch Card */}
      <div
        className={`card shadow-sm border-0 border-start border-4 ${
          killSwitch?.killSwitchActive ? 'border-danger bg-danger-subtle' : 'border-success'
        }`}
      >
        <div className="card-body d-flex justify-content-between align-items-center flex-wrap gap-3">
          <div>
            <div className="d-flex align-items-center gap-2">
              <h2 className="h6 fw-bold mb-0">Global Emergency Kill Switch</h2>
              <span className={`badge ${killSwitch?.killSwitchActive ? 'text-bg-danger' : 'text-bg-success'}`}>
                {killSwitch?.killSwitchActive ? 'ACTIVE — ALL TRAFFIC LOCKED (HTTP 423)' : 'INACTIVE — NORMAL OPERATION'}
              </span>
            </div>
            <p className="small text-secondary mb-0 mt-1">
              Persisted in MongoDB <code>SystemConfig</code>. Engaging immediately blocks all REST and MCP tool calls across every agent.
              {killSwitch?.reason ? ` Reason: "${killSwitch.reason}"` : ''}
            </p>
          </div>
          <button
            type="button"
            className={`btn ${killSwitch?.killSwitchActive ? 'btn-success' : 'btn-danger'}`}
            disabled={killSwitchBusy}
            onClick={onToggleKillSwitch}
          >
            {killSwitchBusy
              ? 'Updating…'
              : killSwitch?.killSwitchActive
                ? 'Disengage Kill Switch'
                : 'Engage Global Kill Switch'}
          </button>
        </div>
      </div>

      {/* Register Agent Form */}
      <div className="card shadow-sm border-0">
        <div className="card-header bg-white fw-semibold">Register New Agent</div>
        <div className="card-body">
          <form className="row g-3 align-items-end" onSubmit={handleCreate}>
            <div className="col-12 col-md-4">
              <label className="form-label small text-secondary mb-1" htmlFor="agent-name">
                Agent Name
              </label>
              <input
                id="agent-name"
                type="text"
                className="form-control form-control-sm"
                placeholder="e.g. Refund Triage Agent"
                required
                maxLength={100}
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>

            <div className="col-6 col-md-2">
              <label className="form-label small text-secondary mb-1" htmlFor="agent-role">
                Role
              </label>
              <input
                id="agent-role"
                type="text"
                className="form-control form-control-sm"
                required
                maxLength={50}
                value={form.role}
                onChange={(e) => setForm((prev) => ({ ...prev, role: e.target.value }))}
              />
            </div>

            <div className="col-6 col-md-2">
              <label className="form-label small text-secondary mb-1" htmlFor="agent-rate">
                Max Calls / Window
              </label>
              <input
                id="agent-rate"
                type="number"
                min={1}
                max={100000}
                className="form-control form-control-sm"
                required
                value={form.maxCallsPerWindow}
                onChange={(e) => setForm((prev) => ({ ...prev, maxCallsPerWindow: e.target.value }))}
              />
            </div>

            <div className="col-6 col-md-2">
              <label className="form-label small text-secondary mb-1" htmlFor="agent-budget">
                Budget Limit (USD)
              </label>
              <input
                id="agent-budget"
                type="number"
                min={0}
                step="0.25"
                className="form-control form-control-sm"
                required
                value={form.budgetLimitUsd}
                onChange={(e) => setForm((prev) => ({ ...prev, budgetLimitUsd: e.target.value }))}
              />
            </div>

            <div className="col-6 col-md-2">
              <button type="submit" className="btn btn-primary btn-sm w-100" disabled={creating}>
                {creating ? 'Creating…' : 'Create & Issue Key'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Agents Table */}
      <div className="card shadow-sm border-0">
        <div className="card-header bg-white fw-semibold">Registered Agents ({agents.length})</div>
        <div className="card-body p-0">
          {loading ? (
            <div className="text-center py-5 text-secondary">
              <span className="spinner-border spinner-border-sm me-2" role="status" />
              Loading registered agents…
            </div>
          ) : agents.length === 0 ? (
            <div className="text-center py-5 text-muted">
              No agents registered yet. Use the form above or run <code>npm run seed</code>.
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Agent</th>
                    <th>Slug</th>
                    <th>Key Prefix</th>
                    <th>Rate Cap</th>
                    <th>Spend / Budget</th>
                    <th>Quarantine Reason</th>
                    <th>Last Active</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {agents.map((agent) => {
                    const isQuarantined = agent.status === 'quarantined';
                    const isBusy = busyAgentId === agent._id;
                    return (
                      <tr key={agent._id}>
                        <td>
                          <AgentBadge agent={agent} showRole />
                        </td>
                        <td>
                          <code>{agent.slug}</code>
                        </td>
                        <td>
                          <code className="text-secondary">{agent.apiKeyPrefix}…</code>
                        </td>
                        <td className="small">{agent.maxCallsPerWindow} / window</td>
                        <td className="small">
                          <span className="fw-semibold">${Number(agent.spentUsd ?? 0).toFixed(2)}</span>
                          <span className="text-muted"> / ${Number(agent.budgetLimitUsd ?? 0).toFixed(2)}</span>
                        </td>
                        <td className="small">
                          {agent.quarantineReason ? (
                            <code className="text-danger">{agent.quarantineReason}</code>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="small text-secondary text-nowrap">
                          {agent.lastActiveAt ? new Date(agent.lastActiveAt).toLocaleString() : 'Never'}
                        </td>
                        <td className="text-end text-nowrap">
                          <div className="btn-group btn-group-sm">
                            <button
                              type="button"
                              className={`btn ${isQuarantined ? 'btn-outline-success' : 'btn-outline-warning'}`}
                              disabled={isBusy}
                              onClick={() => handleToggleQuarantine(agent)}
                            >
                              {isQuarantined ? 'Release' : 'Quarantine'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-secondary"
                              disabled={isBusy}
                              onClick={() => handleRotateKey(agent)}
                            >
                              Rotate Key
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* One-time Raw API Key Modal */}
      {issuedKeyModal && (
        <>
          <div className="modal-backdrop fade show" />
          <div className="modal d-block" tabIndex="-1" role="dialog" aria-modal="true">
            <div className="modal-dialog modal-dialog-centered">
              <div className="modal-content shadow">
                <div className="modal-header bg-warning-subtle">
                  <h2 className="modal-title h6 fw-bold mb-0">{issuedKeyModal.title}</h2>
                  <button
                    type="button"
                    className="btn-close"
                    aria-label="Close"
                    onClick={() => setIssuedKeyModal(null)}
                  />
                </div>
                <div className="modal-body">
                  <div className="alert alert-warning small py-2">
                    <strong>Store this API key now.</strong> AgentGate hashes keys with SHA-256 at rest and never stores or displays plaintext keys again.
                  </div>
                  <label className="form-label small text-secondary mb-1">
                    <code>x-agent-key</code> for <code>{issuedKeyModal.slug}</code>
                  </label>
                  <div className="input-group">
                    <input
                      type="text"
                      className="form-control font-monospace"
                      readOnly
                      value={issuedKeyModal.apiKey}
                    />
                    <button type="button" className="btn btn-primary" onClick={copyIssuedKey}>
                      {copied ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-dark btn-sm"
                    onClick={() => setIssuedKeyModal(null)}
                  >
                    I Have Saved This Key
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
