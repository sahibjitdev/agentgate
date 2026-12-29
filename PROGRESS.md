# PROGRESS.md — AgentGate Work Log

**Purpose:** Resume point for any session (human or AI). Read this file first, then `PHASES.md`, then `CLAUDE.md`.
Update the **Current State** block and append a **Session Log** entry at the end of every work session.

Status legend: `[ ]` not started · `[~]` in progress / partial · `[x]` done · `[!]` blocked

---

## Current State

| Field | Value |
|---|---|
| Current phase | Phase 2 — **complete**. Phase 3 not started. |
| Next action | Phase 3 task 3.1 — `services/toolExecutor.js` (allow-listed sandbox tools + zod schemas) |
| Last verified | `server: npm test` → 8 files, 60/60 passed · pure services verified zero DB/HTTP imports |
| Blockers | None |
| Last updated | 2026-12-29 |

### Decisions (see PHASES.md §0.1)

| ID | Decision | Status |
|---|---|---|
| G8 | Simulator uses internal identity resolver for seeded `simulator-agent` (no raw key stored) | Accepted |
| G9 | Tests use `MONGO_URI_TEST` on local MongoDB, per-file DB `agentgate_test_<suite>_<pid>`, dropped after | Accepted / implemented |
| G10 | DEMO_MODE opens GET routes + simulator only; mutations require `x-admin-key` | Accepted |
| G14 | No root `concurrently` script | Accepted |

### Installed versions (resolved by npm on 2026-12-29)

- server: express ^5.3.0, mongoose ^9.13.7, zod ^4.6.7, helmet ^9.0.0, cors ^2.8.6, dotenv ^18.0.10; dev: vitest ^5.1.2, supertest ^7.3.2, nodemon ^3.1.15
- client: vite 8.4.6 + @vitejs/plugin-react, react, react-dom, react-router-dom, bootstrap, axios, @uiw/react-heat-map

### Notes for the next session

- Mongoose 9: pipeline (array) updates require `{ updatePipeline: true }`; pre-hooks are `async` functions (no `next`).
- `ActionLog` append-only is enforced in the model (save/update/replace/delete hooks). `bulkWrite` bypasses middleware — never use it on `ActionLog`.
- Seed only inserts missing docs (`$setOnInsert`); it never overwrites runtime state. Agent raw keys print **only** on first insert. Lost keys → use rotate-key endpoint (Phase 4).
- Local `server/.env` was created from `.env.example` (gitignored).
- Git repo initialised on branch `main`; **no commits yet**.

---

## Phase Checklist

### Phase 1 — Foundation & Seeding
- [x] 1.1 git init + `.gitignore`
- [x] 1.2 `server/package.json`, `server/.env.example` (+ `MONGO_URI_TEST`)
- [x] 1.3 `config/env.js`
- [x] 1.4 `config/db.js`
- [x] 1.5 `app.js`, `index.js`, `/api/health`
- [x] 1.6 7 Mongoose models
- [x] 1.7 `utils/hash.js`, `utils/diff.js` (+ `utils/object.js`, `utils/logger.js`)
- [x] 1.8 `seed/seed.js` (idempotent, verified twice)
- [x] 1.9 Client scaffold + build passes

### Phase 2 — Pure Security Services (TDD)
- [x] 2.1 `secretScanner` + tests
- [x] 2.2 `policyEngine` + tests
- [x] 2.3 `anomalyMonitor` + tests
- [x] 2.4 `mcpAdapter` + tests
- [x] 2.5 utils tests (`tests/utils.test.js`, done early in Phase 1)

### Phase 3 — Snapshot Rollback, Executor & Proxy Pipeline
- [ ] 3.1 `toolExecutor`
- [ ] 3.2 `snapshotService`
- [ ] 3.3 `executionService` + `proxyPipeline`
- [~] 3.4 Middleware — `errorHandler.js` done (Phase 1, needed by `app.js`); agentAuth, adminAuth, rateGuard pending
- [ ] 3.5 Proxy controller + routes
- [ ] 3.6 `proxyFlow.test.js` green

### Phase 4 — Control Plane & Simulator APIs
- [ ] 4.1 Agents + kill switch
- [ ] 4.2 Approvals
- [ ] 4.3 Rollbacks
- [ ] 4.4 Policies
- [ ] 4.5 Logs + stats
- [ ] 4.6 Simulator scenarios
- [ ] 4.7 Control plane + simulator tests

### Phase 5 — Frontend Command Center
- [~] 5.1 `api/client.js` — created in Phase 1 (axios instance, admin header, error normalisation); extend as needed
- [ ] 5.2 Components
- [ ] 5.3 Pages + routing, build passes

### Phase 6 — Polish & Deployment
- [ ] 6.1 Empty/loading/error states
- [ ] 6.2 Deployment hardening review
- [ ] 6.3 README.md

---

## Session Log

<!-- Append newest entries at the bottom. Template:
### YYYY-MM-DD — Phase N, tasks X.Y–X.Z
- **Done:** ...
- **Files changed:** ...
- **Verification:** exact command + result summary
- **Decisions/assumptions:** ...
- **Next:** ...
-->

### 2026-12-29 — Phase 0, planning
- **Done:** Analysed `CLAUDE.md`; produced `PHASES.md` (task breakdown + 14 gap resolutions) and this progress log.
- **Files changed:** `PHASES.md` (new), `PROGRESS.md` (new). No source code yet.
- **Verification:** Toolchain check — Node v24.16.0, npm 12.1.0, git 2.55.0, MongoDB Windows service Running. Directory contained only `CLAUDE.md`; not a git repo.
- **Decisions/assumptions:** Proposed resolutions G1–G14 recorded in `PHASES.md` §0.1.
- **Next:** Confirm open decisions → Phase 1 task 1.1.

### 2026-12-29 — Phase 1, tasks 1.1–1.9 (complete)
- **Done:** Accepted G8/G9/G10/G14 defaults; revised G6 (pre-generated log `_id`, single insert). Added session-start pointer to `CLAUDE.md`. Built server foundation, 7 models, utils, idempotent seed, client scaffold. Phase 1 tests added.
- **Files changed:**
  - root: `.gitignore`, `CLAUDE.md` (pointer line), `PHASES.md` (G6 + decision status)
  - server: `package.json`, `.env.example`, `vitest.config.js`, `src/config/{env,db}.js`, `src/app.js`, `src/index.js`, `src/middleware/errorHandler.js`, `src/models/{Agent,SystemConfig,PolicyRule,ActionLog,StateSnapshot,SandboxRecord,SandboxFile}.js`, `src/utils/{hash,diff,object,logger}.js`, `src/seed/seed.js`, `tests/{setup,utils.test,models.test,seed.test,health.test}.js`, `tests/helpers/db.js`
  - client: `package.json`, `.env.example`, `vite.config.js`, `index.html`, `src/{main.jsx,App.jsx,index.css}`, `src/api/client.js`
- **Verification:** `npm test` 27/27 passed; `npm run seed` run 1 inserted 3 agents/1 config/6 rules/5 records/3 files, run 2 inserted 0 (exit 0); live `GET /api/health` → 200 `{"status":"ok"}`; `npm run build` (vite 8.4.6) succeeded; `npm audit` 0 vulnerabilities both packages.
- **Decisions/assumptions:** Seeded 3 agents (2 samples + `simulator-agent` per G8). `/api/health` returns 503 `degraded` when DB disconnected. Health/404 responses: health keeps `{ status }` shape per CLAUDE.md done-criterion; errors use `{ error: { code, message } }`. `reviewNote` added to ActionLog mutable fields to store HITL `note`.
- **Next:** Phase 2 task 2.1.

### 2026-12-29 — Phase 2, tasks 2.1–2.4 (complete)
- **Done:** Implemented all 4 pure, zero-I/O security services (`secretScanner`, `policyEngine`, `anomalyMonitor`, `mcpAdapter`) and their Vitest unit test suites.
- **Files changed:**
  - server services: `src/services/{secretScanner,policyEngine,anomalyMonitor,mcpAdapter}.js`
  - server tests: `tests/{secretScanner.test,policyEngine.test,anomalyMonitor.test,mcpAdapter.test}.js`
  - root: `PROGRESS.md`
- **Verification:** `cd server && npm test` → 8 test files passed, 60/60 tests passed; import grep confirmed zero `mongoose`/`axios`/`fetch`/network/filesystem imports in `src/services/*.js`.
- **Decisions/assumptions:**
  - `secretScanner`: separates `.env` path detection (`hasEnvPath`) from secret/PII payload findings (`hasSecrets`); fails closed by redacting and flagging branches that hit circular references, max depth (64), max nodes (10,000), or max string length (256 KiB).
  - `policyEngine`: validates/compiles regex patterns (<= 512 chars) on all active rules up front so a malformed active rule fails closed (`BLOCK`) even if its tool filter wouldn't have matched; enforces `BLOCK > FLAG > ALLOW` across all matched rules sorted by `priority` ascending.
  - `anomalyMonitor`: evaluates loop threshold first (`423`, `shouldQuarantine: true`), then sliding-window rate cap (`429`), then projected budget cap (`429`, with `1e-9` float tolerance).
  - `mcpAdapter`: supports 3-segment dot names (`db.records.read`), slash/colon names (`db.records/read`), and tool name + `arguments.action`; returns standard JSON-RPC 2.0 `-32600`, `-32601`, `-32602` error envelopes without throwing.
- **Next:** Phase 3 task 3.1 (`services/toolExecutor.js`).
