# Contract: Deployment Workflow

File: `.github/workflows/deploy.yml` (workflow name `Deploy`).

## Triggers

- `release` with `types: [published]`.
- `workflow_dispatch` with required inputs:
  - `component`: choice `frontend` | `backend`.
  - `tag`: exact published component tag string (used for redeploy/rollback).
- No `push`, `pull_request`, `schedule`, tag-push, or other triggers.
- Manual dispatch on any ref other than `refs/heads/main`: no verification/deploy job runs.
- Release event with non-component/invalid tag: nothing deploys (fail closed / no provider call).

## Permissions

- Top-level and all jobs: `contents: read` only (plus no release/tag/PR write anywhere; no `id-token: write`, no `packages: write`).
- Workflow never calls APIs that create/edit/delete tags, releases, or pull requests.
- Verification may read GitHub release metadata using the read-only `GITHUB_TOKEN`.

## Jobs

### `verify-frontend`

- Condition: `(event == release && startsWith(github.event.release.tag_name, 'frontend-v')) || (event == workflow_dispatch && github.ref == 'refs/heads/main' && inputs.component == 'frontend')`.
- Checkout: full history and tags (`fetch-depth: 0`, `fetch-tags: true`), repository/main ref available for ancestry.
- Steps: sanity setup Node 24; run `node scripts/deploy/verify-release.js --component frontend --tag <resolved tag> --event ... [--dispatch-component ...] --ref ...`.
- Outputs on success: `commit`, `tag`, `version`.
- Any verification failure: job fails; deploy job does not run and no provider is called.

### `deploy-frontend`

- `needs: verify-frontend`.
- `environment: production-frontend` (owner-configured: required human reviewers; deployment branches restricted to `main`).
- `concurrency: { group: deploy-frontend-production, cancel-in-progress: false }`.
- Steps:
  - Credential preflight: fail closed if `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` missing/empty; print no values.
  - Checkout exact verified commit (`ref: needs.verify-frontend.outputs.commit`).
  - Node 24 setup.
  - Install/build frontend from exact commit using existing contract (`npm ci --prefix frontend`, `npm run build --prefix frontend`); build step environment contains only public `VITE_API_BASE_URL` (from protected environment variable) plus normal non-secret runtime basics — never provider secrets. Production build fails closed if `VITE_API_BASE_URL` missing/invalid.
  - Capture current Cloudflare deployment/version for restoration (runtime only).
  - Deploy with pinned Cloudflare Wrangler action/CLI, step-scoped env only; frontend Worker static assets from `frontend/dist`.
  - Run post-deploy frontend smoke checks via `node scripts/deploy/smoke-check.js --component frontend` with protected public URLs; on failure attempt restore of captured previous Cloudflare deployment/version, then fail job.
  - Never builds/deploys/touches backend or Render.

### `verify-backend`

- Condition: `(event == release && startsWith(github.event.release.tag_name, 'backend-v')) || (event == workflow_dispatch && github.ref == 'refs/heads/main' && inputs.component == 'backend')`.
- Same checkout/verification/output contract as frontend, scoped to `backend`; dispatch component/tag mismatch fails closed.

### `deploy-backend`

- `needs: verify-backend`.
- `environment: production-backend` (owner-configured: required human reviewers; deployment branches restricted to `main`).
- `concurrency: { group: deploy-backend-production, cancel-in-progress: false }`.
- Steps:
  - Credential preflight: fail closed if `RENDER_API_KEY` or `RENDER_SERVICE_ID` missing/empty; no value logging.
  - Checkout exact verified commit.
  - Node 24 setup.
  - Install/build backend from exact commit (`npm ci --prefix backend`, `npm run build --prefix backend`); no Cloudflare credentials.
  - Capture current active Render deploy ID.
  - Trigger commit-targeted Render deploy with `commitId = verified commit` via `node scripts/deploy/render-deploy.js` (or equivalent documented pinned API call); render health check path `/api/health` and provider-side health gate prevent unhealthy promotion; poll until live/failed/timeout.
  - Run post-deploy backend smoke checks (health + CORS) via `scripts/deploy/smoke-check.js --component backend`; on failure attempt Render rollback to captured previous deploy where supported, then fail job.
  - Never builds/deploys/touches frontend or Cloudflare.

## Credential isolation matrix

| Job | Environment | Allowed credentials | Forbidden credentials |
| --- | --- | --- | --- |
| `verify-*` | none | read-only `GITHUB_TOKEN` (repository read) | Cloudflare/Render secrets |
| `deploy-frontend` | `production-frontend` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; public `VITE_API_BASE_URL`, `PRODUCTION_FRONTEND_ORIGIN` | `RENDER_API_KEY`, `RENDER_SERVICE_ID`, backend runtime secrets |
| `deploy-backend` | `production-backend` | `RENDER_API_KEY`, `RENDER_SERVICE_ID`; public `PRODUCTION_BACKEND_URL`, `PRODUCTION_FRONTEND_ORIGIN` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `VITE_API_BASE_URL` |

Secrets are referenced only via protected environment secrets and step-scoped `env:`; never passed to build steps that generate browser bundles/artifacts, echoed, logged, or uploaded.

## Triggers matrix (must not deploy)

| Event/ref | Behavior |
| --- | --- |
| `push` (any branch/tag) | No job runs |
| `pull_request` | No job runs |
| `schedule` | No job runs |
| `workflow_dispatch` ref != `refs/heads/main` | No job runs |
| `release` published non-Walday/malformed tag | No provider call; fails closed/nothing deployed |
| Draft/prerelease/missing release, tag/release/version/ancestry mismatch | Verification fails before approval/build/provider |

## Re-run, redeploy, rollback

- Re-run same tag: repeats verification/approval/build/provider deploy with same verified commit and same gates; no tag/release creation or mutation.
- Rollback: `workflow_dispatch` on `main` with older published component + exact tag; identical verification/approval/build-from-tag flow; tags/releases unchanged.
- Concurrency: per-component non-cancelling group serializes concurrent runs without cancelling in-progress promotion.
