# Phase 0 Research: Release-Gated Deployment and Hosting

All `NEEDS CLARIFICATION` items from the specification are resolved in the spec's Clarifications/Resolved Decisions. This document records the technical decisions for the remaining planning choices in "Open Decisions for Planning".

## 1. Frontend hosting configuration: Cloudflare Workers with static assets

- **Decision**: Versioned `frontend/wrangler.jsonc` configures a Worker with static assets:
  - `assets.directory: "./dist"` (production Vite output).
  - `assets.not_found_handling: "single-page-application"` so direct navigation to `/tasks`, `/settings`, etc. returns `dist/index.html` with HTTP `200`; existing files and hashed assets are served directly.
  - Cache headers via `frontend/public/_headers` (copied into `dist` by Vite): `/assets/*` receives `Cache-Control: public, max-age=31536000, immutable`; `/*` (including `/index.html` and SPA fallback responses) receives `Cache-Control: no-cache, must-revalidate`. Header rules are ordered so the immutable asset rule overrides the catch-all for hashed assets.
  - No custom Worker runtime script and no secrets in `wrangler.jsonc`; account/worker names use documented owner-managed identifiers/placeholders.
- **Rationale**: Workers with static assets is the current Cloudflare target, supports one versioned config, atomic versioned deployments, built-in SPA fallback, and `_headers` cache control without adding application code.
- **Alternatives considered**:
  - Cloudflare Pages — rejected per spec: older target, separate project config, and less aligned with atomic Worker versioning.
  - A custom Worker fetch handler implementing SPA fallback manually — rejected: duplicates built-in static-asset SPA handling and adds runtime code outside scope.
  - Client-side worker code adding security/caching logic — rejected: unnecessary complexity; headers/fallback are configuration.

## 2. Backend hosting configuration: Render Blueprint and commit-targeted deploys

- **Decision**:
  - Root `render.yaml` declares one `web` service with `rootDir: backend`, `runtime: node`, Node.js 24 from repository pin, existing scripts (`build` then `start`), `healthCheckPath: /api/health`, and provider auto-deploy disabled.
  - Non-secret runtime configuration in the Blueprint includes `NODE_ENV=production` and `TRUST_PROXY=true`; `CORS_ALLOWED_ORIGINS` is marked non-synced/owner-provided (`sync: false`) so the single exact production origin is supplied in Render environment configuration and never committed. Provider secrets/owner values are never committed.
  - Deployment uses Render's commit-targeted deployment API (`POST /services/{serviceId}/deploys` with `commitId` set to the verified tag commit SHA) authenticated with a protected least-privilege `RENDER_API_KEY`; the workflow polls deployment status/health until live or failure/timeout. Provider auto-deploy remains off so only the gated workflow deploys.
  - Before triggering a deploy, the workflow records the currently active deploy ID; if post-deploy smoke verification fails, it attempts Render rollback to that previous deploy (or surfaces documented manual dashboard/API rollback if unavailable) and fails closed. The primary rollback path remains re-dispatching an older published tag.
- **Rationale**: Blueprint keeps service shape reviewable in Git; commit-targeted deployment is required for exact-commit release deployment and rollback; deploy hooks only target branch tips.
- **Alternatives considered**:
  - Render deploy hook — rejected: cannot target an exact release commit or roll back to an older tag.
  - Dashboard-only Render configuration — rejected: service shape not reviewable in Git.
  - Auto-deploy on push — rejected: would deploy unreleased commits and bypass release gating/approval.
  - Another hosting provider — rejected by approved feature decision.

## 3. Fail-closed release verification tooling

- **Decision**: `scripts/deploy/verify-release.js` separates a pure verification core from a thin CLI:
  - Reuses the existing `scripts/release/tags.js` parser/constants (`parseComponentTag`, `TAG_PREFIXES`, `STRICT_SEMVER_PATTERN`) without modifying feature 010 tooling.
  - The CLI collects facts from the checked-out repository and GitHub API using `GITHUB_TOKEN` (read-only `contents: read`): workflow event/ref/dispatch inputs; Git full-history/tag resolution via plumbing (`git rev-parse --is-shallow-repository`, `refs/tags/<tag>` existence/uniqueness and peeled commit, `git merge-base --is-ancestor <tagCommit> origin/main`); package/lockfile versions read from the tag commit via `git show`, not the working tree; GitHub release record fetched for the tag.
  - The pure core evaluates all rules and returns a structured result `{ valid, component, tag, version, commit, failures[] }` with stable machine-readable reason codes. Any missing/malformed/unreadable fact, shallow repository, missing tag/ref, ambiguous tag resolution, API error, non-`main` ancestry, draft/prerelease/missing release, tag/release mismatch, invalid dispatch, or package/lockfile version mismatch fails closed.
  - CLI exit codes follow existing release tooling (`0` pass, `1` verification failure, `2` read/error failure); no writes, no tag/release mutation, no provider calls.
  - Workflow passes the verified `component`, `tag`, `version`, and `commit` as job outputs; deploy jobs consume only the commit output and never build `main`'s tip.
- **Rationale**: Pure core + thin I/O boundary matches existing `scripts/release/` patterns, is fully testable offline/write-free, and makes fail-closed behavior explicit.
- **Alternatives considered**:
  - Inline shell verification in YAML — rejected: hard to test, brittle error handling, easy to fail open.
  - A new runtime/CLI dependency (Octokit, etc.) — rejected: dependency-free Node `fetch` + `git` is sufficient and preserves dependency discipline.
  - Verify only on the deployed branch tip — rejected: violates exact tag-commit deployment/rollback.

## 4. Production frontend `VITE_API_BASE_URL` validation and build failure

- **Decision**:
  - `frontend/src/shared/config/env.ts` keeps development/test behavior optional (`z.url().optional()`), and adds a production-strict validation path (requiring an absolute `https:` URL, rejecting missing/invalid/non-HTTPS values) activated when Vite reports production (`import.meta.env.PROD`) or when called explicitly with a production mode.
  - `frontend/vite.config.ts` adds a build-time gate in the Vite config resolution for production builds (`command === 'build' && mode === 'production'`): it loads environment values with Vite's env loader (including process environment / `.env.production`), validates `VITE_API_BASE_URL` with the same shared production rule, and throws before Vite writes/publishes `dist` when missing or invalid.
  - The deployment workflow passes only `VITE_API_BASE_URL` (an owner-managed public environment variable) to the frontend build step; Cloudflare credentials are never present in that step's environment. Vite only exposes `VITE_*` values to the client, and documentation prohibits secrets under `VITE_*`.
  - Startup `initEnv` continues to validate the built-in `import.meta.env` fail-fast before rendering.
- **Rationale**: Build-time failure keeps a broken/insecure build from ever reaching Cloudflare; shared validation prevents runtime/build drift and keeps configuration discipline (Principle XI).
- **Alternatives considered**:
  - Runtime-only validation — rejected: the build would publish and potentially replace the working deployment before failing in the browser.
  - Hardcoding a production API URL — rejected: violates configuration discipline and owner-managed domain requirement.
  - A separate prebuild shell script — rejected: duplicates env loading and cannot share the Zod rule as cleanly; config-level gate is reviewed with the build.

## 5. Backend production configuration and CORS validation

- **Decision**:
  - Extend `backend/src/config/env.ts` with validated `NODE_ENV` (`development` | `test` | `production`, defaulting to `development` when unset so existing local/test defaults remain).
  - Existing development/test behavior is preserved: default `CORS_ALLOWED_ORIGINS=http://localhost:5173`, comma-separated URL allowlist accepted, localhost fallback retained.
  - When `NODE_ENV=production`, validation is strict and fails fast if:
    - `CORS_ALLOWED_ORIGINS` is unset/empty;
    - it contains multiple origins (production allows exactly one);
    - the origin is `*` or not a well-formed absolute HTTPS origin;
    - the origin has a path/query/hash/userinfo or is not an exact origin;
    - the origin is localhost (`localhost`, `*.localhost`, `127.0.0.1`, `::1`) or a preview-labelled host (`preview` label, or labels beginning `preview-`/ending `-preview`). Exact Cloudflare default hosting origins such as `https://walday.<subdomain>.workers.dev` or `https://walday.pages.dev` are accepted as the configured single production origin — documented explicitly;
    - `TRUST_PROXY` is not `true` (Render proxy trust is required in production).
  - Validation error messages identify variable names/issues without echoing raw values, preserving secret-safety expectations.
  - Existing `backend/src/middleware/cors.ts` already applies exact allowlist matching, `Vary: Origin`, and no allow-origin for unknown origins; keep it and add production-config tests around it.
- **Rationale**: `NODE_ENV=production` is the explicit clarification for activating strict production validation; a single exact HTTPS origin behind Render matches the deployment architecture; dev/test ergonomics remain unchanged.
- **Alternatives considered**:
  - Separate production-only env module — rejected: duplicates centralized configuration and risks drift; Principle XI requires one centralized validated module.
  - Allow a comma-separated production allowlist — rejected by clarification/spec (exactly one origin).
  - Requiring `CORS_ALLOWED_ORIGINS` in all environments — rejected: breaks existing documented localhost fallback/tests and dev workflows.

## 6. Additive `GET /api/health` endpoint

- **Decision**:
  - Add `backend/src/routes/healthRoutes.ts` and `backend/src/controllers/healthController.ts`, mounted at `/api` in `backend/src/app.ts`.
  - The route validates request input with Zod strict empty schemas (query/params/body) per Principle IV and returns `200`, `Content-Type: application/json`, body `{"status":"ok"}`, `Cache-Control: no-store`. It uses no services/providers, no weather call, no persistence/auth, and exposes no secrets/internal details.
  - Existing routes, response envelopes, rate limits, middleware ordering, and weather behavior remain unchanged; health is mounted independently of weather/location routers and has no weather rate limiter dependency.
- **Rationale**: Render's health check needs a cheap liveness endpoint independent of Open-Meteo; minimal layered route/controller matches backend conventions while staying the single approved additive route.
- **Alternatives considered**:
  - Reusing `/api/weather` — rejected: depends on Open-Meteo/coordinates and has provider failure modes.
  - A top-level app handler without route/controller — rejected: less consistent with backend layered architecture and validation conventions.
  - Adding a health service — rejected: no business logic to justify a service layer (Principle I simplicity).

## 7. Deployment workflow topology, credentials isolation, and concurrency

- **Decision**: New `.github/workflows/deploy.yml` (`Deploy`):
  - Triggers: `release` type `published`; `workflow_dispatch` with required `component` (`frontend`/`backend`) and exact `tag` inputs. No push/PR/tag/schedule/other triggers.
  - Top-level `permissions: contents: read` only. No write permissions anywhere; workflow never creates/edits tags/releases or PRs.
  - Component routing:
    - `verify-frontend` runs only when the published release tag begins with `frontend-v` or a `main` dispatch selects `frontend`; `verify-backend` symmetrically for `backend-v`/`backend`. Manual dispatch on any ref other than `refs/heads/main` runs no verification/deploy job. Malformed/non-component release tags deploy nothing; verification fails closed for matching prefixes with invalid tags.
    - Each verify job checks out `main` with full history and tags (`fetch-depth: 0`, `fetch-tags: true`), runs `scripts/deploy/verify-release.js`, and fails closed before any deploy job; outputs `commit`, `tag`, `version`.
  - Deploy jobs:
    - `deploy-frontend` uses `environment: production-frontend`, `needs: verify-frontend`, `concurrency: { group: deploy-frontend-production, cancel-in-progress: false }`. Checks out exact verified commit SHA, builds frontend with only `VITE_API_BASE_URL` from protected environment variables, deploys via pinned Cloudflare Wrangler action/CLI with step-scoped `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`, and runs frontend smoke checks.
    - `deploy-backend` uses `environment: production-backend`, `needs: verify-backend`, `concurrency: { group: deploy-backend-production, cancel-in-progress: false }`. Checks out exact verified commit SHA, builds backend with existing scripts, deploys to Render by exact commit via `RENDER_API_KEY`/`RENDER_SERVICE_ID` step-scoped env using `scripts/deploy/render-deploy.js`, waits for Render health-gated promotion, and runs backend smoke checks.
    - Both deploy jobs fail closed on missing/invalid credentials before provider mutation; neither job references the other's provider secrets or environment.
  - Protected environment approval and `main`-only deployment restriction are configured by the repository owner in GitHub (documented owner-only settings); workflow declares the environments and never bypasses/auto-approves.
  - Pinned external deployment tooling uses exact versions/action SHAs recorded in the workflow; no dependency added to frontend/backend package manifests.
- **Rationale**: Two verify/deploy job pairs give built-in component scoping for environments, secrets, and concurrency; exact-commit checkout guarantees release/rollback correctness; read-only permissions enforce no tag/release mutation.
- **Alternatives considered**:
  - One shared deploy job with dynamic component condition — rejected: harder to keep secrets/environments isolated and concurrency per component explicit.
  - Workflow-level concurrency — rejected: cannot be component-specific cleanly and could cancel unrelated component deployments.
  - Allowing `workflow_dispatch` on arbitrary refs then verifying inside — rejected: requirement says non-`main` dispatch must run no deployment job; job-level `if` prevents work entirely.
  - `cancel-in-progress: true` — rejected: prohibited; must not cancel mid-promotion.

## 8. Post-deploy smoke verification and provider restoration

- **Decision**: `scripts/deploy/smoke-check.js` provides pure rule checks plus a thin HTTP CLI:
  - Frontend: checks production root and a deep client-side route (e.g. `/tasks`) return `200` HTML (`text/html`); HTML/fallback responses carry `Cache-Control` with `no-cache`/`must-revalidate` (no stale long max-age); extracts a hashed `/assets/*` reference from the HTML, checks it returns `200` with `Cache-Control` including `public`, `max-age` ≥ 31536000, and `immutable`; verifies the configured public API base URL is present in the built JS asset and checks are performed without provider credentials in the smoke step.
  - Backend: checks `/api/health` returns `200`, JSON content type, body `{"status":"ok"}`, `Cache-Control: no-store`; checks CORS response for the configured frontend production origin returns exact `Access-Control-Allow-Origin` and `Vary: Origin`; checks an unknown/localhost origin receives no `Access-Control-Allow-Origin` and still receives `Vary: Origin`.
  - Checks use bounded timeouts and fail closed on network/status/body/header mismatch. Offline tests exercise pure validation functions with synthetic responses.
  - Failure behavior: workflow captures previous Cloudflare deployment/version and previous Render deploy before mutation; on smoke failure it attempts restoration via the provider's rollback mechanism (Cloudflare rollback to previous deployment/version; Render rollback to previous deploy) and always exits non-zero; if provider restoration is unavailable/fails, the job reports the documented manual rollback path. No tag/release mutation occurs.
  - Re-running deployment for the same tag remains idempotent: same commit built/published, same checks, same approval gate; provider versioning may record a new deployment but serves the same artifact/version behavior without tag/release changes.
- **Rationale**: Post-deploy verification must test the actual serving contract; pure rules are offline-testable; provider rollback satisfies fail-closed reliability.
- **Alternatives considered**:
  - No post-deploy checks — rejected by FR-036/FR-039.
  - Only Render's health check for backend — rejected: does not verify production CORS or frontend serving headers; Render health remains the promotion gate and smoke adds post-promotion verification.
  - Rollback by moving tags/recreating releases — rejected: tags/releases are immutable.

## 9. Offline tests and CI integration

- **Decision**:
  - Add root script `"test:deploy": "node --test scripts/deploy/tests/*.test.js"` and run it in the existing CI `build` job (preserving job name/required check) alongside `test:release`.
  - Tooling tests cover: verification valid/invalid matrix (non-component tag, malformed semver, missing/draft/prerelease release, tag/release mismatch, non-main ancestry, shallow repo, missing/ambiguous tags, package+lockfile version mismatches, manual dispatch ref/component/tag mismatches, API/read failures); smoke-check rule cases (headers/body/CORS/deep-link failures); repository contract assertions for `deploy.yml` triggers/permissions/environments/concurrency/secret isolation, `render.yaml` health path/auto-deploy off, `wrangler.jsonc` SPA/assets, `_headers` cache policy, and `.env.example` documented variables.
  - No network calls or repository writes in tests. Existing CI steps remain intact.
- **Rationale**: Satisfies FR-040 and Principle VII while preserving existing required checks and avoiding dependency additions.
- **Alternatives considered**:
  - Adding a separate CI workflow — rejected: unnecessary; existing `build` job already runs repository tooling tests and is the required check.
  - Testing through real provider APIs — rejected: tests must be offline/write-free and must not create provider resources.

## 10. Documentation, ADR, and governance updates

- **Decision**:
  - ADR `docs/adr/0015-deployment-and-hosting.md` records hosting choices, health/SPA/caching/CORS policies, approval/fail-closed gating, exact-commit/rollback design, the health-endpoint scope exception, and all rejected alternatives listed in FR-044.
  - `docs/release-management.md` replaces the deferred-deployment follow-up with deployment lifecycle/runbook sections (triggers, verification, approval, credentials/secrets, health contract, SPA/caching, production CORS/origins, owner-only settings, post-deploy verification, failure/rollback, idempotent redeploy, retention, production URL placeholders).
  - `docs/ci.md` adds the `Deploy` workflow, triggers, jobs/component separation, environment gates, permissions, concurrency, and repository-vs-owner-only separation, plus the `test:deploy` CI step.
  - `README.md`, `AGENTS.md`, and references remove stale "no deployment configuration"/"deployment is out of scope" statements and link ADR/docs.
  - Constitution: remove "Hosting and deployment configuration" from Architectural Decisions Intentionally Deferred, record the resolved Cloudflare/Render decision with ADR 0015 reference, update Sync Impact Report/version (MINOR bump 3.0.0 → 3.1.0, since a previously deferred architecture decision is resolved and recorded) and amendment date; product overview removes the hosting/deployment deferral bullet and records the resolved decision with ADR 0015 reference per its governance rules.
- **Rationale**: Required by FR-041–FR-046; keeps architectural rationale/governance consistent with implemented behavior.
- **Alternatives considered**:
  - Updating only operational docs without constitution/product-overview — rejected: leaves silent contradiction with deferred-decision lists.
  - Documenting owner-only external settings as automated — rejected: FR-046 requires clear separation; repository cannot configure GitHub/Render/Cloudflare/DNS.
