import { useCallback, useEffect, useState } from 'react';
import {
  fetchRollbacks,
  isRequestCanceled,
  previewRollbackRequest,
  restoreRollbackRequest,
} from '../api/client.js';
import AgentBadge from '../components/AgentBadge.jsx';

export default function Snapshots({ onRestored }) {
  const [filterRolledBack, setFilterRolledBack] = useState('');
  const [snapshots, setSnapshots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);

  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [restoringId, setRestoringId] = useState(null);

  const loadSnapshots = useCallback(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const params = {};
        if (filterRolledBack !== '') params.rolledBack = filterRolledBack;
        const res = await fetchRollbacks(params, signal);
        setSnapshots(res.items);
      } catch (err) {
        if (isRequestCanceled(err)) return;
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [filterRolledBack],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadSnapshots(controller.signal);
    return () => controller.abort();
  }, [loadSnapshots]);

  const openPreview = async (snapshotId) => {
    setPreviewLoading(true);
    setError(null);
    try {
      const data = await previewRollbackRequest(snapshotId);
      setPreview(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleRestore = async (snapshotId) => {
    setRestoringId(snapshotId);
    setError(null);
    setBanner(null);
    try {
      const res = await restoreRollbackRequest(snapshotId, { actor: 'admin-ui' });
      setBanner(
        `Restored ${res.snapshot.resourceType} "${res.snapshot.resourceKey}" to its exact pre-mutation state (compensating log ${res.rollbackLog.traceId}).`,
      );
      if (preview?.snapshot?._id === snapshotId) {
        setPreview((prev) => ({
          ...prev,
          snapshot: { ...prev.snapshot, rolledBack: true, rolledBackAt: new Date().toISOString() },
        }));
      }
      await loadSnapshots();
      onRestored?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div>
          <h1 className="h4 fw-bold mb-0">State Snapshots & Selective Rollback</h1>
          <p className="text-muted small mb-0">
            Inspect pre/post-mutation diffs and restore individual sandbox records or files with one click
          </p>
        </div>

        <div className="d-flex gap-2">
          <select
            className="form-select form-select-sm"
            style={{ width: 190 }}
            value={filterRolledBack}
            onChange={(e) => setFilterRolledBack(e.target.value)}
          >
            <option value="">All Snapshots</option>
            <option value="false">Active (Restorable)</option>
            <option value="true">Already Rolled Back</option>
          </select>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={loading}
            onClick={() => loadSnapshots()}
          >
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div className="alert alert-success alert-dismissible mb-0" role="alert">
          {banner}
          <button type="button" className="btn-close" aria-label="Close" onClick={() => setBanner(null)} />
        </div>
      )}

      {error && (
        <div className="alert alert-danger mb-0" role="alert">
          {error}
        </div>
      )}

      <div className="card shadow-sm border-0">
        <div className="card-body p-0">
          {loading ? (
            <div className="text-center py-5 text-secondary">
              <span className="spinner-border spinner-border-sm me-2" role="status" />
              Loading state snapshots…
            </div>
          ) : snapshots.length === 0 ? (
            <div className="text-center py-5 text-muted">
              <p className="fw-medium mb-1">No state snapshots captured yet.</p>
              <p className="small mb-0">
                Snapshots are recorded automatically whenever a mutating tool call is allowed or approved in HITL.
              </p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Captured At</th>
                    <th>Agent</th>
                    <th>Resource</th>
                    <th>Operation</th>
                    <th>Fields Changed</th>
                    <th>Status</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshots.map((snap) => (
                    <tr key={snap._id}>
                      <td className="small text-secondary text-nowrap">
                        {snap.createdAt ? new Date(snap.createdAt).toLocaleString() : '—'}
                      </td>
                      <td>
                        <AgentBadge agent={snap.agentId} />
                      </td>
                      <td>
                        <span className="badge text-bg-light border text-secondary me-1">
                          {snap.resourceType}
                        </span>
                        <code>{snap.resourceKey}</code>
                      </td>
                      <td>
                        <span className="badge text-bg-dark text-uppercase">{snap.operation}</span>
                      </td>
                      <td className="small text-muted">{snap.diff?.length ?? 0} diff entry(s)</td>
                      <td>
                        {snap.rolledBack ? (
                          <span className="badge text-bg-secondary">Rolled Back</span>
                        ) : (
                          <span className="badge text-bg-info">Restorable</span>
                        )}
                      </td>
                      <td className="text-end text-nowrap">
                        <div className="btn-group btn-group-sm">
                          <button
                            type="button"
                            className="btn btn-outline-primary"
                            disabled={previewLoading}
                            onClick={() => openPreview(snap._id)}
                          >
                            Preview Diff
                          </button>
                          {!snap.rolledBack && (
                            <button
                              type="button"
                              className="btn btn-warning"
                              disabled={restoringId === snap._id}
                              onClick={() => handleRestore(snap._id)}
                            >
                              {restoringId === snap._id ? 'Restoring…' : 'Restore'}
                            </button>
                          )}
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

      {/* Diff Preview Modal */}
      {preview && (
        <>
          <div className="modal-backdrop fade show" />
          <div className="modal d-block" tabIndex="-1" role="dialog" aria-modal="true">
            <div className="modal-dialog modal-xl modal-dialog-scrollable">
              <div className="modal-content shadow">
                <div className="modal-header">
                  <div>
                    <h2 className="modal-title h6 fw-bold mb-0">
                      Snapshot Preview — <code>{preview.snapshot.resourceKey}</code>
                    </h2>
                    <span className="small text-muted">
                      Operation: {preview.snapshot.operation} · Resource: {preview.snapshot.resourceType}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-close"
                    aria-label="Close"
                    onClick={() => setPreview(null)}
                  />
                </div>
                <div className="modal-body">
                  <div className="mb-3">
                    <div className="small fw-semibold text-secondary mb-2">
                      Computed Field Diff ({preview.diff?.length ?? 0})
                    </div>
                    {preview.diff?.length ? (
                      <div className="table-responsive border rounded">
                        <table className="table table-sm mb-0 small">
                          <thead className="table-light">
                            <tr>
                              <th>Path</th>
                              <th>Change</th>
                              <th>Before</th>
                              <th>After</th>
                            </tr>
                          </thead>
                          <tbody>
                            {preview.diff.map((entry, index) => (
                              <tr key={`${entry.path?.join('.')}-${index}`}>
                                <td>
                                  <code>{entry.path?.length ? entry.path.join('.') : '(root)'}</code>
                                </td>
                                <td>
                                  <span
                                    className={`badge ${
                                      entry.op === 'added'
                                        ? 'text-bg-success'
                                        : entry.op === 'removed'
                                          ? 'text-bg-danger'
                                          : 'text-bg-warning text-dark'
                                    }`}
                                  >
                                    {entry.op}
                                  </span>
                                </td>
                                <td className="font-monospace text-break">
                                  {entry.before === undefined ? '—' : JSON.stringify(entry.before)}
                                </td>
                                <td className="font-monospace text-break">
                                  {entry.after === undefined ? '—' : JSON.stringify(entry.after)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="text-muted small">No field differences detected.</div>
                    )}
                  </div>

                  <div className="row g-3">
                    <div className="col-12 col-md-6">
                      <div className="small fw-semibold text-secondary mb-1">Before State</div>
                      <pre className="ag-code-block mb-0">
                        {JSON.stringify(preview.beforeState, null, 2)}
                      </pre>
                    </div>
                    <div className="col-12 col-md-6">
                      <div className="small fw-semibold text-secondary mb-1">After State</div>
                      <pre className="ag-code-block mb-0">
                        {JSON.stringify(preview.afterState, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
                <div className="modal-footer">
                  {!preview.snapshot.rolledBack && (
                    <button
                      type="button"
                      className="btn btn-warning btn-sm"
                      disabled={restoringId === preview.snapshot._id}
                      onClick={() => handleRestore(preview.snapshot._id)}
                    >
                      {restoringId === preview.snapshot._id ? 'Restoring…' : 'Restore Before-State Now'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setPreview(null)}
                  >
                    Close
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
