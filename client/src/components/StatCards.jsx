export default function StatCards({ kpis }) {
  const stats = kpis ?? {
    totalCalls: 0,
    allowedCalls: 0,
    flaggedCalls: 0,
    blockedCalls: 0,
    pendingApprovals: 0,
    activeAgents: 0,
    quarantinedAgents: 0,
    totalSnapshots: 0,
    rolledBackSnapshots: 0,
  };

  const cards = [
    {
      label: 'Total Inspected Calls',
      value: stats.totalCalls,
      sub: `${stats.allowedCalls} allowed`,
      accent: 'border-primary',
      textClass: 'text-primary',
    },
    {
      label: 'Blocked Threats',
      value: stats.blockedCalls,
      sub: `${stats.quarantinedAgents} agent(s) quarantined`,
      accent: 'border-danger',
      textClass: 'text-danger',
    },
    {
      label: 'Pending HITL Approvals',
      value: stats.pendingApprovals,
      sub: `${stats.flaggedCalls} total flagged`,
      accent: 'border-warning',
      textClass: 'text-warning-emphasis',
    },
    {
      label: 'Rollback Snapshots',
      value: stats.totalSnapshots,
      sub: `${stats.rolledBackSnapshots} restored`,
      accent: 'border-info',
      textClass: 'text-info-emphasis',
    },
  ];

  return (
    <div className="row g-3">
      {cards.map((card) => (
        <div className="col-12 col-sm-6 col-xl-3" key={card.label}>
          <div className={`card shadow-sm h-100 border-0 border-start border-4 ${card.accent}`}>
            <div className="card-body">
              <div className="text-secondary small text-uppercase fw-semibold">{card.label}</div>
              <div className={`display-6 fw-bold my-1 ${card.textClass}`}>{card.value}</div>
              <div className="text-muted small">{card.sub}</div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
