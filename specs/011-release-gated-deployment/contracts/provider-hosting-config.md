# Contract: Provider Hosting Configuration

## Frontend — Cloudflare Workers with static assets

### `frontend/wrangler.jsonc` (versioned, non-secret)

- Declares a Worker with static assets and a minimal `main` Worker entry (`worker.js`) that forwards requests to the `ASSETS` binding, ensuring deploys replace any pre-existing Worker script.
- `assets.directory: "./dist"` publishing production Vite output.
- `assets.binding: "ASSETS"`.
- `assets.not_found_handling: "single-page-application"` for SPA deep-link fallback (`200` + `index.html`).
- No tokens, account secrets, or production API URLs hardcoded; account/worker identifiers use owner-managed config or documented placeholders.
- Preview deployments/domains are not configured.

### `frontend/public/_headers` (copied to `dist/`)

- Hashed assets (`/assets/*`): `Cache-Control: public, max-age=31536000, immutable`.
- HTML entry and SPA fallback (`/*`): `Cache-Control: no-cache, must-revalidate`.
- Because Cloudflare joins headers from all matching rules, the catch-all rule is ordered first and `/assets/*` follows with `! Cache-Control` before setting the immutable value.

### Deployment and credentials

- Workflow checks out exact verified tag commit, installs/builds frontend, and publishes `frontend/dist` using pinned Wrangler action/CLI.
- Step-scoped credentials: `CLOUDFLARE_API_TOKEN` (least-privilege, scoped to frontend account + Worker/static-asset deployment only) and `CLOUDFLARE_ACCOUNT_ID`, stored in protected `production-frontend` environment secrets.
- Only public `VITE_API_BASE_URL` is exposed to build; provider tokens are never part of the build step environment, bundle, logs, or artifacts.
- Previous Cloudflare deployment/version captured before deploy for smoke-failure restoration; rollback target also redeployable via workflow dispatch older tag.

## Backend — Render Web Service Blueprint

### `render.yaml` (repository root, non-secret)

- One `web` service for `backend/`:
  - `runtime: node`; Node.js 24 from repository pin.
  - `rootDir: backend`.
  - Build command uses `npm ci --include=dev && npm run build && npm prune --omit=dev` (production `NODE_ENV` omits devDependencies by default, including TypeScript); start command uses existing `npm start` (compiled output).
  - `healthCheckPath: /api/health`.
  - Provider auto-deploy disabled (blueprint `autoDeploy: false` / equivalent explicit off setting).
  - Non-secret env: `NODE_ENV=production`, `TRUST_PROXY=true`.
  - `CORS_ALLOWED_ORIGINS` owner-supplied, not committed (`sync: false` / dashboard-supplied), single exact HTTPS frontend origin.
  - No secrets committed; provider dashboard/environment configuration supplies secrets/owner values.
  - Provider plan/region/workspace/service name are owner-managed settings documented, not hardcoded secrets.
- Render health check gating: non-200/timeout/invalid `/api/health` response prevents promotion; previous serving deployment remains live.

### Deployment API and credentials

- Deployment uses Render API with verified commit SHA (`POST /services/{serviceId}/deploys` body includes `commitId: <verified tag commit SHA>`), not a branch-latest deploy hook.
- Credentials in protected `production-backend` environment secrets: least-privilege `RENDER_API_KEY` scoped to backend service deployment; `RENDER_SERVICE_ID` protected non-secret variable.
- Workflow polls deploy status with bounded timeout and fails closed on failure/cancel/timeout.
- Captures active deploy ID before mutation; on post-deploy smoke failure attempts provider rollback to previous deploy where supported, otherwise fails with documented manual dashboard/API rollback instructions.
- Re-running same tag rebuilds/redeploys same verified commit idempotently without tag/release mutation.

## Repository changes vs. owner-only settings

Repository provides: workflow, `wrangler.jsonc`, `worker.js`, `_headers`, `render.yaml`, verification/smoke tooling and offline tests, env examples/config validation, docs/ADR.

Owner-only external settings (documented, never automated/claimed automated): Cloudflare/Render accounts, projects/workers/services, plans/regions, custom domains/DNS, provider auto-deploy settings, least-privilege credentials, GitHub protected environments (`production-frontend`, `production-backend`) with required reviewers and `main`-only deployment restriction, environment secrets/variables (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `VITE_API_BASE_URL`, `PRODUCTION_FRONTEND_ORIGIN`, `RENDER_API_KEY`, `RENDER_SERVICE_ID`, `PRODUCTION_BACKEND_URL`), production exact HTTPS origins, tag rulesets/branch protection, Actions allowlist.
