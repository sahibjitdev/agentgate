# PHASES.md — AgentGate Build Plan

Source of truth for requirements: [`CLAUDE.md`](./CLAUDE.md). This file breaks CLAUDE.md §9 into
executable, verifiable work items and resolves the design gaps found during analysis.
Progress is tracked in [`PROGRESS.md`](./PROGRESS.md) — update it after every work session.

---

## 0. Analysis Summary

| Area | Finding |
|---|---|
| Product | Deterministic gateway in front of agent tool calls: auth → kill switch → quarantine → rate/budget/loop → secret scan + policy → ALLOW / FLAG (HITL) / BLOCK, with pre-mutation snapshots and selective rollback. |
| Backend | Node (ESM) + Express + Mongoose + zod; Vitest + Supertest. `app.js` split from `index.js`. |
| Frontend | React + Vite + Bootstrap 5 only, single axios instance, `@uiw/react-heat-map`. |
| Hard constraints | No shell exec / `eval` / `Function`; no LLM in decision path; pure services do zero I/O; ActionLog append-only; fail closed; raw API keys never persisted; rollback limited to `SandboxRecord` / `SandboxFile`. |
| Environment (verified 2026-12-29) | Node v24.16.0, npm 12.1.0, git 2.55.0, local MongoDB Windows service **Running**. Repo is **not** yet a git repository. |

### 0.1 Gaps & Ambiguities in CLAUDE.md → Proposed Resolutions

These are decisions needed so that phases don't contradict each other. G8, G9, G10, G14 were
**accepted with the proposed defaults on 2026-12-29**.

| # | Gap | Resolution |
|---|---|---|
| G1 | Server directory layout not specified. | `server/src/{config,models,utils,services,middleware,controllers,routes,seed,simulator}`, tests in `server/tests/`. |
| G2 | Kill-switch check (step 2) happens **before** auth (step 3), but `ActionLog.agentId` is a ref. | `agentId` is optional on `ActionLog`; kill-switch log stores `agentId` only if the key resolves, plus `agentKeyPrefix` for traceability. |
| G3 | ALLOW path (proxy) and HITL approve path (approvals) both need "snapshot → execute → outbound scan → after-state → update log/spend". | Single `services/executionService.js` used by both controllers (avoids duplicated mutation logic). It does I/O, so it is **not** one of the "pure" modules. |
| G4 | Rollback test is required in Phase 3, but rollback controller is Phase 4. | `snapshotService.restoreSnapshot()` is implemented and tested in Phase 3; Phase 4 only adds HTTP routes over it. |
| G5 | `anomalyMonitor.js` must be pure, yet rate/loop checks need window data. | `rateGuard.js` loads recent `ActionLog` rows for the agent (DB) and passes them to pure `anomalyMonitor.evaluate({ recentCalls, agent, call, config })`. |
| G6 | Snapshot needs `logId`, log is "append-only". | Pre-generate the `ActionLog` `_id`, write the snapshot with that `logId`, execute, then insert the log **once** with final `statusCode`/`latencyMs` (also on execution failure). After insert only `approvalStatus`, `reviewedAt`, `reviewedBy`, `reviewNote`, `executionResult`, `snapshotId` are mutable — enforced by Mongoose save/update/delete/replace hooks in `ActionLog.js` (implemented Phase 1). `reviewNote` stores the HITL `note`. |
| G7 | Rate limit → `429` or `423`? | First breach: auto-quarantine (if configured) + `429`. Subsequent calls hit quarantine check → `423`. Loop detection breach → `423` (agent quarantined). |
| G8 | Simulator must use the "real pipeline" but raw agent keys are not stored. **[CONFIRM]** | Extract pipeline into `services/proxyPipeline.js` (called by `proxyController` and simulator). Simulator authenticates a seeded `simulator-agent` via an internal, non-HTTP-exposed identity resolver; all other steps (kill switch, quarantine, rate, scan, policy, logging) run unchanged. Alternative: seed prints a deterministic key from env `SIMULATOR_AGENT_KEY`. |
| G9 | `mongodb-memory-server` vs `MONGO_URI_TEST`. **[CONFIRM]** | Default: `MONGO_URI_TEST` against the already-running local MongoDB (no extra ~600 MB binary download, no extra dependency). Each test file uses a unique DB name and drops it in `afterAll`. |
| G10 | `DEMO_MODE=true` semantics — "read/demo actions". | DEMO_MODE opens `GET` control-plane routes and `POST /api/simulator/run`. Mutating admin routes (quarantine, kill switch, policies, approvals, restore, key rotation) still require `x-admin-key`. **[CONFIRM]** |
| G11 | `VITE_ADMIN_API_KEY` is compiled into the public JS bundle. | Documented as local/demo-only in README; production deployment must not set it (UI then runs read-only against DEMO_MODE). |
| G12 | Cost estimation source for `estimatedCostUsd`. | Client-supplied, zod-validated (`>= 0`, `<= 1000`, default per-tool table in `toolExecutor` metadata). |
| G13 | Tool catalog for `toolExecutor.js` undefined. | Allow-listed tools only: `db.records` (`read`, `write`, `update`, `delete`, `bulk_update`) on `SandboxRecord`; `fs.files` (`read`, `write`, `delete`) on `SandboxFile`. Unknown tool/action → `400`, never executed. |
| G14 | Root dev script mentioned ("root concurrently script"). | Not added (avoids extra dependency); README documents two terminals. Add only if approved. |

---

## Phase 1 — Foundation & Seeding

**Goal:** Runnable skeleton, config validation, DB connection, all models, seed data.

| ID | Task | Files |
|---|---|---|
| 1.1 | Initialise git repo + root `.gitignore` (`node_modules`, `.env`, `dist`, coverage). | `.gitignore` |
| 1.2 | Server package (`"type": "module"`), scripts: `dev`, `start`, `seed`, `test`. | `server/package.json`, `server/.env.example` |
| 1.3 | zod-validated env loader (fail fast on invalid env). | `server/src/config/env.js` |
| 1.4 | Mongoose connection with retry/log + graceful shutdown. | `server/src/config/db.js` |
| 1.5 | Express app: `helmet`, `cors(CLIENT_ORIGIN)`, JSON body limit, `GET /api/health`, 404 handler. | `server/src/app.js`, `server/src/index.js` |
| 1.6 | 7 Mongoose models with indexes + ActionLog mutable-field guard. | `server/src/models/{Agent,SystemConfig,PolicyRule,ActionLog,StateSnapshot,SandboxRecord,SandboxFile}.js` |
| 1.7 | `hash.js` (SHA-256, API key generation, stable params hash), `diff.js` (deep field diff). | `server/src/utils/hash.js`, `server/src/utils/diff.js` |
| 1.8 | Idempotent seed (upserts): 2 agents (+ simulator agent per G8), global config, ~6 rules, sandbox records/files. | `server/src/seed/seed.js` |
| 1.9 | Client scaffold: Vite + React, Bootstrap import, `/api` proxy. | `client/package.json`, `client/vite.config.js`, `client/index.html`, `client/src/main.jsx`, `client/src/App.jsx`, `client/src/index.css`, `client/.env.example` |

**Done when:** `npm run seed` succeeds twice in a row (no duplicate-key errors, same doc counts) and `GET /api/health` → `{ status: "ok" }`; `client` `npm run build` passes.

---

## Phase 2 — Pure Security Services (TDD)

**Goal:** Deterministic, I/O-free decision logic with full unit coverage.

| ID | Task | Files |
|---|---|---|
| 2.1 | `secretScanner`: detectors (AWS AKIA keys, OpenAI `sk-`, JWT, private key blocks, generic `password=`/`secret=`), `.env` path detection, recursive redaction of objects/arrays, cycle-safe, size-bounded. | `services/secretScanner.js`, `tests/secretScanner.test.js` |
| 2.2 | `policyEngine`: filter enabled rules, priority sort, tool/action/wildcard match, `matchField` resolution, safe regex compile (length cap + try/catch, invalid → fail closed), `BLOCK > FLAG > ALLOW`, default verdict, any throw → `BLOCK`. | `services/policyEngine.js`, `tests/policyEngine.test.js` |
| 2.3 | `anomalyMonitor`: sliding-window count, budget projection, loop fingerprint repeat threshold. | `services/anomalyMonitor.js`, `tests/anomalyMonitor.test.js` |
| 2.4 | `mcpAdapter`: JSON-RPC 2.0 validation, `tools/call` → internal shape, JSON-RPC error/result envelopes (`-32600`, `-32601`, `-32602`). | `services/mcpAdapter.js`, `tests/mcpAdapter.test.js` |
| 2.5 | Unit tests for `hash.js` and `diff.js`. | `tests/utils.test.js` |

**Done when:** `cd server && npm test` green; grep confirms no `mongoose`/`axios`/`fetch` imports in the four services.

---

## Phase 3 — Snapshot Rollback, Executor & Proxy Pipeline

**Goal:** End-to-end fail-closed request lifecycle (CLAUDE.md §5).

| ID | Task | Files |
|---|---|---|
| 3.1 | `toolExecutor`: allow-listed sandbox tools (G13), zod param schemas, no dynamic code. | `services/toolExecutor.js` |
| 3.2 | `snapshotService`: `captureBefore`, `recordAfter`, `restoreSnapshot` (transaction-free idempotent restore, rejects already-rolled-back, writes `system.rollback` log). | `services/snapshotService.js` |
| 3.3 | `executionService` (G3) + `proxyPipeline` (G8). | `services/executionService.js`, `services/proxyPipeline.js` |
| 3.4 | Middleware: `agentAuth`, `adminAuth` (timing-safe compare, DEMO_MODE per G10), `rateGuard` (G5/G7), `errorHandler` (uniform error envelope, no stack leak in production). | `middleware/*.js` |
| 3.5 | Proxy controller + routes (`/invoke`, `/mcp`). | `controllers/proxyController.js`, `routes/proxyRoutes.js` |
| 3.6 | Integration tests: 200 safe read, 202 FLAG, 403 BLOCK (`.env` + secret), 423 kill switch, loop → auto-quarantine, rollback exact restore, outbound redaction, MCP envelope. | `tests/proxyFlow.test.js`, `tests/setup.js` |

**Done when:** full Vitest + Supertest suite passes.

---

## Phase 4 — Control Plane & Red-Team Simulator APIs

| ID | Task | Files |
|---|---|---|
| 4.1 | Agents: list, create (key once), quarantine toggle, rotate key, kill switch GET/PATCH. | `controllers/agentController.js`, `routes/agentRoutes.js` |
| 4.2 | Approvals: list pending, approve (via `executionService`) / deny; guard against double decision (atomic `pending` → `approved/denied`). | `controllers/approvalController.js`, `routes/approvalRoutes.js` |
| 4.3 | Rollbacks: list, preview (diff), restore. | `controllers/rollbackController.js`, `routes/rollbackRoutes.js` |
| 4.4 | Policies CRUD with regex safety validation. | `controllers/policyController.js`, `routes/policyRoutes.js` |
| 4.5 | Logs: paginated filter (escaped `search` regex, bounded `limit`), `/stats` aggregation for heatmap. | `controllers/logController.js`, `routes/logRoutes.js` |
| 4.6 | Simulator: 5 scenarios through `proxyPipeline`. | `simulator/scenarios.js`, `controllers/simulatorController.js`, `routes/simulatorRoutes.js` |
| 4.7 | Tests for control plane + simulator. | `tests/controlPlane.test.js`, `tests/simulator.test.js` |

**Done when:** endpoint smoke checks pass and `npm test` green.

---

## Phase 5 — React + Vite + Bootstrap Command Center

| ID | Task | Files |
|---|---|---|
| 5.1 | Shared axios instance (base URL, admin header, error normalisation). | `src/api/client.js` |
| 5.2 | Components: `Navbar`, `StatCards`, `RiskHeatmap`, `TraceTable`, `TraceDrawer`, `ApprovalCard`, `AgentBadge`. | `src/components/*.jsx` |
| 5.3 | Pages: `Dashboard`, `Approvals`, `Agents`, `Snapshots`, `Policies`, `Simulator`; routes in `App.jsx`. | `src/pages/*.jsx`, `src/App.jsx` |

**Done when:** `npm run build` zero errors; every page loads against seeded backend with no console errors.

---

## Phase 6 — Polish, README & Deployment Prep

| ID | Task |
|---|---|
| 6.1 | Empty states, spinners, Bootstrap toasts/alerts for all async UI paths. |
| 6.2 | Deployment hardening review: CORS locked to `CLIENT_ORIGIN`, DEMO_MODE behaviour, `.env` not committed, `npm audit` review. |
| 6.3 | `README.md`: architecture diagram, local setup, red-team demo walkthrough, curl examples (REST + MCP). |

**Done when:** fresh clone → setup per README → tests + build pass → demo scenarios produce expected verdicts.
