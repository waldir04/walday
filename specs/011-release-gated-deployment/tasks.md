---

description: "Task list for Release-Gated Deployment and Hosting"
---

# Tasks: Release-Gated Deployment and Hosting

**Input**: Design documents from `/specs/011-release-gated-deployment/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: Required by FR-040 and the implementation plan. Offline, write-free `node:test` suites live under `scripts/deploy/tests/`; application behavior tests use the existing Vitest suites.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

Web application (`frontend/` + `backend/`) with repository-root deployment tooling (`scripts/deploy/`), workflow/config files, and documentation.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add the root deployment test entry point, CI wiring, and shared deployment constants.

- [x] T001 Add `"test:deploy": "node --test scripts/deploy/tests/*.test.js"` to `scripts` in `package.json`
- [x] T002 [P] Add an offline `npm run test:deploy` step to the existing `build` job in `.github/workflows/ci.yml` while preserving the `build` job name and all existing steps
- [x] T003 [P] Create `scripts/deploy/constants.js` with shared non-secret constants: components (`frontend`, `backend`), protected environment names (`production-frontend`, `production-backend`), concurrency group names, package paths, health path `/api/health`, cache-header values, API base paths, and bounded HTTP/poll timeouts

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared deployment tooling helpers, test fixtures, and smoke-check rules used by both component deployment paths.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [x] T004 [P] Create `scripts/deploy/lib.js` with dependency-free helpers for CLI argument parsing, bounded-timeout `fetch` requests, redacting/never logging secret values, and structured error reporting
- [x] T005 [P] Create `scripts/deploy/tests/fixtures.js` with reusable offline factories for release verification facts, component tags/releases, package/lockfile versions, and synthetic HTTP responses (no network or repository writes)
- [x] T006 Create `scripts/deploy/smoke-check.js` with pure rule evaluators for frontend (root/deep-link HTML 200, HTML `no-cache`/`must-revalidate`, `/assets/*` immutable ≥1 year, configured `VITE_API_BASE_URL` present in JS) and backend (`GET /api/health` contract, allowed-origin CORS exact header + `Vary: Origin`, disallowed-origin no allow-origin + `Vary: Origin`), plus a thin HTTP CLI using `scripts/deploy/lib.js` bounded timeouts; never prints credentials
- [x] T007 [P] Create `scripts/deploy/tests/smoke-check.test.js` with offline `node:test` cases for passing and failing smoke rules for both components (status, headers, body, CORS, deep-link, asset hash/cache, public API base URL)

**Checkpoint**: Shared tooling and smoke rules are ready; user story implementation can begin.

---

## Phase 3: User Story 1 - Deploy a published frontend release to Cloudflare (Priority: P1) 🎯 MVP

**Goal**: Build the SPA from an exact verified `frontend-vX.Y.Z` tag commit and publish it to Cloudflare Workers with SPA fallback, immutable asset caching, no-cache HTML, production `VITE_API_BASE_URL` validation, and no secrets in the build.

**Independent Test**: Simulate a published `frontend-vX.Y.Z` release, run verification and approval, and confirm only the frontend deploys, deep links serve `index.html` with `200`, cache headers match policy, the build uses the configured public API URL, and no Cloudflare credentials reach the build or bundle.

### Tests for User Story 1

- [x] T008 [P] [US1] Extend `frontend/tests/env.test.ts` with production-strict `VITE_API_BASE_URL` tests (missing, malformed, non-HTTPS fail; valid absolute HTTPS passes; development/test remain optional) and build-gate validation tests; ensure they fail before implementation

### Implementation for User Story 1

- [x] T009 [US1] Update `frontend/src/shared/config/env.ts` to add a production-strict validation path requiring a valid absolute `https:` `VITE_API_BASE_URL` (missing/invalid/non-HTTPS fails fast; development/test keep `z.url().optional()`) and export the shared production validation rule
- [x] T010 [US1] Update `frontend/vite.config.ts` with a production build-time gate (`command === 'build' && mode === 'production'`) that loads Vite env and throws before writing/publishing `dist` when `VITE_API_BASE_URL` is missing, malformed, or non-HTTPS
- [x] T011 [P] [US1] Create `frontend/wrangler.jsonc` configuring a Cloudflare Worker with static assets (`assets.directory: "./dist"`, `assets.binding: "ASSETS"`, `assets.not_found_handling: "single-page-application"`, minimal `frontend/worker.js` asset-forwarding entry to replace any pre-existing Worker script), no secrets, no preview configuration, and documented owner-managed identifiers/placeholders
- [x] T012 [P] [US1] Create `frontend/public/_headers` with `/*` → `Cache-Control: no-cache, must-revalidate` followed by `/assets/*` → `! Cache-Control` and `Cache-Control: public, max-age=31536000, immutable`, so Cloudflare joins no conflicting directives and hashed assets receive the immutable policy
- [x] T013 [P] [US1] Update `frontend/.env.example` to document `VITE_API_BASE_URL` (production requires valid absolute HTTPS; optional in development/test) and that only public non-sensitive `VITE_*` values are allowed
- [x] T014 [US1] Create `.github/workflows/deploy.yml` with `Deploy` workflow name, `release` (type `published`) and `main`-only `workflow_dispatch` (`component`, `tag` inputs) triggers, top-level `contents: read` permissions, and frontend jobs (`verify-frontend`, `deploy-frontend`) that check out the exact verified commit, build with only public `VITE_API_BASE_URL`, deploy `frontend/dist` with pinned Wrangler action/CLI, run `scripts/deploy/smoke-check.js --component frontend`, use `environment: production-frontend`, and use non-cancelling concurrency group `deploy-frontend-production`; never touch backend/Render
- [x] T015 [P] [US1] Create `scripts/deploy/tests/deployment-contract.test.js` asserting frontend repository contracts in `frontend/wrangler.jsonc`, `frontend/public/_headers`, `frontend/.env.example`, and `.github/workflows/deploy.yml` (`deploy-frontend` only builds/deploys frontend and has no Render credential references)

**Checkpoint**: User Story 1 can be validated independently against Cloudflare/smoke contracts.

---

## Phase 4: User Story 2 - Deploy a published backend release to Render (Priority: P1)

**Goal**: Expose the additive `GET /api/health` endpoint, enforce production-strict backend config/CORS, declare the Render Blueprint, and deploy the exact verified `backend-vX.Y.Z` commit to Render with commit-targeted deployment and health-gated promotion.

**Independent Test**: Simulate a published `backend-vX.Y.Z` release, run verification and approval, deploy to Render, and confirm the compiled API starts, `/api/health` returns `200` JSON `{"status":"ok"}` with `Cache-Control: no-store` without calling Open-Meteo, production CORS accepts only the exact configured frontend origin, and the frontend is untouched.

### Tests for User Story 2

- [x] T016 [P] [US2] Extend `backend/tests/config.test.ts` with `NODE_ENV=production` strict validation tests (missing/empty/multiple/wildcard/non-HTTPS/localhost/preview-labelled origins and `TRUST_PROXY=false` fail without echoing values; single exact HTTPS origin + `TRUST_PROXY=true` passes, including exact Cloudflare default origins), create `backend/tests/health-route.test.ts` for the `/api/health` contract/no-external-call behavior, and extend `backend/tests/security.test.ts` for production CORS allow/deny headers; ensure they fail before implementation

### Implementation for User Story 2

- [x] T017 [US2] Extend `backend/src/config/env.ts` with validated `NODE_ENV` (`development` | `test` | `production`, default `development`) and production-strict validation (exactly one exact HTTPS origin in `CORS_ALLOWED_ORIGINS`, reject empty/multiple/wildcard/non-HTTPS/path/query/hash/userinfo/localhost/preview-labelled hosts, accept exact Cloudflare default origins, require `TRUST_PROXY=true`; development/test retain the documented localhost fallback and comma-separated allowlist)
- [x] T018 [P] [US2] Create `backend/src/controllers/healthController.ts` returning `200`, `Content-Type: application/json`, body `{"status":"ok"}`, and `Cache-Control: no-store` with no service/provider/persistence calls
- [x] T019 [P] [US2] Create `backend/src/routes/healthRoutes.ts` mounting `GET /api/health` with strict Zod schemas for empty `body`, `params`, and `query` and stable error handling; no rate limiter or weather dependency
- [x] T020 [US2] Mount the health router at `/api` in `backend/src/app.ts` without changing existing routes, middleware ordering, error envelope, or weather behavior
- [x] T021 [P] [US2] Create repository-root `render.yaml` declaring one backend `web` service: `rootDir: backend`, `runtime: node`, Node.js 24 from the repo pin, existing `npm ci` + `npm run build` and `npm start` commands, `healthCheckPath: /api/health`, provider auto-deploy disabled, non-secret `NODE_ENV=production` and `TRUST_PROXY=true`, owner-supplied `CORS_ALLOWED_ORIGINS` (`sync: false`), and no committed secrets
- [x] T022 [P] [US2] Update `backend/.env.example` to document `NODE_ENV` and production rules for `CORS_ALLOWED_ORIGINS`/`TRUST_PROXY` alongside every existing documented variable, with no real secrets
- [x] T023 [US2] Create `scripts/deploy/render-deploy.js` with pure URL/body builders and a thin CLI using Render's commit-targeted deployment API (`POST /services/{serviceId}/deploys` with `commitId` set to the verified commit SHA), capture of the current active deploy, bounded status polling, rollback to the captured previous deploy on post-deploy smoke failure, no deploy-hook usage, and no secret logging
- [x] T024 [US2] Extend `.github/workflows/deploy.yml` with `verify-backend` and `deploy-backend` jobs: exact verified commit checkout, backend-only install/build, commit-targeted deploy via `scripts/deploy/render-deploy.js`, backend smoke via `scripts/deploy/smoke-check.js --component backend`, `environment: production-backend`, non-cancelling concurrency group `deploy-backend-production`; never touch frontend/Cloudflare
- [x] T025 [P] [US2] Extend `scripts/deploy/tests/deployment-contract.test.js` with backend contract assertions for `render.yaml` (health path, auto-deploy off, Node 24, no secrets), `backend/.env.example`, `scripts/deploy/render-deploy.js` pure builders (commitId targeting, rollback), and `.github/workflows/deploy.yml` backend-only isolation

**Checkpoint**: User Story 2 works independently on Render and does not affect the frontend.

---

## Phase 5: User Story 3 - Prevent unreleased or unverifiable code from deploying (Priority: P1)

**Goal**: Implement fail-closed release verification with stable failure codes, offline tests, and workflow gating so only valid published component releases can proceed to build/approval/provider calls.

**Independent Test**: Exercise verification against every invalid trigger/tag/release/ancestry/version/shallow/API case and confirm each produces a non-zero result, zero provider calls, and no tag/release/deployment mutation.

### Tests for User Story 3

- [x] T026 [P] [US3] Create `scripts/deploy/tests/verify-release.test.js` with offline `node:test` coverage of the full matrix in `contracts/release-verification.md`: valid frontend and backend releases; non-component tag; malformed semver/prerelease tag; missing/draft/prerelease release; tag/release mismatch; non-`main` ancestry; older ancestor release valid for rollback; shallow checkout; missing/ambiguous tag; package.json version mismatch; lockfile version mismatch; non-`main` dispatch; dispatch component/tag mismatch; valid dispatch; API/read failures; unknown/malformed inputs (inject facts; no network/writes)

### Implementation for User Story 3

- [x] T027 [US3] Create `scripts/deploy/verify-release.js` pure verification core reusing `scripts/release/tags.js` and `scripts/release/constants.js`, enforcing all mandatory rules from `contracts/release-verification.md` and returning discriminated `{ valid, component, tag, version, commit, failures[] }` with stable failure codes; missing/unreadable data never defaults to pass
- [x] T028 [US3] Implement the `scripts/deploy/verify-release.js` CLI that collects facts via Git plumbing (`git rev-parse --is-shallow-repository`, `origin/main` availability, unique tag resolution/peeled commit, `git merge-base --is-ancestor`, versions from `git show <tagCommit>:<path>` for package.json and package-lock.json root/`packages[""]`), reads the GitHub release record with read-only `GITHUB_TOKEN`, and exits `0` success / `1` verification failure / `2` read error with no writes or secret logging
- [x] T029 [US3] Wire verification into `.github/workflows/deploy.yml`: gate verify jobs on release-published component tag prefix or `main` dispatch component, skip all jobs for non-`main` dispatch and non-component/malformed release tags, checkout `main` with `fetch-depth: 0` and `fetch-tags: true`, pass event/ref/dispatch inputs to `scripts/deploy/verify-release.js`, and expose `commit`, `tag`, and `version` as job outputs consumed by deploy jobs
- [x] T030 [P] [US3] Extend `scripts/deploy/tests/deployment-contract.test.js` with workflow assertions for triggers (no push/PR/tag-push/schedule/other events), `contents: read` only permissions (no release/tag/PR write or id-token/packages write), component job routing, `main`-only dispatch gating, non-cancelling per-component concurrency, and no tag/release mutation APIs

**Checkpoint**: All invalid release/trigger paths fail closed before approval, build, or provider mutation.

---

## Phase 6: User Story 4 - Approve and credential production deployments safely (Priority: P1)

**Goal**: Require protected component-scoped production environment approval and isolate least-privilege provider credentials per job, with fail-closed preflight and no secret exposure.

**Independent Test**: Inspect and exercise workflow environment assignments/permissions and verify approval is required, denied/missing approval deploys nothing, missing credentials fail closed, each job sees only its own provider secrets, and no secret appears in logs/artifacts/bundles.

### Tests for User Story 4

- [x] T031 [P] [US4] Extend `scripts/deploy/tests/deployment-contract.test.js` with credential-isolation and approval assertions for `.github/workflows/deploy.yml`: deploy jobs declare `environment: production-frontend`/`production-backend`, frontend job references no Render secrets, backend job references no Cloudflare secrets or `VITE_API_BASE_URL`, provider secrets are step-scoped only, build/smoke steps never receive provider tokens, no secret outputs/logging, and no auto-approval/bypass

### Implementation for User Story 4

- [x] T032 [US4] Harden `.github/workflows/deploy.yml` environment and secret wiring: assign `production-frontend`/`production-backend` environments, keep provider credentials out of build and smoke steps (public `VITE_API_BASE_URL` only for frontend build), use masked/step-scoped env, and exclude secrets from artifacts/logs/outputs
- [x] T033 [US4] Implement fail-closed credential preflight steps in `.github/workflows/deploy.yml` for both deploy jobs: fail before provider mutation when `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` or `RENDER_API_KEY`/`RENDER_SERVICE_ID` is missing/empty, printing no values and using no fallback credentials

**Checkpoint**: Approval and credential isolation are enforced before any provider mutation.

---

## Phase 7: User Story 5 - Re-run, roll back, and operate through documentation (Priority: P2)

**Goal**: Make redeploy and rollback safe and documented, with provider restoration on post-deploy smoke failure and complete operator/developer documentation.

**Independent Test**: Re-run the same published tag (same commit, same gates, no tag/release mutation); dispatch an older published tag on `main` with approval and confirm it redeploys without mutating tags/releases; follow only the docs to verify health, SPA fallback, caching, CORS, secrets, failure handling, and rollback.

### Tests for User Story 5

- [x] T034 [P] [US5] Extend `scripts/deploy/tests/deployment-contract.test.js` with idempotent redeploy and rollback assertions: `workflow_dispatch` requires `main` + matching component/tag, builds from the verified tag commit rather than branch tip, repeats verification/approval gates, never creates/moves/edits/deletes tags or releases, and serializes same-component runs with `cancel-in-progress: false`

### Implementation for User Story 5

- [x] T035 [US5] Complete provider restoration wiring in `.github/workflows/deploy.yml`: capture previous Cloudflare deployment/version and Render active deploy before mutation, attempt restoration on post-deploy smoke failure without mutating tags/releases, always fail the job non-zero, and surface documented manual rollback fallback when provider restoration is unavailable
- [x] T036 [US5] Update `docs/release-management.md` with deployment lifecycle/runbook sections: triggers, fail-closed verification checks, protected-environment human approval, credentials/secrets and isolation, health-check contract, SPA fallback/caching, production CORS/exact origin configuration, post-deploy verification, failure behavior, idempotent redeploy, rollback steps, retention, owner-only settings, and documented production origin placeholders
- [x] T037 [P] [US5] Update `docs/ci.md` with the `Deploy` workflow entry (triggers, `verify-frontend`/`deploy-frontend`/`verify-backend`/`deploy-backend` job separation, environment gates, permissions, concurrency), the `test:deploy` CI step, and clear repository-automation versus owner-only-settings separation
- [x] T038 [P] [US5] Update `README.md` and `AGENTS.md` to describe release-gated deployment, remove stale claims that no deployment configuration exists or deployment is out of scope, link deployment docs and ADR 0015, and state operational rules for contributors/maintainers
- [x] T039 [P] [US5] Create `docs/adr/0015-deployment-and-hosting.md` recording Cloudflare Workers with static assets and Render Blueprint decisions, health/SPA/caching/CORS policy, human approval and fail-closed gating, exact-commit/rollback design, the additive health-endpoint scope exception, and rejected alternatives (Cloudflare Pages, Render dashboard-only, other provider, branch-latest deploy hooks, auto-deploy on push, tag-mutating rollback, wildcard CORS, preview deployments)

**Checkpoint**: Operators can redeploy, roll back, verify, and troubleshoot using documentation alone.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Governance alignment and final offline validation.

- [x] T040 [P] Update `docs/product-overview.md` to remove deployment/hosting from the deferred decisions list and record the resolved Cloudflare/Render hosting decision with a reference to ADR 0015
- [x] T041 [P] Update `.specify/memory/constitution.md` to remove hosting/deployment from Architectural Decisions Intentionally Deferred, record the resolved Cloudflare/Render decision referencing ADR 0015, and apply the MINOR version bump (3.0.0 → 3.1.0) with updated Sync Impact Report and date
- [x] T042 Run the offline validation commands from `specs/011-release-gated-deployment/quickstart.md` (`npm run test:deploy`, `npm run test:release`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run test`, `npm run test:coverage`, `npm run build`) and fix any failures without network calls or repository writes
- [x] T043 Verify no real secrets, tokens, private keys, deploy hooks, or literal production domains were committed, and confirm docs separate repository changes from owner-only settings in `docs/release-management.md`, `docs/ci.md`, and `docs/adr/0015-deployment-and-hosting.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately.
- **Foundational (Phase 2)**: Depends on Setup completion — blocks all user stories.
- **User Stories (Phases 3–7)**: All depend on Foundational completion.
  - US1 and US2 both extend the same `.github/workflows/deploy.yml`; run sequentially or coordinate file ownership.
  - US1/US2 deploy jobs consume `scripts/deploy/verify-release.js` contract delivered in US3; implement verification before end-to-end deploy validation.
  - US4 hardens the workflow created in US1/US2/US3.
  - US5 adds restoration wiring to the workflow and completes documentation depending on final behavior.
- **Polish (Phase 8)**: Depends on all desired user stories being complete.

### User Story Dependencies

- **User Story 1 (P1)**: After Foundational — depends on `verify-release.js` contract for end-to-end validation; independently testable via frontend contracts and smoke rules.
- **User Story 2 (P1)**: After Foundational — depends on `verify-release.js` contract; independently testable via backend tests, Render Blueprint, smoke rules.
- **User Story 3 (P1)**: After Foundational — pure verification core/tests are independent; workflow wiring touches `deploy.yml` shared with US1/US2.
- **User Story 4 (P1)**: After US1/US2/US3 workflow jobs exist — independently verifiable via contract tests and environment/secret inspection.
- **User Story 5 (P2)**: After US1–US4 — independent test of redeploy/rollback behavior and documentation walkthrough.

### Within Each User Story

- Tests MUST be written and fail before implementation.
- Config/modules before workflow integration.
- Workflow jobs before secret hardening and restoration wiring.
- Story complete before moving to next priority where file ownership overlaps.

### Parallel Opportunities

- T002 and T003 can run in parallel after T001.
- T004 and T005 can run in parallel.
- T006 and T007 can be developed together (tests first).
- US1 config tasks T011–T013 are parallel; T015 can run alongside T014 once files exist.
- US2 config/route/controller tasks T018, T019, T021, T022 are parallel; T025 runs alongside T024 once files exist.
- US3 tests T026 and workflow contract assertions T030 can be prepared in parallel; US3 pure core T027 before CLI T028.
- US4 tests T031 can be prepared before T032/T033.
- US5 documentation tasks T036–T039 are parallel once final behavior is settled; T040 and T041 are parallel in Polish.

---

## Parallel Example: User Story 1

```bash
# Launch frontend config artifacts together:
Task: "Create frontend/wrangler.jsonc ..."
Task: "Create frontend/public/_headers ..."
Task: "Update frontend/.env.example ..."

# Launch frontend contract tests alongside workflow work:
Task: "Create scripts/deploy/tests/deployment-contract.test.js ..."
```

## Parallel Example: User Story 2

```bash
# Launch independent backend pieces together:
Task: "Create backend/src/controllers/healthController.ts ..."
Task: "Create backend/src/routes/healthRoutes.ts ..."
Task: "Create render.yaml ..."
Task: "Update backend/.env.example ..."
```

## Parallel Example: User Story 5

```bash
# Launch documentation updates together after behavior is final:
Task: "Update docs/ci.md ..."
Task: "Update README.md and AGENTS.md ..."
Task: "Create docs/adr/0015-deployment-and-hosting.md ..."
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: User Story 1 (frontend hosting/config/smoke contracts).
4. Complete the US3 verification core before relying on deploy jobs end to end.
5. **STOP and VALIDATE**: Run `npm run test:deploy` and frontend production build validation offline.

### Incremental Delivery

1. Setup + Foundational → shared tooling ready.
2. US1 → frontend hosting/config delivered and tested.
3. US2 → backend health/config/Render Blueprint and tests delivered.
4. US3 → fail-closed verification and workflow gating completed.
5. US4 → approval/credential isolation hardened.
6. US5 → redeploy/rollback docs and operator runbook completed.
7. Polish → governance updates and full offline quality gates.

### Parallel Team Strategy

1. Team completes Setup + Foundational together.
2. After Foundational:
   - Developer A: US1 frontend hosting/config.
   - Developer B: US2 backend health/config/Render.
   - Developer C: US3 verification tooling/tests.
3. Coordinate sequential edits to `.github/workflows/deploy.yml` and `scripts/deploy/tests/deployment-contract.test.js`; US4/US5 follow after workflow jobs exist.

---

## Notes

- [P] tasks = different files, no dependencies.
- [Story] label maps task to specific user story for traceability.
- Tests are offline and write-free; no task creates real tags, releases, deployments, provider resources, or production secrets.
- No new application runtime dependencies; deployment tooling stays dependency-free ESM + JSDoc + `node:test`.
- Avoid referencing real production domains or secrets; use documented placeholders and owner-managed config.
