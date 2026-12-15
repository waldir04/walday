# ADR 0015: Release-Gated Deployment and Hosting

- **Status**: Accepted
- **Date**: 2026-12-14
- **Related**: Constitution Principles X (Independent Deployment), XI (Constants), XII (Security), XV (Documentation), XVI (Quality Gates), XX (Dependency Discipline); specification 011 (`specs/011-release-gated-deployment/spec.md`); ADR 0014 (`docs/adr/0014-release-management.md`); release guide (`docs/release-management.md`); CI reference (`docs/ci.md`)

## Context

Walday ships two independently versioned applications from one repository:
the Vite/React SPA in `frontend/` and the Express JSON API in `backend/`.
Release Please already creates immutable component tags and published,
non-draft, non-prerelease GitHub releases. Both the constitution and the product
overview previously deferred hosting and deployment configuration.

The applications must remain deployable independently. Production deployments
must originate only from a published component release (or an explicit
`main`-only manual dispatch for redeploy/rollback), verify immutable identity
before any build or provider call, wait for human approval, build from the exact
tag commit, use least-privilege provider credentials, and verify the serving
contract without exposing secrets to the browser bundle or logs.

## Decision

### Hosting targets

- **Frontend:** Cloudflare Workers with static assets, configured by versioned
  `frontend/wrangler.jsonc` (`assets.directory: "./dist"`,
  `assets.not_found_handling: "single-page-application"`, `assets.binding:
  "ASSETS"`) with a minimal `frontend/worker.js` entry that forwards requests to
  the assets binding. No secrets are committed.
- **Backend:** A Render Web Service declared by repository-root `render.yaml`
  (`rootDir: backend`, `runtime: node`, Node.js 24 from `.nvmrc`,
  `npm ci --include=dev && npm run build && npm prune --omit=dev` because
  `NODE_ENV=production` omits devDependencies by default and the TypeScript
  compiler is needed during build only, and `npm start`,
  `healthCheckPath: /api/health`,
  `autoDeploy: false`, `NODE_ENV=production`, `TRUST_PROXY=true`, and owner-supplied
  non-synced `CORS_ALLOWED_ORIGINS`).
- Provider accounts, plans, regions, workspace/service names, custom domains,
  DNS, and production origins are owner-only external settings. Production
  origins are documented as HTTPS placeholders and never committed.

### Health, SPA, caching, and CORS policy

- `GET /api/health` is an unauthenticated additive endpoint mounted at `/api`
  with strict Zod empty body/params/query schemas. It returns HTTP `200`,
  `Content-Type: application/json`, exact body `{"status":"ok"}`, and
  `Cache-Control: no-store`, with no Open-Meteo, database, authentication, or
  secret access. Render uses it as the promotion health check; non-200,
  timeout, or invalid body prevents promotion and keeps the previous deployment
  serving.
- `frontend/public/_headers` serves HTML/SPA fallback with
  `Cache-Control: no-cache, must-revalidate`, then overrides `/assets/*` using
  `! Cache-Control` and `Cache-Control: public, max-age=31536000, immutable`.
  Cloudflare joins headers from all matching rules, so the narrow rule is placed
  after the catch-all rule and detaches the inherited Cache-Control first. The
  frontend smoke check rejects hashed assets with conflicting revalidation
  directives.
- `NODE_ENV=production` activates strict backend configuration validation:
  exactly one exact HTTPS `CORS_ALLOWED_ORIGINS` origin (rejecting empty,
  multiple, wildcard, non-HTTPS, path/query/hash/userinfo, trailing slash,
  localhost/loopback, and preview-labelled hosts) and `TRUST_PROXY=true`. Exact
  Cloudflare default origins such as `https://walday.<subdomain>.workers.dev` or
  `https://walday.pages.dev` are valid when configured as that single production
  origin; preview-labelled hosts remain rejected. Responses always
  include `Vary: Origin`; only the exact allowed origin receives
  `Access-Control-Allow-Origin`. Development/test keep the documented localhost
  fallback and comma-separated allowlist.
- `VITE_API_BASE_URL` is the only mechanism for the frontend API base URL.
  Development/test keep it optional; production runtime and production builds
  validate it as a valid absolute HTTPS URL and fail fast/before publishing.
  Only public, non-sensitive `VITE_*` values may enter the build or browser.

### Fail-closed release verification and exact-commit deployment

- `scripts/deploy/verify-release.js` separates a pure verification core from a
  thin read-only CLI. It reuses `scripts/release/tags.js` and
  `scripts/release/constants.js` and requires all of: allowed event/ref;
  complete matching dispatch inputs on manual dispatch; strict component tag
  format/prefix; published non-draft non-prerelease release with matching
  `tag_name`; unique tag resolution to one commit; non-shallow checkout with
  `origin/main` available; tag commit equal to or ancestor of `origin/main`;
  and matching `package.json`, root lockfile, and `packages[""]` lockfile
  versions at the tag commit. Missing/unreadable/API data never defaults to
  pass. Exit codes are `0` success, `1` verification failure, `2` read/runtime
  error.
- The `Deploy` workflow triggers only on `release` type `published` and
  `main`-only `workflow_dispatch` with `component` and exact `tag` inputs.
  Verification runs before approval/build/provider calls and exposes the
  verified `commit`, `tag`, and `version`. Deploy jobs check out the exact
  `commit`, never a branch tip.
- The workflow has `contents: read` permissions only and never calls APIs that
  create, edit, move, or delete tags, releases, or pull requests.
- Frontend deploys publish `frontend/dist` with a pinned Wrangler CLI; backend
  deploys use Render's commit-targeted API (`POST /services/{serviceId}/deploys`
  with `commitId`) through `scripts/deploy/render-deploy.js`, polling with
  bounded timeouts. Provider auto-deploy is disabled so only the gated workflow
  deploys.
- `scripts/deploy/smoke-check.js` verifies the deployed frontend contract
  (root/deep-link HTML `200`, revalidation HTML cache headers, hashed immutable
  asset cache, configured public API URL in built JS) and backend contract
  (`/api/health` exact response, allowed-origin exact CORS plus `Vary: Origin`,
  disallowed-origin no allow-origin plus `Vary: Origin`) with bounded timeouts.
  On post-deploy smoke failure the workflow attempts restoration of the
  captured previous Cloudflare version/Render deploy, reports documented manual
  rollback fallback, and always fails the job.

### Human approval, credentials, and concurrency

- `deploy-frontend` uses protected GitHub environment `production-frontend`;
  `deploy-backend` uses `production-backend`. Each environment is
  owner-configured with required human reviewers and deployment restricted to
  `main`. There is no auto-approval, bypass, or automatic promotion.
- Credentials are step-scoped and least-privilege: Cloudflare
  `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` only in frontend deploy-related
  steps; Render `RENDER_API_KEY`/`RENDER_SERVICE_ID` only in backend
  deploy-related steps. Build and smoke steps receive only public variables.
  Missing/empty credentials fail closed before provider mutation and no secret is
  logged, echoed, written to artifacts, or exposed in outputs.
- Per-component non-cancelling concurrency groups
  `deploy-frontend-production` and `deploy-backend-production` use
  `cancel-in-progress: false`.

### Idempotent redeploy, rollback, and retention

- Re-running the same tag or dispatching `component` + exact `tag` on `main`
  repeats verification, approval, exact-commit build, and smoke checks with no
  tag/release mutation.
- Rollback redeploys an older published component tag whose commit is still an
  ancestor of `main` through the same gates; tags and releases remain immutable.
  Provider restoration on smoke failure is an additional safety net, with manual
  provider rollback documented when restoration is unavailable.
- Published releases and component tags remain immutable and retained
  indefinitely; rollback does not depend on expiring CI artifacts. Provider
  deployment/version history follows provider retention.

### Scope exception: additive health endpoint

The only application surface added by this feature is the operational
`GET /api/health` endpoint plus deployment-required configuration validation and
env examples. Existing backend routes, contracts, error envelope, middleware
ordering, and weather behavior remain unchanged. This additive health route is
the narrow approved exception to the prior "no routing/API contract changes"
scope constraint and has no product-behavior purpose beyond liveness.

### Repository changes vs. owner-only settings

The repository provides `.github/workflows/deploy.yml`, `wrangler.jsonc`,
`_headers`, `render.yaml`, verification/smoke/render-deploy tooling and offline
tests, environment validation/examples, and documentation. GitHub protected
environments, required reviewers, `main`-only deployment restriction,
environment secrets/variables, Cloudflare/Render accounts, plans, regions,
custom domains, DNS, least-privilege credentials, provider auto-deploy
settings, tag rulesets, and Actions allowlist are owner-only external settings
configured outside the repository and never claimed as automated.

## Rejected alternatives

- **Cloudflare Pages:** older target, separate project configuration, and less
  aligned with atomic Worker versioning/static-asset deployment than Workers
  with static assets.
- **Render dashboard-only configuration:** service shape would not be
  reviewable in Git; the Blueprint keeps it versioned.
- **A hosting provider other than Cloudflare/Render:** rejected by the approved
  feature decision.
- **Branch-latest Render deploy hooks:** deploy hooks target the branch tip and
  cannot target an immutable release commit or support exact older-tag rollback.
- **Auto-deploy on push:** would deploy unreleased commits and bypass release
  verification, protected-environment approval, and exact-commit gating.
- **Tag-mutating rollback:** moving, deleting, or recreating tags violated the
  immutable release invariant and feature 010's release rules.
- **Wildcard CORS:** `*` and preview-labelled origins are rejected in production;
  the backend accepts exactly one configured exact HTTPS frontend origin.
  Cloudflare's default `*.workers.dev` / `*.pages.dev` production origins are
  accepted when explicitly configured as that exact origin; they are not
  treated as previews by hostname suffix.
- **Preview deployments:** preview environments, hosts, workflows, and origins
  are out of scope and rejected to keep production-only credentials and CORS
  simple and safe.
- **Full custom Worker fetch handler for SPA fallback:** rejected because it
  duplicates built-in static-asset SPA handling; only a minimal asset-forwarding
  entry is kept to ensure deploys replace any pre-existing Worker script.
- **Runtime-only frontend env validation:** a broken/insecure build could be
  published before failing, so production builds fail before writing `dist`.
- **New deployment runtime dependency:** dependency-free Node.js ESM tooling
  (`scripts/deploy/`) matches existing release tooling and preserves dependency
  discipline.
