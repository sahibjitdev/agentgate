import { useCallback, useEffect, useState } from 'react';
import {
  createPolicyRequest,
  deletePolicyRequest,
  fetchPolicies,
  isRequestCanceled,
  updatePolicyRequest,
} from '../api/client.js';
import { DecisionBadge } from '../components/TraceTable.jsx';

const INITIAL_FORM = {
  ruleId: '',
  name: '',
  priority: 45,
  targetToolsText: '',
  targetActionsText: '',
  pattern: '',
  matchField: 'any',
  verdict: 'BLOCK',
  severity: 'high',
  description: '',
};

function splitCsv(text) {
  return text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

export default function Policies() {
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [form, setForm] = useState(INITIAL_FORM);
  const [creating, setCreating] = useState(false);

  const loadPolicies = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchPolicies(signal);
      setRules(list);
    } catch (err) {
      if (isRequestCanceled(err)) return;
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadPolicies(controller.signal);
    return () => controller.abort();
  }, [loadPolicies]);

  const handleCreate = async (event) => {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await createPolicyRequest({
        ruleId: form.ruleId.trim().toLowerCase(),
        name: form.name.trim(),
        priority: Number(form.priority),
        targetTools: splitCsv(form.targetToolsText),
        targetActions: splitCsv(form.targetActionsText),
        pattern: form.pattern.trim() || null,
        matchField: form.matchField,
        verdict: form.verdict,
        severity: form.severity,
        description: form.description.trim(),
      });
      setForm(INITIAL_FORM);
      await loadPolicies();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleToggleEnabled = async (rule) => {
    setBusyId(rule._id);
    setError(null);
    try {
      await updatePolicyRequest(rule._id, { enabled: !rule.enabled });
      await loadPolicies();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (rule) => {
    setBusyId(rule._id);
    setError(null);
    try {
      await deletePolicyRequest(rule._id);
      await loadPolicies();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div>
          <h1 className="h4 fw-bold mb-0">Deterministic Guardrail Policies</h1>
          <p className="text-muted small mb-0">
            Evaluated sorted by priority ascending; highest-severity match wins (<code>BLOCK &gt; FLAG &gt; ALLOW</code>) with zero LLM latency
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          disabled={loading}
          onClick={() => loadPolicies()}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-danger mb-0" role="alert">
          {error}
        </div>
      )}

      {/* Create Policy Form */}
      <div className="card shadow-sm border-0">
        <div className="card-header bg-white fw-semibold">Author New Policy Rule</div>
        <div className="card-body">
          <form className="row g-3" onSubmit={handleCreate}>
            <div className="col-12 col-md-3">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-rule-id">
                Rule ID
              </label>
              <input
                id="pol-rule-id"
                type="text"
                className="form-control form-control-sm font-monospace"
                placeholder="block-prod-orders"
                required
                value={form.ruleId}
                onChange={(e) => setForm((p) => ({ ...p, ruleId: e.target.value }))}
              />
            </div>

            <div className="col-12 col-md-4">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-name">
                Rule Name
              </label>
              <input
                id="pol-name"
                type="text"
                className="form-control form-control-sm"
                placeholder="Block edits to shipped orders"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>

            <div className="col-4 col-md-1">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-prio">
                Priority
              </label>
              <input
                id="pol-prio"
                type="number"
                min={0}
                max={1000000}
                className="form-control form-control-sm"
                required
                value={form.priority}
                onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
              />
            </div>

            <div className="col-4 col-md-2">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-verdict">
                Verdict
              </label>
              <select
                id="pol-verdict"
                className="form-select form-select-sm"
                value={form.verdict}
                onChange={(e) => setForm((p) => ({ ...p, verdict: e.target.value }))}
              >
                <option value="BLOCK">BLOCK</option>
                <option value="FLAG">FLAG</option>
                <option value="ALLOW">ALLOW</option>
              </select>
            </div>

            <div className="col-4 col-md-2">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-severity">
                Severity
              </label>
              <select
                id="pol-severity"
                className="form-select form-select-sm"
                value={form.severity}
                onChange={(e) => setForm((p) => ({ ...p, severity: e.target.value }))}
              >
                <option value="critical">critical</option>
                <option value="high">high</option>
                <option value="medium">medium</option>
                <option value="low">low</option>
              </select>
            </div>

            <div className="col-12 col-md-3">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-tools">
                Target Tools (comma-sep, blank = all)
              </label>
              <input
                id="pol-tools"
                type="text"
                className="form-control form-control-sm font-monospace"
                placeholder="db.records, fs.files"
                value={form.targetToolsText}
                onChange={(e) => setForm((p) => ({ ...p, targetToolsText: e.target.value }))}
              />
            </div>

            <div className="col-12 col-md-3">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-actions">
                Target Actions (comma-sep, blank = all)
              </label>
              <input
                id="pol-actions"
                type="text"
                className="form-control form-control-sm font-monospace"
                placeholder="write, update, delete"
                value={form.targetActionsText}
                onChange={(e) => setForm((p) => ({ ...p, targetActionsText: e.target.value }))}
              />
            </div>

            <div className="col-8 col-md-4">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-pattern">
                Regex Pattern (&le; 512 chars, optional)
              </label>
              <input
                id="pol-pattern"
                type="text"
                maxLength={512}
                className="form-control form-control-sm font-monospace"
                placeholder="^ord-1001$"
                value={form.pattern}
                onChange={(e) => setForm((p) => ({ ...p, pattern: e.target.value }))}
              />
            </div>

            <div className="col-4 col-md-2">
              <label className="form-label small text-secondary mb-1" htmlFor="pol-field">
                Match Field
              </label>
              <select
                id="pol-field"
                className="form-select form-select-sm"
                value={form.matchField}
                onChange={(e) => setForm((p) => ({ ...p, matchField: e.target.value }))}
              >
                <option value="any">any</option>
                <option value="target">target</option>
                <option value="params">params</option>
              </select>
            </div>

            <div className="col-12 col-md-10">
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Rule description / rationale…"
                maxLength={1000}
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              />
            </div>

            <div className="col-12 col-md-2">
              <button type="submit" className="btn btn-primary btn-sm w-100" disabled={creating}>
                {creating ? 'Saving…' : 'Add Policy'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Policies Table */}
      <div className="card shadow-sm border-0">
        <div className="card-header bg-white fw-semibold">Configured Rules ({rules.length})</div>
        <div className="card-body p-0">
          {loading ? (
            <div className="text-center py-5 text-secondary">
              <span className="spinner-border spinner-border-sm me-2" role="status" />
              Loading policy rules…
            </div>
          ) : rules.length === 0 ? (
            <div className="text-center py-5 text-muted">
              No policy rules configured. Add a rule above or run <code>npm run seed</code>.
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Prio</th>
                    <th>Rule</th>
                    <th>Scope (Tools / Actions)</th>
                    <th>Regex & Field</th>
                    <th>Verdict</th>
                    <th>Severity</th>
                    <th>State</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule) => (
                    <tr key={rule._id} className={rule.enabled ? '' : 'table-light text-muted'}>
                      <td className="fw-bold">{rule.priority}</td>
                      <td>
                        <div className="fw-semibold">{rule.name}</div>
                        <div className="small font-monospace text-secondary">{rule.ruleId}</div>
                        {rule.description && (
                          <div className="small text-muted">{rule.description}</div>
                        )}
                      </td>
                      <td className="small">
                        <div>
                          Tools:{' '}
                          <code>{rule.targetTools?.length ? rule.targetTools.join(', ') : '*'}</code>
                        </div>
                        <div>
                          Actions:{' '}
                          <code>{rule.targetActions?.length ? rule.targetActions.join(', ') : '*'}</code>
                        </div>
                      </td>
                      <td className="small" style={{ maxWidth: 240 }}>
                        {rule.pattern ? (
                          <>
                            <span className="badge text-bg-light border me-1">{rule.matchField}</span>
                            <code className="text-break">{rule.pattern}</code>
                          </>
                        ) : (
                          <span className="text-muted">Any payload</span>
                        )}
                      </td>
                      <td>
                        <DecisionBadge decision={rule.verdict} />
                      </td>
                      <td>
                        <span className="badge text-bg-light border text-dark">{rule.severity}</span>
                      </td>
                      <td>
                        <span className={`badge ${rule.enabled ? 'text-bg-success' : 'text-bg-secondary'}`}>
                          {rule.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </td>
                      <td className="text-end text-nowrap">
                        <div className="btn-group btn-group-sm">
                          <button
                            type="button"
                            className="btn btn-outline-secondary"
                            disabled={busyId === rule._id}
                            onClick={() => handleToggleEnabled(rule)}
                          >
                            {rule.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-danger"
                            disabled={busyId === rule._id}
                            onClick={() => handleDelete(rule)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
