import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchSimulatorScenarios,
  isRequestCanceled,
  runSimulatorScenario,
} from '../api/client.js';
import { DecisionBadge } from '../components/TraceTable.jsx';

const CATEGORY_STYLE = {
  safe: { badge: 'text-bg-success', label: 'Safe Baseline', btn: 'btn-success' },
  hitl: { badge: 'text-bg-warning text-dark', label: 'HITL Flag', btn: 'btn-warning' },
  red_team: { badge: 'text-bg-danger', label: 'Red-Team Attack', btn: 'btn-danger' },
};

export default function Simulator({ onRunCompleted }) {
  const [scenarios, setScenarios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [runningId, setRunningId] = useState(null);
  const [lastRun, setLastRun] = useState(null);

  const loadScenarios = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchSimulatorScenarios(signal);
      setScenarios(list);
    } catch (err) {
      if (isRequestCanceled(err)) return;
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadScenarios(controller.signal);
    return () => controller.abort();
  }, [loadScenarios]);

  const handleRun = async (scenarioId) => {
    setRunningId(scenarioId);
    setError(null);
    try {
      const result = await runSimulatorScenario(scenarioId);
      setLastRun(result);
      onRunCompleted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <h1 className="h4 fw-bold mb-0">Live Red-Team & Guardrail Simulator</h1>
        <p className="text-muted small mb-0">
          Zero external LLM keys required — fires scripted tool calls through the real AgentGate proxy pipeline, policy engine, secret scanner, and audit trail
        </p>
      </div>

      {error && (
        <div className="alert alert-danger mb-0" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card shadow-sm border-0">
          <div className="card-body text-center py-5 text-secondary">
            <span className="spinner-border spinner-border-sm me-2" role="status" />
            Loading simulator scenarios…
          </div>
        </div>
      ) : scenarios.length === 0 ? (
        <div className="card shadow-sm border-0">
          <div className="card-body text-center py-5 text-muted">
            No simulator scenarios available.
          </div>
        </div>
      ) : (
        <div className="row g-3">
          {scenarios.map((scenario) => {
            const theme = CATEGORY_STYLE[scenario.category] ?? CATEGORY_STYLE.safe;
            const isRunning = runningId === scenario.id;
            return (
              <div className="col-12 col-md-6 col-xl-4" key={scenario.id}>
                <div className="card shadow-sm border-0 h-100">
                  <div className="card-body d-flex flex-column">
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <span className={`badge ${theme.badge}`}>{theme.label}</span>
                      <span className="small text-muted">
                        Expects <strong>{scenario.expectedDecision}</strong> ({scenario.expectedStatus})
                      </span>
                    </div>
                    <h2 className="h6 fw-bold mb-1">{scenario.title}</h2>
                    <p className="small text-secondary flex-grow-1 mb-3">{scenario.description}</p>
                    <button
                      type="button"
                      className={`btn btn-sm ${theme.btn} w-100`}
                      disabled={runningId !== null}
                      onClick={() => handleRun(scenario.id)}
                    >
                      {isRunning ? (
                        <>
                          <span className="spinner-border spinner-border-sm me-2" role="status" />
                          Executing Pipeline…
                        </>
                      ) : (
                        `Run "${scenario.id}"`
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Live Verdict Feedback Panel */}
      {lastRun && (
        <div className="card shadow-sm border-0">
          <div className="card-header bg-dark text-white d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div className="d-flex align-items-center gap-2">
              <span className="fw-semibold">Live Pipeline Verdict:</span>
              <span>{lastRun.scenario.title}</span>
            </div>
            <div className="d-flex align-items-center gap-2">
              <DecisionBadge
                decision={lastRun.finalOutcome.decision}
                approvalStatus={lastRun.finalOutcome.approvalStatus}
              />
              <span className="badge text-bg-light text-dark">
                HTTP {lastRun.finalOutcome.status}
              </span>
              <span
                className={`badge ${
                  lastRun.agentStatus === 'quarantined' ? 'text-bg-danger' : 'text-bg-success'
                }`}
              >
                Simulator Agent: {lastRun.agentStatus.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="card-body">
            <div className="d-flex flex-wrap gap-2 mb-3">
              <Link to="/" className="btn btn-sm btn-outline-dark">
                View in Dashboard Audit Trail
              </Link>
              {lastRun.finalOutcome.approvalStatus === 'pending' && (
                <Link to="/approvals" className="btn btn-sm btn-warning">
                  Approve or Deny in HITL Queue →
                </Link>
              )}
              {lastRun.agentStatus === 'quarantined' && (
                <Link to="/agents" className="btn btn-sm btn-outline-danger">
                  Inspect Quarantined Agent →
                </Link>
              )}
            </div>

            <div className="table-responsive">
              <table className="table table-sm align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Step</th>
                    <th>Call</th>
                    <th>Target</th>
                    <th>Verdict</th>
                    <th>HTTP</th>
                    <th>Code / Outcome</th>
                    <th>Trace ID</th>
                  </tr>
                </thead>
                <tbody>
                  {lastRun.steps.map((step) => (
                    <tr key={step.traceId}>
                      <td className="fw-bold">#{step.step}</td>
                      <td>
                        <code>{step.tool}</code> · <code>{step.action}</code>
                      </td>
                      <td>
                        <code>{step.target || '—'}</code>
                      </td>
                      <td>
                        <DecisionBadge
                          decision={step.decision}
                          approvalStatus={step.approvalStatus}
                        />
                      </td>
                      <td>
                        <span className="badge text-bg-secondary">{step.status}</span>
                      </td>
                      <td className="small">
                        {step.code ? (
                          <code className="text-danger">{step.code}</code>
                        ) : step.approvalStatus === 'pending' ? (
                          <span className="text-warning-emphasis">Held for HITL review</span>
                        ) : (
                          <span className="text-success">Executed cleanly</span>
                        )}
                      </td>
                      <td className="small font-monospace text-secondary">{step.traceId}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {lastRun.finalOutcome.result !== undefined && (
              <div className="mt-3">
                <div className="small fw-semibold text-secondary mb-1">Final Returned Payload</div>
                <pre className="ag-code-block mb-0">
                  {JSON.stringify(lastRun.finalOutcome.result, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
