import AgentBadge from './AgentBadge.jsx';

export function DecisionBadge({ decision, approvalStatus }) {
  if (decision === 'ALLOW') {
    return <span className="badge text-bg-success">ALLOW</span>;
  }
  if (decision === 'BLOCK') {
    return <span className="badge text-bg-danger">BLOCK</span>;
  }
  if (decision === 'FLAG') {
    const suffix =
      approvalStatus && approvalStatus !== 'none' ? ` · ${approvalStatus.toUpperCase()}` : '';
    return <span className="badge text-bg-warning text-dark">FLAG{suffix}</span>;
  }
  return <span className="badge text-bg-secondary">{decision || 'UNKNOWN'}</span>;
}

export default function TraceTable({ logs = [], onSelectLog, emptyMessage = 'No audit traces match your filter.' }) {
  if (!logs.length) {
    return (
      <div className="text-center py-5 text-muted">
        <p className="mb-1 fw-medium">{emptyMessage}</p>
        <p className="small mb-0">Run a scenario in the Red-Team Simulator to generate live audit logs.</p>
      </div>
    );
  }

  return (
    <div className="table-responsive">
      <table className="table table-hover align-middle mb-0">
        <thead className="table-light">
          <tr>
            <th>Time</th>
            <th>Agent</th>
            <th>Protocol</th>
            <th>Tool & Action</th>
            <th>Target</th>
            <th>Verdict</th>
            <th>HTTP</th>
            <th className="text-end">Latency</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => (
            <tr
              key={log._id}
              className="ag-clickable-row"
              onClick={() => onSelectLog?.(log)}
            >
              <td className="text-nowrap small text-secondary">
                {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
              </td>
              <td>
                <AgentBadge agent={log.agentId} keyPrefix={log.agentKeyPrefix} />
              </td>
              <td>
                <span className="badge text-bg-light border text-uppercase text-secondary">
                  {log.protocol}
                </span>
              </td>
              <td className="text-nowrap">
                <code className="text-dark fw-semibold">{log.tool}</code>
                <span className="text-muted"> · {log.action}</span>
              </td>
              <td className="text-truncate" style={{ maxWidth: 220 }} title={log.target}>
                {log.target ? <code>{log.target}</code> : <span className="text-muted">—</span>}
              </td>
              <td>
                <DecisionBadge decision={log.decision} approvalStatus={log.approvalStatus} />
              </td>
              <td>
                <span className="badge text-bg-secondary">{log.statusCode}</span>
              </td>
              <td className="text-end small text-muted">{log.latencyMs ?? 0} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
