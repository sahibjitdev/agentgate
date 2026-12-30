import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import AgentBadge from './AgentBadge.jsx';
import { DecisionBadge } from './TraceTable.jsx';

export default function TraceDrawer({ log, onClose }) {
  useEffect(() => {
    if (!log) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [log, onClose]);

  if (!log) return null;

  return (
    <>
      <div className="ag-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="ag-drawer bg-white shadow-lg border-start d-flex flex-column"
        role="dialog"
        aria-modal="true"
        aria-label="Trace inspection drawer"
      >
        <div className="p-3 border-bottom d-flex justify-content-between align-items-start bg-light">
          <div>
            <div className="d-flex align-items-center gap-2 mb-1">
              <DecisionBadge decision={log.decision} approvalStatus={log.approvalStatus} />
              <span className="badge text-bg-secondary">HTTP {log.statusCode}</span>
              <span className="badge text-bg-light border text-uppercase">{log.protocol}</span>
            </div>
            <h2 className="h6 mb-0 font-monospace text-break">{log.traceId}</h2>
          </div>
          <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
        </div>

        <div className="p-3 flex-grow-1">
          <dl className="row small mb-3">
            <dt className="col-sm-4 text-secondary">Timestamp</dt>
            <dd className="col-sm-8">{log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}</dd>

            <dt className="col-sm-4 text-secondary">Agent</dt>
            <dd className="col-sm-8">
              <AgentBadge agent={log.agentId} keyPrefix={log.agentKeyPrefix} showRole />
            </dd>

            <dt className="col-sm-4 text-secondary">Tool / Action</dt>
            <dd className="col-sm-8">
              <code>{log.tool}</code> · <code>{log.action}</code>
            </dd>

            <dt className="col-sm-4 text-secondary">Target</dt>
            <dd className="col-sm-8 text-break">
              {log.target ? <code>{log.target}</code> : <span className="text-muted">—</span>}
            </dd>

            <dt className="col-sm-4 text-secondary">Reason</dt>
            <dd className="col-sm-8 text-break">
              <code>{log.reason || '—'}</code>
            </dd>

            <dt className="col-sm-4 text-secondary">Matched Rules</dt>
            <dd className="col-sm-8">
              {log.matchedRuleIds?.length ? (
                <div className="d-flex flex-wrap gap-1">
                  {log.matchedRuleIds.map((ruleId) => (
                    <span key={ruleId} className="badge text-bg-dark font-monospace">
                      {ruleId}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="text-muted">None</span>
              )}
            </dd>

            <dt className="col-sm-4 text-secondary">Est. Cost / Latency</dt>
            <dd className="col-sm-8">
              ${Number(log.estimatedCostUsd ?? 0).toFixed(4)} · {log.latencyMs ?? 0} ms
            </dd>

            {log.redactedOutput && (
              <>
                <dt className="col-sm-4 text-secondary">Outbound Scan</dt>
                <dd className="col-sm-8">
                  <span className="badge text-bg-warning text-dark">Secrets Redacted</span>
                </dd>
              </>
            )}

            {log.reviewedAt && (
              <>
                <dt className="col-sm-4 text-secondary">Reviewed By</dt>
                <dd className="col-sm-8">
                  {log.reviewedBy || 'admin'} at {new Date(log.reviewedAt).toLocaleString()}
                  {log.reviewNote && <div className="text-muted fst-italic mt-1">“{log.reviewNote}”</div>}
                </dd>
              </>
            )}
          </dl>

          <div className="d-flex flex-wrap gap-2 mb-3">
            {log.approvalStatus === 'pending' && (
              <Link to="/approvals" className="btn btn-sm btn-warning" onClick={onClose}>
                Review in Approvals Queue
              </Link>
            )}
            {log.snapshotId && (
              <Link to="/snapshots" className="btn btn-sm btn-outline-primary" onClick={onClose}>
                Inspect Snapshot ({String(log.snapshotId).slice(-8)})
              </Link>
            )}
          </div>

          <div className="mb-3">
            <div className="small fw-semibold text-secondary mb-1">
              Inbound Parameters (stored redacted)
            </div>
            <pre className="ag-code-block mb-0">{JSON.stringify(log.params ?? {}, null, 2)}</pre>
          </div>

          {log.executionResult !== null && log.executionResult !== undefined && (
            <div className="mb-2">
              <div className="small fw-semibold text-secondary mb-1">Execution Result</div>
              <pre className="ag-code-block mb-0">
                {JSON.stringify(log.executionResult, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
