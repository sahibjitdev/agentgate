import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import {
  fetchKillSwitch,
  fetchLogStats,
  isRequestCanceled,
  updateKillSwitchRequest,
} from './api/client.js';
import Navbar from './components/Navbar.jsx';
import Agents from './pages/Agents.jsx';
import Approvals from './pages/Approvals.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Policies from './pages/Policies.jsx';
import Simulator from './pages/Simulator.jsx';
import Snapshots from './pages/Snapshots.jsx';

export default function App() {
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [killSwitch, setKillSwitch] = useState({ killSwitchActive: false, reason: null });
  const [killSwitchBusy, setKillSwitchBusy] = useState(false);
  const [globalError, setGlobalError] = useState(null);

  const syncHeaderState = useCallback(async (signal) => {
    try {
      const [stats, ks] = await Promise.all([fetchLogStats({}, signal), fetchKillSwitch(signal)]);
      setPendingApprovals(stats.kpis.pendingApprovals ?? 0);
      setKillSwitch(ks);
    } catch (err) {
      if (isRequestCanceled(err)) return;
      // Individual pages render their own inline error states; avoid noisy duplicates on load.
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    syncHeaderState(controller.signal);
    return () => controller.abort();
  }, [syncHeaderState]);

  const handleToggleKillSwitch = async () => {
    setKillSwitchBusy(true);
    setGlobalError(null);
    try {
      const nextState = !killSwitch.killSwitchActive;
      const updated = await updateKillSwitchRequest({
        killSwitchActive: nextState,
        reason: nextState ? 'Operator engaged kill switch from Command Center' : null,
      });
      setKillSwitch(updated);
    } catch (err) {
      setGlobalError(err.message);
    } finally {
      setKillSwitchBusy(false);
    }
  };

  const handleStatsLoaded = useCallback((kpis) => {
    if (kpis) {
      setPendingApprovals(kpis.pendingApprovals ?? 0);
      setKillSwitch((prev) => ({ ...prev, killSwitchActive: Boolean(kpis.killSwitchActive) }));
    }
  }, []);

  return (
    <div className="d-flex flex-column min-vh-100">
      <Navbar
        pendingApprovals={pendingApprovals}
        killSwitchActive={Boolean(killSwitch?.killSwitchActive)}
        killSwitchBusy={killSwitchBusy}
        onToggleKillSwitch={handleToggleKillSwitch}
      />

      {killSwitch?.killSwitchActive && (
        <div className="bg-danger text-white py-2 px-3 small fw-semibold text-center">
          GLOBAL KILL SWITCH ACTIVE — Every inbound REST & MCP agent tool call is currently rejected with HTTP 423 Locked.
        </div>
      )}

      <main className="container-fluid py-4 flex-grow-1" style={{ maxWidth: 1440 }}>
        {globalError && (
          <div className="alert alert-danger alert-dismissible" role="alert">
            {globalError}
            <button
              type="button"
              className="btn-close"
              aria-label="Close"
              onClick={() => setGlobalError(null)}
            />
          </div>
        )}

        <Routes>
          <Route path="/" element={<Dashboard onStatsLoaded={handleStatsLoaded} />} />
          <Route path="/approvals" element={<Approvals onQueueChanged={() => syncHeaderState()} />} />
          <Route
            path="/agents"
            element={
              <Agents
                killSwitch={killSwitch}
                killSwitchBusy={killSwitchBusy}
                onToggleKillSwitch={handleToggleKillSwitch}
                onStateChanged={() => syncHeaderState()}
              />
            }
          />
          <Route path="/snapshots" element={<Snapshots onRestored={() => syncHeaderState()} />} />
          <Route path="/policies" element={<Policies />} />
          <Route path="/simulator" element={<Simulator onRunCompleted={() => syncHeaderState()} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
