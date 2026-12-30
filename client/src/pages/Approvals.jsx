import { useCallback, useEffect, useState } from 'react';
import {
  fetchApprovals,
  isRequestCanceled,
  submitApprovalDecision,
} from '../api/client.js';
import ApprovalCard from '../components/ApprovalCard.jsx';

export default function Approvals({ onQueueChanged }) {
  const [statusFilter, setStatusFilter] = useState('pending');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const loadApprovals = useCallback(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchApprovals({ status: statusFilter }, signal);
        setItems(res.items);
      } catch (err) {
        if (isRequestCanceled(err)) return;
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [statusFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadApprovals(controller.signal);
    return () => controller.abort();
  }, [loadApprovals]);

  const handleDecision = async (logId, decision, note) => {
    setBusyId(logId);
    setError(null);
    setBanner(null);
    try {
      const updated = await submitApprovalDecision(logId, {
        decision,
        note: note?.trim() ? note.trim() : undefined,
      });
      setBanner({
        type: decision === 'approve' ? 'success' : 'secondary',
        text:
          decision === 'approve'
            ? `Approved and replayed ${updated.tool} · ${updated.action}${
                updated.snapshotId ? ' (pre-mutation snapshot captured).' : '.'
              }`
            : `Denied ${updated.tool} · ${updated.action}.`,
      });
      await loadApprovals();
      onQueueChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div>
          <h1 className="h4 fw-bold mb-0">Human-in-the-Loop (HITL) Approvals</h1>
          <p className="text-muted small mb-0">
            Review FLAGged tool invocations before execution; approvals automatically capture pre-mutation snapshots
          </p>
        </div>

        <div className="d-flex gap-2">
          <div className="btn-group btn-group-sm" role="group" aria-label="Approval status filter">
            {[
              { value: 'pending', label: 'Pending' },
              { value: 'approved', label: 'Approved' },
              { value: 'denied', label: 'Denied' },
              { value: 'all', label: 'All Flagged' },
            ].map((tab) => (
              <button
                key={tab.value}
                type="button"
                className={`btn ${statusFilter === tab.value ? 'btn-primary' : 'btn-outline-primary'}`}
                onClick={() => setStatusFilter(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={loading}
            onClick={() => loadApprovals()}
          >
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div className={`alert alert-${banner.type} alert-dismissible mb-0`} role="alert">
          {banner.text}
          <button type="button" className="btn-close" aria-label="Close" onClick={() => setBanner(null)} />
        </div>
      )}

      {error && (
        <div className="alert alert-danger mb-0" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card shadow-sm border-0">
          <div className="card-body text-center py-5 text-secondary">
            <span className="spinner-border spinner-border-sm me-2" role="status" />
            Loading approval queue…
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="card shadow-sm border-0">
          <div className="card-body text-center py-5 text-muted">
            <p className="fw-medium mb-1">No {statusFilter === 'all' ? 'flagged' : statusFilter} tool calls found.</p>
            <p className="small mb-0">
              Trigger “Risky Bulk Customer Tier Upgrade” in the Red-Team Simulator to test the HITL workflow.
            </p>
          </div>
        </div>
      ) : (
        <div>
          {items.map((item) => (
            <ApprovalCard
              key={item._id}
              item={item}
              onDecide={handleDecision}
              busy={busyId === item._id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
