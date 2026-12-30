import { useState } from 'react';
import { NavLink } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/approvals', label: 'Approvals', badgeKey: 'pendingApprovals' },
  { to: '/agents', label: 'Agents' },
  { to: '/snapshots', label: 'Snapshots' },
  { to: '/policies', label: 'Policies' },
  { to: '/simulator', label: 'Red-Team Simulator' },
];

export default function Navbar({
  pendingApprovals = 0,
  killSwitchActive = false,
  onToggleKillSwitch,
  killSwitchBusy = false,
}) {
  const [navOpen, setNavOpen] = useState(false);

  return (
    <nav className="navbar navbar-expand-lg navbar-dark bg-dark border-bottom border-secondary sticky-top">
      <div className="container-fluid">
        <NavLink className="navbar-brand fw-bold d-flex align-items-center gap-2" to="/">
          <span className="badge text-bg-primary">AG</span>
          <span>AgentGate</span>
        </NavLink>

        <button
          type="button"
          className="navbar-toggler"
          aria-controls="agentgate-navbar"
          aria-expanded={navOpen}
          aria-label="Toggle navigation"
          onClick={() => setNavOpen((prev) => !prev)}
        >
          <span className="navbar-toggler-icon" />
        </button>

        <div className={`collapse navbar-collapse ${navOpen ? 'show' : ''}`} id="agentgate-navbar">
          <ul className="navbar-nav me-auto mb-2 mb-lg-0">
            {NAV_ITEMS.map((item) => (
              <li className="nav-item" key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={() => setNavOpen(false)}
                  className={({ isActive }) =>
                    `nav-link d-flex align-items-center gap-1 ${isActive ? 'active fw-semibold' : ''}`
                  }
                >
                  <span>{item.label}</span>
                  {item.badgeKey === 'pendingApprovals' && pendingApprovals > 0 && (
                    <span className="badge rounded-pill text-bg-warning text-dark">
                      {pendingApprovals}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="d-flex align-items-center gap-2">
            <span
              className={`badge ${killSwitchActive ? 'text-bg-danger' : 'text-bg-success'}`}
              title="Global Gateway Status"
            >
              {killSwitchActive ? 'KILL SWITCH ENGAGED' : 'Gateway Armed'}
            </span>
            {onToggleKillSwitch && (
              <button
                type="button"
                className={`btn btn-sm ${killSwitchActive ? 'btn-outline-light' : 'btn-danger'}`}
                disabled={killSwitchBusy}
                onClick={onToggleKillSwitch}
              >
                {killSwitchBusy
                  ? 'Updating…'
                  : killSwitchActive
                    ? 'Resume Traffic'
                    : 'Engage Kill Switch'}
              </button>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
