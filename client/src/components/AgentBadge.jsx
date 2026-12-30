export default function AgentBadge({ agent, keyPrefix = null, showRole = false }) {
  if (!agent || typeof agent !== 'object') {
    return (
      <span className="badge text-bg-secondary fw-normal">
        {keyPrefix ? `key:${keyPrefix}…` : 'system / unknown'}
      </span>
    );
  }

  const isQuarantined = agent.status === 'quarantined';
  return (
    <span className="d-inline-flex align-items-center gap-1 flex-wrap">
      <span className="fw-medium text-dark">{agent.name || agent.slug}</span>
      <span className={`badge ${isQuarantined ? 'text-bg-danger' : 'text-bg-success'}`}>
        {isQuarantined ? 'Quarantined' : 'Active'}
      </span>
      {showRole && agent.role && (
        <span className="badge text-bg-light border text-secondary">{agent.role}</span>
      )}
    </span>
  );
}
