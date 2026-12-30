import { useState } from 'react';
import AgentBadge from './AgentBadge.jsx';

export default function ApprovalCard({ item, onDecide, busy = false }) {
  const [note, setNote] = useState('');
  const isPending = item.approvalStatus === 'pending';

  return (
    <div className="card shadow-sm border-0 mb-3">
      <div className="card-header bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <span
            className={`badge ${
              item.approvalStatus === 'pending'
                ? 'text-bg-warning text-dark'
                : item.approvalStatus === 'approved'
                  ? 'text-bg-success'
                  : 'text-bg-danger'
            }`}
          >
            {item.approvalStatus.toUpperCase()}
          </span>
          <code className="fw-semibold text-dark">{item.tool}</code>
          <span className="text-muted">·</span>
          <code>{item.action}</code>
          {item.target && (
            <>
              <span className="text-muted">→</span>
              <code className="text-primary">{item.target}</code>
            </>
          )}
        </div>
        <span className="small text-secondary">
          {item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}
        </span>
      </div>

      <div className="card-body">
        <div className="row g-3 mb-3 small">
          <div className="col-12 col-md-4">
            <div className="text-secondary">Requesting Agent</div>
            <AgentBadge agent={item.agentId} keyPrefix={item.agentKeyPrefix} showRole />
          </div>
          <div className="col-12 col-md-4">
            <div className="text-secondary">Flag Trigger / Rules</div>
            <div>
              <code>{item.reason || 'FLAGGED'}</code>
              {item.matchedRuleIds?.length > 0 && (
                <div className="mt-1 d-flex flex-wrap gap-1">
                  {item.matchedRuleIds.map((rule) => (
                    <span key={rule} className="badge text-bg-light border text-dark font-monospace">
                      {rule}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="col-12 col-md-4">
            <div className="text-secondary">Estimated Cost</div>
            <div className="fw-medium">${Number(item.estimatedCostUsd ?? 0).toFixed(4)}</div>
          </div>
        </div>

        <div className="mb-3">
          <div className="small fw-semibold text-secondary mb-1">Parameters Payload</div>
          <pre className="ag-code-block mb-0">{JSON.stringify(item.params ?? {}, null, 2)}</pre>
        </div>

        {isPending ? (
          <div className="row g-2 align-items-center">
            <div className="col-12 col-md">
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Optional reviewer note (audit reason)…"
                value={note}
                maxLength={1000}
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-auto d-flex gap-2">
              <button
                type="button"
                className="btn btn-sm btn-success"
                disabled={busy}
                onClick={() => onDecide(item._id, 'approve', note)}
              >
                {busy ? 'Processing…' : 'Approve & Replay'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-danger"
                disabled={busy}
                onClick={() => onDecide(item._id, 'deny', note)}
              >
                Deny Call
              </button>
            </div>
          </div>
        ) : (
          <div className="small text-secondary border-top pt-2">
            Reviewed by <strong>{item.reviewedBy || 'admin'}</strong>{' '}
            {item.reviewedAt ? `on ${new Date(item.reviewedAt).toLocaleString()}` : ''}
            {item.reviewNote ? ` — Note: "${item.reviewNote}"` : ''}
          </div>
        )}
      </div>
    </div>
  );
}
