# CLAUDE.md — AgentGate

> **Session start:** read [`PROGRESS.md`](./PROGRESS.md) (current state + next action) and [`PHASES.md`](./PHASES.md) (task breakdown + design decisions) before doing any work. Update `PROGRESS.md` at the end of every session.

AgentGate is an open-source **AI Agent Firewall, Audit Trail, Kill-Switch, and Selective Rollback Gateway** for REST and Model Context Protocol (MCP) tool-calling agents. Every tool call flows through AgentGate before execution so it can be authenticated, inspected against deterministic policy rules, logged, flagged for human approval (HITL), blocked, quarantined, or rolled back from a pre-mutation snapshot.

---

## 1. Scope & Non-Goals (Hard Boundaries)

**In scope (MVP):**
- Agent identity verification (`x-agent-key` hashed at rest with SHA-256).
- REST proxy (`POST /api/proxy/invoke`) and MCP JSON-RPC 2.0 adapter (`POST /api/proxy/mcp`).
- Deterministic guardrail engine returning `ALLOW`, `FLAG`, or `BLOCK` (no LLM calls inside the security decision path).
- Secret/PII leak scanning on both inbound tool arguments and outbound tool responses.
- Behavioral anomaly checks: sliding-window call rate cap, per-agent estimated dollar cap, and repeated identical call/loop detection.
- Individual agent **Quarantine** and a persisted **Global Kill Switch** stored in MongoDB (`SystemConfig`).
- Human-in-the-Loop (HITL) approval queue that replays or denies `FLAG`ged tool calls.
- Pre-mutation state snapshots and one-click **selective rollback** scoped strictly to `SandboxRecord` and `SandboxFile` MongoDB collections.
- Built-in **Simulator** with scripted safe and red-team scenarios so live demos work with zero external LLM API keys.

**Explicitly out of scope (do NOT build unless requested):**
- Executing arbitrary OS shell commands (`child_process.exec`, `spawn`, `eval`, or `Function`).
- Real filesystem deletion or OS-level rollback outside MongoDB sandbox collections.
- ML model training, vector embeddings, or paid LLM calls inside policy evaluation.
- Multi-tenant organization billing or OAuth/SSO flows.

---

## 2. Tech Stack & Package Rules

### Backend (`server/`)
- **Runtime:** Node.js LTS (ES Modules preferred: `"type": "module"`).
- **Framework:** Express (separate `app.js` from `index.js` so Supertest can import `app` without opening a port).
- **Database:** MongoDB via Mongoose.
- **Validation:** `zod` for request payloads and env validation.
- **HTTP / Utility:** `cors`, `helmet`, `dotenv`, built-in Node `crypto` (no deprecated crypto libs).
- **Testing:** `vitest` + `supertest`. (Use an in-memory MongoDB instance via `mongodb-memory-server` or a dedicated `MONGO_URI_TEST` database for integration tests.)

### Frontend (`client/`)
- **Framework:** React + Vite.
- **Routing:** `react-router-dom` (`BrowserRouter` mounted in `main.jsx`).
- **Styling:** **Bootstrap 5 only** (`bootstrap` imported in `main.jsx`) plus minimal custom variables/overrides in `src/index.css`.
  - **DO NOT install or use Tailwind CSS, `@primer/react`, or Material UI.**
- **Data Fetching:** `axios` via a single shared instance in `src/api/client.js`.
- **Visualization:** `@uiw/react-heat-map` for daily activity/risk heatmaps.
- **Icons & Typography:** Optional Font Awesome CDN + Google Fonts in `index.html`.

---

## 3. Environment Variables

### `server/.env.example`
```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/agentgate
CLIENT_ORIGIN=http://localhost:5173
ADMIN_API_KEY=change-me-local-admin-key
DEMO_MODE=true
RATE_LIMIT_WINDOW_MS=60000
DEFAULT_MAX_CALLS_PER_WINDOW=20
DEFAULT_BUDGET_LIMIT_USD=5.00
LOOP_REPEAT_THRESHOLD=4
```

### `client/.env.example`
```env
VITE_API_BASE_URL=/api
VITE_ADMIN_API_KEY=change-me-local-admin-key
```
Note: `DEMO_MODE=true` allows read/demo actions in the deployed portfolio UI without blocking recruiters behind a login wall. Keep `adminAuth.js` enforcing `x-admin-key` whenever `DEMO_MODE=false`.

---

## 4. Common Commands

Run from repository root or inside `server/` / `client/`:
```bash
# Install dependencies
cd server && npm install
cd ../client && npm install

# Seed default agents, policy rules, global config, and sandbox records/files
cd server && npm run seed

# Run dev servers (separate terminals or root concurrently script)
cd server && npm run dev       # nodemon src/index.js (port 5000)
cd client && npm run dev       # vite (port 5173, proxies /api -> localhost:5000)

# Tests & build verification
cd server && npm test          # vitest run
cd client && npm run build     # verifies Vite production bundle with zero errors
```

---

## 5. Request Lifecycle & Security Invariants

Every call entering `POST /api/proxy/invoke` or `POST /api/proxy/mcp` MUST follow this exact order (fail-closed at every step):

1. **Normalize** payload (`mcpAdapter.js` converts JSON-RPC 2.0 `tools/call` to internal format `{ tool, action, target, params, estimatedCostUsd }`).
2. **Global Kill Switch check** (`SystemConfig` doc `{ key: "global" }`). If `killSwitchActive === true`, reject with `423 Locked` and write an `ActionLog` entry (`decision: "BLOCK"`, `reason: "GLOBAL_KILL_SWITCH"`).
3. **Authenticate Agent** (`agentAuth.js`). Hash `x-agent-key` with SHA-256 and match `Agent.apiKeyHash`. Unknown/disabled key -> `401 Unauthorized`.
4. **Quarantine check.** If `agent.status === "quarantined"`, reject with `423 Locked`, log `BLOCK`.
5. **Rate, Budget & Loop Guard** (`rateGuard.js` + `anomalyMonitor.js`). Check sliding-window call count, cumulative `spentUsd + estimatedCostUsd` vs `agent.budgetLimitUsd`, and repeated identical `(tool + target + paramsHash)` fingerprints within the window. Exceeding threshold -> auto-quarantine agent (when rule configured), log `BLOCK`, return `429 Too Many Requests` or `423 Locked`.
6. **Inbound Secret Scan & Policy Evaluation** (`secretScanner.js` + `policyEngine.js`). Evaluate active `PolicyRule` documents sorted by `priority` ascending.
   - Highest-severity match wins: `BLOCK` > `FLAG` > `ALLOW`.
   - If policy evaluation throws any unexpected error, **fail closed** (`BLOCK`).
7. **Branch on Verdict:**
   - `BLOCK`: Write immutable `ActionLog`, never invoke `toolExecutor.js`, return `403 Forbidden`.
   - `FLAG`: Write `ActionLog` with `approvalStatus: "pending"`, never invoke `toolExecutor.js`, return `202 Accepted` with `logId`. Wait for human decision in `approvalController.js`.
   - `ALLOW`: For mutating actions (`write`, `update`, `delete`, `bulk_update`), capture **before-state** via `snapshotService.js` BEFORE calling `toolExecutor.js`. Execute tool, run outbound `secretScanner.js` on result (redact secrets before returning), record **after-state**, update `ActionLog` and `agent.spentUsd`, return `200 OK`.

**Core Invariants:**
- `ActionLog` entries are append-only for request data (only `approvalStatus`, `reviewedAt`, `reviewedBy`, `executionResult`, and `snapshotId` may be updated after a HITL decision).
- Never store raw plaintext API keys in MongoDB; return the generated key once at agent creation/rotation.
- Pure modules in `services/` (`policyEngine.js`, `secretScanner.js`, `anomalyMonitor.js`, `mcpAdapter.js`) and `utils/` must perform zero DB queries and zero HTTP calls so they stay fast and unit-testable.
- Selective rollback operates exclusively on `SandboxRecord` and `SandboxFile` using the stored `beforeState` document snapshot; mark `StateSnapshot.rolledBack = true` and create a compensating `ActionLog` entry (`tool: "system.rollback"`).

---

## 6. MongoDB Data Models

| Model | Key Fields |
|---|---|
| `Agent` | `name`, `slug` (unique), `apiKeyHash`, `apiKeyPrefix`, `role`, `status` (`active` \| `quarantined`), `maxCallsPerWindow`, `budgetLimitUsd`, `spentUsd`, `quarantineReason`, `lastActiveAt` |
| `SystemConfig` | `key` (`"global"`, unique), `killSwitchActive` (bool), `reason`, `updatedAt` |
| `PolicyRule` | `ruleId` (unique), `name`, `enabled` (bool), `priority` (number), `targetTools` (`string[]`), `targetActions` (`string[]`), `pattern` (regex string, optional), `matchField` (`"params"` \| `"target"` \| `"any"`), `verdict` (`ALLOW` \| `FLAG` \| `BLOCK`), `severity` (`low` \| `medium` \| `high` \| `critical`), `description` |
| `ActionLog` | `traceId`, `agentId` (ref), `protocol` (`rest` \| `mcp`), `tool`, `action`, `target`, `params` (redacted), `paramsHash`, `estimatedCostUsd`, `latencyMs`, `decision` (`ALLOW` \| `FLAG` \| `BLOCK`), `matchedRuleIds` (`string[]`), `reason`, `approvalStatus` (`none` \| `pending` \| `approved` \| `denied`), `snapshotId` (ref, optional), `redactedOutput` (bool), `statusCode`, `createdAt` |
| `StateSnapshot` | `logId` (ref), `agentId` (ref), `resourceType` (`record` \| `file`), `resourceKey` (`string`), `operation` (`create` \| `update` \| `delete` \| `bulk_update`), `beforeState` (Mixed/Array), `afterState` (Mixed/Array), `diff` (Array), `rolledBack` (bool), `rolledBackAt` (Date) |
| `SandboxRecord` | `recordKey` (unique), `collectionGroup` (e.g., `"customers"`, `"orders"`), `data` (Mixed), `updatedAt` |
| `SandboxFile` | `path` (unique, e.g., `"/sandbox/.env"`, `"/sandbox/app.config.json"`), `content` (string), `sensitive` (bool), `updatedAt` |

---

## 7. API Endpoints

### Proxy (Agent-Authenticated via `x-agent-key`)
- `POST /api/proxy/invoke` — REST tool call `{ tool, action, target, params, estimatedCostUsd? }`
- `POST /api/proxy/mcp` — JSON-RPC 2.0 `{ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments } }`

### Control Plane (Admin-Protected unless `DEMO_MODE=true`)
- `GET  /api/agents` — List agents (omit `apiKeyHash`).
- `POST /api/agents` — Create agent; returns raw `apiKey` **once**.
- `PATCH /api/agents/:id/quarantine` — Body `{ quarantined: boolean, reason?: string }`.
- `POST /api/agents/:id/rotate-key` — Rotates key; returns new `apiKey` **once**.
- `GET  /api/agents/kill-switch` / `PATCH /api/agents/kill-switch` — Read or toggle global Kill Switch.
- `GET  /api/approvals?status=pending` — List `FLAG`ged logs awaiting HITL review.
- `POST /api/approvals/:logId/decision` — Body `{ decision: "approve" | "deny", note?: string }`. On approve, snapshots pre-state (if mutating), executes tool, updates `ActionLog`.
- `GET  /api/rollbacks` — List `StateSnapshot` items (filterable by `rolledBack`).
- `GET  /api/rollbacks/:id/preview` — Returns stored `beforeState`, `afterState`, and computed field `diff`.
- `POST /api/rollbacks/:id/restore` — Restores `beforeState` to `SandboxRecord`/`SandboxFile`, marks snapshot `rolledBack: true`, appends rollback `ActionLog`.
- `GET  /api/policies` / `POST /api/policies` / `PATCH /api/policies/:id` / `DELETE /api/policies/:id` — Manage guardrail rules.
- `GET  /api/logs` — Paginated, filterable (`agentId`, `decision`, `tool`, `search`, `from`, `to`).
- `GET  /api/logs/stats` — KPI counts + daily `{ date, count }` array formatted for `@uiw/react-heat-map`.
- `POST /api/simulator/run` — Body `{ scenarioId }` runs scripted trace through the real proxy pipeline (no shortcutting past middleware/policy checks).

---

## 8. Coding & Styling Conventions

- **Consistent API responses:** Return JSON `{ data, meta? }` on success and `{ error: { code, message, details? } }` on failure.
- **Keep controllers thin:** Parse/validate input with `zod`, delegate logic to `services/`, return HTTP status + JSON.
- **Safe regex handling:** Guard against invalid user-submitted regexes in `PolicyRule` creation (`try/catch` `new RegExp`) and reject overly long patterns to prevent ReDoS.
- **Bootstrap UI consistency:** Use Bootstrap cards, tables, badges, modals/offcanvas, and grid classes (`container-fluid`, `row`, `col-*`). Keep custom CSS minimal in `client/src/index.css`.
- **Single Axios source:** Every API call in `client/src/` goes through `src/api/client.js`; never hardcode `http://localhost:5000` inside React components.
- **No dead stubs:** Never leave `TODO` placeholders in completed phases or silently catch and swallow errors.

---

## 9. Phased Build Plan (Execute One Phase at a Time)

When asked to implement a phase, stay strictly within that phase's files, run tests/builds before reporting completion, and summarize what changed.

1. **Phase 1 — Foundation & Seeding**
   - Scaffold `server/` and `client/` `package.json`, `.env.example`, `vite.config.js` (`/api` proxy), `config/env.js`, `config/db.js`, `app.js`, `index.js`, and all 7 Mongoose models.
   - Implement `utils/hash.js`, `utils/diff.js`, and idempotent `seed/seed.js` (2 sample agents, 1 global `SystemConfig`, ~6 starter `PolicyRule` entries covering `.env` read, `DELETE`/drop, secret regex, bulk write HITL flag, and safe reads, plus sample `SandboxRecord` and `SandboxFile` docs).
   - **Done when:** `npm run seed` succeeds cleanly twice in a row and `GET /api/health` returns `{ status: "ok" }`.

2. **Phase 2 — Pure Security Services (TDD)**
   - Implement `services/secretScanner.js`, `services/policyEngine.js`, `services/anomalyMonitor.js`, and `services/mcpAdapter.js` as pure functions.
   - Write Vitest unit suites covering: AWS/OpenAI/JWT-like token strings, `.env` path access, rule priority resolution (`BLOCK > FLAG > ALLOW`), malformed regex safety, loop-repeat threshold, and MCP JSON-RPC normalization.
   - **Done when:** All unit tests pass (`npm test`).

3. **Phase 3 — Snapshot Rollback, Executor & Proxy Pipeline**
   - Implement `services/toolExecutor.js`, `services/snapshotService.js`, `middleware/agentAuth.js`, `middleware/adminAuth.js`, `middleware/rateGuard.js`, `middleware/errorHandler.js`, and `proxyController.js` + `proxyRoutes.js`.
   - Write `tests/proxyFlow.test.js` with Supertest proving: safe read returns `200`, risky write returns `202` (`FLAG`), `.env`/secret call returns `403` (`BLOCK`), kill switch returns `423`, runaway loop triggers auto-quarantine, and rollback restores exact `beforeState`.
   - **Done when:** Full backend Vitest + Supertest suite passes.

4. **Phase 4 — Control Plane & Red-Team Simulator APIs**
   - Implement remaining controllers and routes: `agents`, `approvals`, `rollbacks`, `policies`, `logs` (including `/stats` heatmap series), and `simulator`.
   - Author `simulator/scenarios.js` with 5 scenarios: `safe_read`, `risky_bulk_update`, `secret_leak_attempt`, `destructive_drop`, and `runaway_loop`. Ensure simulator calls route through the real policy + logging pipeline.
   - **Done when:** All endpoints pass smoke checks and `npm test` remains green.

5. **Phase 5 — React + Vite + Bootstrap Command Center**
   - Build `src/api/client.js`, `Navbar.jsx`, `StatCards.jsx`, `RiskHeatmap.jsx` (`@uiw/react-heat-map`), `TraceTable.jsx`, `TraceDrawer.jsx`, `ApprovalCard.jsx`, `AgentBadge.jsx`.
   - Implement all 6 pages: `Dashboard`, `Approvals`, `Agents`, `Snapshots`, `Policies`, and `Simulator` (with clear 1-click red-team buttons and live verdict feedback).
   - **Done when:** `cd client && npm run build` passes with zero errors and every page loads cleanly against the seeded backend with no console errors.

6. **Phase 6 — Polish, README & Deployment Prep**
   - Add clear empty states, loading spinners, and Bootstrap toast/alert error feedback in the UI.
   - Verify `server/` and `client/` deploy cleanly (CORS locked to `CLIENT_ORIGIN`, `DEMO_MODE` documented, no secrets committed).
   - Write a concise, straightforward `README.md` with architecture overview, local setup, red-team demo steps, and API examples.

---

## 10. Agent Workflow Rules

- Read existing files before modifying them; reuse existing helpers (`hash.js`, `diff.js`, `client.js`) instead of duplicating logic.
- After implementing backend changes, run `cd server && npm test`. After frontend changes, run `cd client && npm run build`.
- Never weaken `policyEngine.js`, bypass `agentAuth.js`, or turn failing tests into skipped tests just to make checks pass.
- Report modified files, exact test output summary, and any assumptions or environment prerequisites clearly at the end of each phase.
