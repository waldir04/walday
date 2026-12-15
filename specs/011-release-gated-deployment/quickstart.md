# Quickstart Validation Guide: Release-Gated Deployment and Hosting

Validation scenarios proving the feature end-to-end. Contracts and details are in [`contracts/`](./contracts/) and [`data-model.md`](./data-model.md); operational steps live in [`docs/release-management.md`](../../docs/release-management.md).

## Prerequisites

- Node.js 24 (`.nvmrc`) and npm 11.
- Dependencies installed: `npm ci`, `npm ci --prefix frontend`, `npm ci --prefix backend`.
- For live production scenarios only: owner-configured Cloudflare Worker/static-asset project, Render Blueprint service, exact HTTPS production frontend origin and backend API base URL, GitHub protected environments (`production-frontend`, `production-backend`) with required reviewers and `main`-only deployment restriction, protected environment secrets/variables listed in `contracts/deployment-workflow.md`, provider auto-deploy disabled, and existing tag rulesets/branch protection. These are owner-only external settings, not created by the repository.

## 1. Offline automated validation (no network, no writes)

Run all repository quality gates:

```bash
npm run test:deploy
npm run test:release
npm run lint
npm run format:check
npm run typecheck
npm run test
npm run test:coverage
npm run build
```

Expected:
- `test:deploy` passes offline cases for release verification (valid component releases + every invalid trigger/tag/release/ancestry/version/shallow/API case), smoke-check rule validation, and repository workflow/config contract assertions (`deploy.yml` triggers/permissions/component isolation/concurrency/protected environments, `render.yaml` health path and auto-deploy off, `wrangler.jsonc` SPA assets, `_headers` cache rules, env examples).
- Existing suites/tests/thresholds/CI job `build` remain green.

## 2. Backend health and production CORS validation locally

- Start the backend with default dev config (`npm --prefix backend run dev`) and request `GET /api/health`.
  - Expected: HTTP `200`, `Content-Type: application/json`, body `{"status":"ok"}`, `Cache-Control: no-store`; no Open-Meteo call is made.
- Validate production config fail-fast (e.g., start with `NODE_ENV=production` and inspect startup/test behavior):
  - Missing/empty `CORS_ALLOWED_ORIGINS`, `CORS_ALLOWED_ORIGINS=*`, multiple comma-separated origins, `http://` origin, localhost origin, preview-labelled host, or `TRUST_PROXY=false`: startup/config validation fails before serving, error mentions variable/issue without echoing values.
  - Single exact HTTPS frontend origin with `TRUST_PROXY=true`: starts successfully.
  - Allowed origin request returns exact `Access-Control-Allow-Origin` and `Vary: Origin`; unknown/localhost origin returns no allow-origin header and `Vary: Origin` remains.

## 3. Frontend production build fail-closed validation

- From `frontend/`, run the production build with `VITE_API_BASE_URL` unset, malformed, or `http://...`:
  - Expected: build exits non-zero before producing/publishing a deployable `dist`; prior deployment untouched.
- Run with a valid absolute HTTPS `VITE_API_BASE_URL`:
  - Expected: build succeeds; output references the configured public API base URL; no provider credentials/secrets present.
- Verify `frontend/dist/_headers` or source `frontend/public/_headers` encodes immutable year-long `/assets/*` caching and no-cache HTML/SPA fallback policy, and `frontend/wrangler.jsonc` declares static assets from `./dist` with SPA not-found handling.

## 4. Release verification failure matrix (tooling)

Use the offline test suite as the repeatable harness; for manual inspection run `verify-release.js` with invalid combinations in a disposable checkout/test fixture (do not run in real repository expecting writes):
- Non-component/malformed tag, draft/prerelease/missing release, tag/release mismatch, shallow/missing tags, non-`main` ancestry, package/lockfile version mismatch, non-`main` dispatch, dispatch component/tag mismatch, API/read failure:
  - Expected: non-zero exit, structured failures, no workflow deploy job, zero provider calls, no tag/release mutation.

## 5. Live production frontend deployment (human-authorized release)

Prerequisites: published, non-draft, non-prerelease `frontend-vX.Y.Z` release whose immutable tag commit is on `main` and whose frontend package/lockfile version matches `X.Y.Z`; protected environment configured.

1. Release-published event starts `Deploy`; `verify-frontend` verifies fail-closed and passes outputs.
2. `deploy-frontend` waits in `production-frontend` for human approval; no approval/denial ⇒ no mutation and previous deployment stays live.
3. After approval, exact commit is built and published to Cloudflare; backend is untouched.
4. Verify using the deployed production origin:
   - Direct navigation to root and a client route (e.g. `/tasks`) returns `200` `index.html`; React Router renders.
   - `index.html`/fallback response has `Cache-Control: no-cache, must-revalidate`; a content-hashed `/assets/*` response has `public, max-age=31536000, immutable`.
   - Built JS contains the configured `VITE_API_BASE_URL`; browser bundle/network contains no deployment tokens.

## 6. Live production backend deployment (human-authorized release)

Prerequisites: published `backend-vX.Y.Z` release on `main` with matching backend package/lockfile version; Render service created from `render.yaml` with auto-deploy off, health path `/api/health`, `NODE_ENV=production`, `TRUST_PROXY=true`, and owner-supplied single exact HTTPS `CORS_ALLOWED_ORIGINS`; protected environment configured.

1. Release-published event starts `Deploy`; `verify-backend` verifies fail-closed; `deploy-backend` waits in `production-backend` for approval.
2. After approval, exact commit is built and deployed via Render API with `commitId`; Render health check gates promotion; frontend is untouched.
3. Verify:
   - `GET <backend-origin>/api/health` returns `200`, JSON `{"status":"ok"}`, `Cache-Control: no-store`, with Open-Meteo unavailable still returning ok.
   - Allowed frontend origin gets exact `Access-Control-Allow-Origin` + `Vary: Origin`; localhost/unknown origin gets no allow-origin + `Vary: Origin`.
   - Workflow logs/artifacts contain no secret values.
4. Failure scenario (test service/fixture or provider simulation): health check failure/unhealthy build prevents promotion and previous backend remains live.

## 7. Idempotent redeploy and rollback

- Re-run the deployment for the same published component tag (or dispatch `component` + exact `tag` on `main`): same verification/approval/exact-commit build and deploy, same outcome, no tags/releases created or changed.
- Rollback: `workflow_dispatch` on `main` with component and an older published tag whose commit is still an ancestor of `main`:
  - Expected: verification passes, approval required, older tag commit rebuilt/redeployed, newer/older tags and releases unchanged; backend and frontend roll back independently.
  - Dispatch with missing/non-published tag, non-`main` ancestry, or mismatched component/tag: fails closed; currently serving deployment remains live.
- Non-`main` dispatch or push/PR/tag/schedule: no deployment job runs.

## 8. Documentation-only operator walkthrough

Using only `docs/release-management.md`, `docs/ci.md`, `README.md`, `AGENTS.md`, and `docs/adr/0015-deployment-and-hosting.md`, a maintainer can identify: hosting decisions, owner-only settings, exact production origin placeholders, credentials/secrets and isolation, triggers, verification checks, health/SPA/cache/CORS contracts, post-deploy verification, failure behavior, idempotent redeploy, rollback steps, retention, and the repository-vs-owner-only boundary.
