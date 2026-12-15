# Feature Specification: Release-Gated Deployment and Hosting

**Feature Branch**: `011-release-gated-deployment`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "Establish deployment and hosting for Walday, consuming the release management already defined in feature 010: frontend on Cloudflare, backend on Render, with release-gated fail-closed verification, SPA fallback, caching, health check, production CORS, protected environment approval, least-privilege credentials, idempotent redeploys, rollback, and documentation."

## Context and Baseline

Walday is a two-application repository without workspaces: `frontend/` is a Vite and React single-page application and `backend/` is an Express JSON API on Node.js 24. Each application owns its `package.json` and `package-lock.json`. The repository root is private, stays at `0.0.0`, and is not a release package.

Feature 010 (`specs/010-release-please-release-management/`) establishes independent `frontend-vMAJOR.MINOR.PATCH` and `backend-vMAJOR.MINOR.PATCH` component tags, separate Release Pull Requests, published non-draft and non-prerelease releases, a human merge as the release authorization, and a release workflow that deliberately performs no verification, build, smoke test, or deployment.

The current repository state relevant to this feature is:

- Cloudflare is the chosen frontend host and Render is the chosen backend host. This resolves the hosting decision previously deferred by the constitution and product overview.
- `docs/release-management.md` records release-gated deployment as an explicit, unapproved follow-up with five prerequisites: hosting decision, health-check contract, SPA fallback, production CORS policy and exact frontend origin, and fail-closed release verification.
- `.github/workflows/` contains `CI`, `Validate PR title`, `Release bootstrap check`, and `Release`; none deploy.
- `frontend/src/shared/config/env.ts` validates optional `VITE_API_BASE_URL` with Zod at startup; no production API URL is configured in the repository.
- `backend/src/config/env.ts` validates `CORS_ALLOWED_ORIGINS` as a non-empty comma-separated list of URLs with localhost fallback for development; `backend/src/middleware/cors.ts` applies an exact allowlist and `Vary: Origin`. The backend currently exposes `/api/weather` and `/api/weather/locations` and has no health endpoint.
- `frontend/.env.example` and `backend/.env.example` document the current variables. Neither application has a hosting configuration artifact, SPA fallback configuration, cache-header policy, deployment workflow, or production environment configuration.
- The backend is stateless: no database, authentication, or persistence is implemented. `docs/product-overview.md` still lists deployment and hosting configuration as a deferred decision; the constitution also lists it under Architectural Decisions Intentionally Deferred.
- Existing repository documentation contains stale statements that no deployment configuration exists, including the README and AGENTS.md.

## Clarifications

### Session 2026-12-14

- Q: In production, should the backend accept exactly one configured frontend origin or an explicit allowlist of multiple origins? → A: Exactly one exact HTTPS frontend production origin; production validation rejects multiple origins.
- Q: How should the backend determine it is running in production for strict configuration validation? → A: Use `NODE_ENV=production`; only that mode enforces strict production CORS validation, while development and test keep the documented localhost fallback.
- Q: If `VITE_API_BASE_URL` is missing in a production frontend build, should the build and deployment fail closed? → A: Yes; production builds require a valid absolute `VITE_API_BASE_URL` and fail before publishing when it is missing or invalid, while development and test keep it optional.

## Resolved Decisions

| Decision | Resolution |
| --- | --- |
| Frontend host and target | Cloudflare Workers with static assets, not Cloudflare Pages. The repository carries `frontend/wrangler.jsonc` as the versioned configuration artifact and publishes the production Vite `dist` output. |
| Backend host and configuration model | Render Web Service defined by a repository-root `render.yaml` Blueprint. The service uses the compiled backend, the existing build/start scripts, Node.js 24, a health-check path, no committed secrets, and provider auto-deploy disabled so only the release-gated workflow can deploy. |
| Production domains | The exact production frontend origin and backend API base URL are owner-managed deployment configuration values, not repository constants or hardcoded application values. The owner supplies one exact HTTPS frontend production origin and one exact HTTPS backend production URL through protected environment configuration, and the deployment guide records the chosen values before the first deployment. |
| Cloudflare versus Pages | Workers with static assets is chosen because it is the current Cloudflare target with a single versioned Wrangler configuration, atomic versioned deployments, and built-in static-asset SPA fallback. Pages is recorded as a rejected alternative in the ADR. |
| Render Blueprint versus dashboard | Blueprint (`render.yaml`) is chosen so the service shape, build/start commands, health-check path, and non-secret settings are reviewable in Git. Secret values remain in the Render dashboard or protected environment configuration and are never committed. Dashboard-only configuration is recorded as a rejected alternative. |
| Health-check contract | `GET /api/health` on the backend returns HTTP `200`, `Content-Type: application/json`, body `{"status":"ok"}`, and `Cache-Control: no-store`. It is unauthenticated, performs no weather-provider or external call, and exposes no secrets or internal details. Render uses this path as the service health check; a non-200 response, timeout, or invalid body prevents promotion of the new backend deployment. |
| SPA fallback | Direct navigation to any client-side route on the frontend serves `index.html` with HTTP `200` so React Router can resolve the route. Existing files and hashed assets are served directly. |
| Asset caching | Content-hashed build assets receive long-lived immutable caching (at least one year, `public, max-age=31536000, immutable` or equivalent). The HTML entry point, including SPA-fallback responses, is served without stale caching (`no-cache`/revalidation or stronger). |
| Backend CORS policy | Production allows exactly the configured frontend production origin, passed through the existing `CORS_ALLOWED_ORIGINS` configuration contract. No wildcard, no localhost, and no preview-labelled or development origin is allowed in production. Exact Cloudflare default hosting origins such as `https://walday.<subdomain>.workers.dev` or `https://walday.pages.dev` are accepted when configured as the single production origin. Unknown origins receive no `Access-Control-Allow-Origin` header, and `Vary: Origin` is always present. |
| Preview deployments | Out of scope. There are no preview environments, pull-request deployments, preview domains, or preview CORS origins. Only production component deployments exist; Cloudflare default hosting domains are treated as production origins when explicitly configured, not as previews. |
| Deployment trigger | The deployment workflow starts automatically on a GitHub `release` event of type `published` for a Walday component tag, and may also be started by an explicitly authorized `workflow_dispatch` against `main` for redeploy or rollback. Pushes, pull requests, tag pushes, schedules, `develop`, topic branches, and non-component tags never deploy. |
| Human approval gate | Every production deployment, whether release-triggered or manually dispatched, must pass a protected GitHub production environment approval with a human reviewer and with deployment restricted to `main`. The Release Please release itself is already authorized by a human merge of its Release Pull Request; deployment adds a second, explicit human approval before any provider mutation. |
| Exact commit targeting | Deployments build and publish the exact commit referenced by the verified immutable component tag, never the current tip of `main` and never a branch tip. This is required for verified release deployment and for rollback to an older published release. |
| Render deployment mechanism | Deployment targets the exact verified commit through Render's commit-targeted deployment API using least-privilege, protected credentials. A Render deploy hook is rejected because it deploys the latest branch commit rather than a specified release commit and cannot satisfy exact-commit or rollback requirements. |
| Rollback path | Redeploy any previously published Walday release through the same workflow using `workflow_dispatch` against `main` with the exact component and tag. The same fail-closed verification and human approval apply. Tags and releases are never moved, deleted, recreated, or force-pushed. |
| Build and deployment retention | Published releases and component tags remain immutable and retained indefinitely. The rollback path rebuilds from the immutable tag and does not depend on expiring CI artifacts. Provider deployment/version history is retained per Cloudflare and Render capabilities for additional operator visibility. |
| Failure behavior | Any verification, credential, approval, build, provider deployment, or post-deploy verification failure fails closed: the workflow fails, no tag or release changes, and the previously serving deployment remains live. Provider-side health checks gate backend promotion; post-deploy verification failure triggers restoration of the previous serving version where the provider supports it and leaves documented manual rollback instructions otherwise. |
| Scope exception | The required health endpoint and any validation strictly needed for production CORS/configuration are the only additive backend application changes. They are operational deployment contracts and do not change existing product behavior, existing routes, existing API response contracts, database, authentication, or PWA scope. |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Deploy a published frontend release to Cloudflare (Priority: P1)

A maintainer merges a frontend Release Pull Request, creating a published, non-draft, non-prerelease `frontend-vX.Y.Z` release and immutable tag. The deployment workflow verifies the release and tag fail-closed, waits for human approval of the protected production environment, builds the SPA from the exact tag commit with the configured public backend URL, and publishes the production output to Cloudflare Workers. Deep links resolve through SPA fallback, hashed assets are immutable, HTML is not stale-cached, and no secret reaches the browser.

**Why this priority**: The frontend is the user-facing application. Delivering a verified release to users without exposing secrets or serving broken deep links is the core outcome of the feature.

**Independent Test**: Simulate a published `frontend-vX.Y.Z` release on a controlled repository state, run the deployment workflow through verification and approval, and confirm only the frontend deploys, the deployed Worker serves deep links and cache headers as specified, the build uses the configured backend URL, and the output contains no provider credentials.

**Acceptance Scenarios**:

1. **Given** a published, non-draft, non-prerelease `frontend-vX.Y.Z` release whose tag points to a commit on `main` and whose frontend package version matches the tag, **When** the release-published event runs the workflow and a human approves the production environment, **Then** the frontend builds from that exact commit and publishes to Cloudflare, and the backend is not built or deployed.
2. **Given** the deployed frontend, **When** a user navigates directly to any client-side route such as `/tasks`, **Then** the application shell (`index.html`) is returned with HTTP `200` and the SPA route renders.
3. **Given** a production frontend build, **When** the build output is inspected, **Then** hashed asset responses use long-lived immutable caching, the HTML entry point and SPA fallback responses are served without stale caching, and the browser receives only the configured public API base URL and other public `VITE_*` values.
4. **Given** the production frontend environment contains Cloudflare deployment credentials, **When** the SPA is built and published, **Then** none of those credentials appear in the Vite build environment, build output, browser bundle, or logs.
5. **Given** a published frontend release, **When** deployment completes, **Then** no backend version, tag, release, deployment, or Render environment is changed.

---

### User Story 2 - Deploy a published backend release to Render (Priority: P1)

A maintainer merges a backend Release Pull Request, creating a published `backend-vX.Y.Z` release and immutable tag. The workflow verifies the release fail-closed, waits for human approval, builds the compiled backend from the exact tag commit, and deploys it to the Render web service. Render verifies the service through `GET /api/health`, the service receives configuration and secrets through Render environment configuration, and production CORS accepts only the exact deployed frontend origin.

**Why this priority**: The backend is an independently deployable API. Releasing it must not force a frontend release, and an unhealthy or misconfigured deployment must not replace a working service.

**Independent Test**: Simulate a published `backend-vX.Y.Z` release, run verification and approval, deploy to a Render test service, and confirm the compiled service starts, `/api/health` returns the contracted success response without calling Open-Meteo, production CORS accepts only the configured frontend origin, and the frontend is untouched.

**Acceptance Scenarios**:

1. **Given** a published, non-draft, non-prerelease `backend-vX.Y.Z` release whose tag points to a commit on `main` and whose backend package version matches the tag, **When** the release-published event runs the workflow and a human approves the production environment, **Then** the backend builds from that exact commit and deploys to Render, and the frontend is not built or deployed.
2. **Given** a running backend deployed to Render, **When** `GET /api/health` is requested without authentication, **Then** it returns HTTP `200` with `Content-Type: application/json`, body `{"status":"ok"}`, and `Cache-Control: no-store`, without calling Open-Meteo or any persistence layer.
3. **Given** Render is configured with the `/api/health` path, **When** a new backend deployment fails the health check, **Then** Render does not promote it and the previously serving backend remains live.
4. **Given** production backend configuration with `CORS_ALLOWED_ORIGINS` set to the exact deployed frontend origin, **When** the frontend origin sends a request, **Then** the response includes that exact `Access-Control-Allow-Origin`; for any other origin, including localhost, a preview origin, or `*`, no allow-origin header is returned.
5. **Given** production backend configuration and secrets, **When** the deployment builds and starts the API, **Then** values come only from Render environment configuration, no secret is committed or logged, and the compiled API starts with Node.js 24 using the existing build and start scripts.

---

### User Story 3 - Prevent unreleased or unverifiable code from deploying (Priority: P1)

An operator attempts deployments from an unreleased commit, a draft or prerelease record, a tag that does not match a published release, a release whose package version does not match its tag, a tag outside `main` ancestry, a mismatched manual dispatch, `develop`, a topic branch, or a push. Every attempt fails closed before any build or provider call, and the previous deployment keeps serving.

**Why this priority**: The entire value of release-gated deployment is that deployment proves a verified published release, not that a workflow happened to run. A verification bypass would remove the safety property.

**Independent Test**: Exercise the verification stage against controlled cases for each invalid trigger or metadata mismatch and confirm each produces a failed deployment run, zero provider calls, and no tag, release, or deployment mutation.

**Acceptance Scenarios**:

1. **Given** a push, pull request, tag push, schedule, `develop` branch, topic branch, or non-release event, **When** the workflow trigger is evaluated, **Then** no deployment job runs.
2. **Given** a release-published event whose tag is not a valid `frontend-vMAJOR.MINOR.PATCH` or `backend-vMAJOR.MINOR.PATCH` tag, **When** the workflow runs, **Then** verification fails closed or exits without deploying, and no provider is called.
3. **Given** a release record that is missing, draft, prerelease, or not associated with the selected tag, **When** verification runs, **Then** the deployment fails before build and no provider is called.
4. **Given** a component tag whose commit is not reachable from `main` or that points to a commit not on the release's expected history, **When** verification runs, **Then** the deployment fails closed before build and the previous deployment remains live.
5. **Given** a tag `frontend-vX.Y.Z` whose `frontend/package.json` version (or matching lockfile version) is not `X.Y.Z`, or `backend-vX.Y.Z` whose backend package version is not `X.Y.Z`, **When** verification runs, **Then** the deployment fails before build and no provider is called.
6. **Given** a manual dispatch on `main` with a component or tag input that does not match a valid published release, **When** verification runs, **Then** the deployment fails closed and no provider is called.
7. **Given** a manual dispatch whose ref is not `main`, **When** the workflow is evaluated, **Then** no deployment job runs.
8. **Given** missing or unreadable tag data, a shallow checkout, or unavailable GitHub API data, **When** verification runs, **Then** it fails closed rather than assuming the release is valid.
9. **Given** any failed verification, **When** the run ends, **Then** no tag, release, provider deployment, or production configuration is mutated and the previous deployment continues serving.
10. **Given** a published frontend release, **When** the deployment workflow is planned, **Then** only the frontend deployment path can execute; a published backend release similarly executes only the backend path.

---

### User Story 4 - Approve and credential production deployments safely (Priority: P1)

Before any provider mutation, the deployment job waits in a protected production environment with a required human reviewer. Only the job for the released component can access that component's provider credentials. Credentials are least-privilege and scoped so the frontend job cannot access Render credentials and the backend job cannot access Cloudflare credentials.

**Why this priority**: Release gating is only meaningful if a human authorizes the production change and credentials cannot leak between jobs, logs, build artifacts, or the browser.

**Independent Test**: Inspect and exercise the workflow environment assignments and job permissions, then confirm a deployment waits for approval, a denied or missing approval deploys nothing, missing credentials fail closed, and each job sees only its own provider secrets.

**Acceptance Scenarios**:

1. **Given** a verified frontend or backend release, **When** the workflow reaches the production deployment job, **Then** it waits for approval from a required human reviewer before any build artifact is published or provider API is called.
2. **Given** no human approval, a rejected approval, or an environment restriction failure, **When** the workflow ends, **Then** no provider deployment occurs and the previous deployment remains serving.
3. **Given** the frontend deployment job, **When** its environment is inspected, **Then** it has access only to Cloudflare deployment credentials and public frontend build configuration, not Render credentials.
4. **Given** the backend deployment job, **When** its environment is inspected, **Then** it has access only to Render deployment credentials and non-secret backend runtime configuration needed for deployment, not Cloudflare credentials.
5. **Given** missing, invalid, or over-broad deployment credentials, **When** preflight verification runs, **Then** the workflow fails closed before provider mutation.
6. **Given** workflow logs and artifacts, **When** they are inspected, **Then** no token, API key, deploy hook, private key, or secret value is printed or persisted.

---

### User Story 5 - Re-run, roll back, and operate through documentation (Priority: P2)

A maintainer can safely re-run a deployment for the same published release and can roll back to a previously published release using the documented manual dispatch against `main`. The workflow verifies the older published release, builds it from its immutable tag, obtains human approval, and redeploys it without changing tags or releases. The maintainer can complete deployment, verification, failure handling, and rollback using only the documentation.

**Why this priority**: Production reliability requires a tested path back to a known-good release and an operator runbook that does not depend on tribal knowledge.

**Independent Test**: Re-run a deployment for the same published tag and confirm the result is stable and idempotent. Then dispatch an older published release tag against `main`, verify the same fail-closed checks and approval gate apply, and confirm the older version is deployed while tags and releases remain unchanged. Follow the documentation to verify health, SPA fallback, caching, CORS, and secrets handling.

**Acceptance Scenarios**:

1. **Given** a previously published release and an operator re-runs its deployment, **When** verification and approval succeed, **Then** the same verified commit is rebuilt and deployed without creating or mutating tags or releases, and the operation is safe to repeat.
2. **Given** a maintainer needs to roll back to an older published component release, **When** they dispatch the workflow on `main` with that component and exact published tag and a human approves, **Then** the older release is verified, built from its immutable tag commit, and deployed, and tags and releases are unchanged.
3. **Given** a rollback target whose tag is missing, whose release is not published, or whose commit is not on `main` ancestry, **When** verification runs, **Then** rollback fails closed and the currently serving deployment remains live.
4. **Given** a deployment fails during build, provider update, health check, or post-deploy verification, **When** the workflow ends, **Then** it reports failure without mutating tags/releases and the previous deployment remains serving or is restored through the documented provider rollback path.
5. **Given** only the updated documentation and ADR, **When** a maintainer performs a deployment, verifies it, and rolls back a release, **Then** every action and owner-only prerequisite is documented and no undocumented step is required.
6. **Given** the final documentation set, **When** a reader looks for hosting decisions, required owner settings, exact production domain placeholders, credentials, triggers, verification checks, failure behavior, retention, and rollback, **Then** each is present and repository changes are clearly separated from owner-only external settings.

---

### Edge Cases

- A GitHub release is published for a non-Walday tag, a root tag, or a tag with an unexpected prefix or malformed semantic version: no provider is called and the run fails closed or exits without deploying.
- A release is draft, prerelease, missing, or edited to no longer match the tag: verification fails closed before build.
- The tag exists but resolves to a different commit than the release record, or the tag has been moved or recreated: verification fails closed; tags are never modified by this feature.
- The tag commit exists on `develop` or a topic branch but is not reachable from `main`: verification fails closed.
- A normal new release is followed by additional commits on `main`: the release still verifies because its tag commit is an ancestor of `main`.
- An older published release is dispatched for rollback after `main` has advanced: it verifies because its tag commit is still an immutable ancestor of `main`, and it builds from the tag commit rather than current `main`.
- The checked-out repository is shallow, tags are missing, or the GitHub API is unavailable or rate-limited: verification fails closed.
- `frontend/package.json` and `frontend/package-lock.json` versions differ from the frontend tag version, or the equivalent backend files differ from the backend tag version: verification fails.
- A manual dispatch supplies a frontend tag with the backend component, a backend tag with the frontend component, or a tag that does not exist: verification fails closed.
- A manual dispatch runs against `develop`, a topic branch, or another non-`main` ref: no deployment job runs.
- Both frontend and backend releases are published close together: each deploys through its own component path and concurrency group, and deploying one never deploys the other.
- Two deployment runs target the same component concurrently: the non-cancelling concurrency group serializes them so an in-progress deployment is not cancelled mid-promotion.
- A deployment is re-run for the same tag: it remains idempotent and does not create duplicate tags, releases, or credentials.
- A human rejects or never approves the production environment: no build artifact is published and no provider mutation occurs; the previous deployment remains live.
- Cloudflare credentials or Render credentials are absent, invalid, or lack the required permission: the job fails closed before provider mutation and prints no credential value.
- Frontend build environment accidentally includes deployment tokens or a non-public value with a `VITE_` prefix: deployment must prevent secrets from reaching the build/browser bundle; documentation and configuration prohibit secret `VITE_*` values.
- A production frontend build is attempted without `VITE_API_BASE_URL` or with a malformed or non-HTTPS value: the production build fails closed before publishing and the previous frontend deployment remains live.
- A direct browser request targets a deep client-side route such as `/tasks` or `/settings`: Cloudflare serves `index.html` with `200` and revalidation-friendly caching; the SPA renders the route.
- A browser requests a content-hashed asset: the asset is served with long-lived immutable caching; a new build produces new hashes and a fresh HTML entry point references them.
- Background health check must not depend on Open-Meteo; Open-Meteo being down still yields `{"status":"ok"}` from `/api/health`.
- Backend production configuration contains `CORS_ALLOWED_ORIGINS=*`, an empty value, multiple origins, a localhost origin, or a preview origin: startup validation fails fast or deployment verification rejects the configuration before traffic is served.
- A request arrives at the backend from a CORS origin other than the exact configured frontend origin: no `Access-Control-Allow-Origin` header is returned and `Vary: Origin` remains present.
- A Render deployment fails its `/api/health` check or times out: Render does not promote the new deployment; the previous deployment remains live.
- A post-deploy verification fails after a provider accepted the new version: the workflow fails and restores or documents restoration of the last known-good version without touching tags or releases.
- An environment variable in `frontend/.env.example` or `backend/.env.example` is added or changed without matching startup validation or deployment documentation: the configuration contract is incomplete and must be corrected.
- A provider plan, region, account identifier, or custom domain is unavailable or misconfigured: the deployment fails closed and the documentation identifies the owner-only setting to fix.

## Requirements *(mandatory)*

### Frontend Hosting and Delivery

- **FR-001**: The frontend production target MUST be Cloudflare Workers with static assets, configured by a versioned `frontend/wrangler.jsonc` artifact, publishing the production Vite `dist` output.
- **FR-002**: Frontend deployment MUST build the production SPA from the exact verified release tag commit using the existing frontend build contract, and MUST NOT build, publish, or modify the backend.
- **FR-003**: The deployed frontend MUST serve `index.html` with HTTP `200` for direct navigation to any client-side route (SPA fallback), while serving existing static files and hashed assets directly.
- **FR-004**: Content-hashed frontend assets MUST be served with long-lived immutable caching of at least one year (`public, max-age=31536000, immutable` or equivalent). The HTML entry point and SPA-fallback responses MUST be served without stale caching (`no-cache`, `must-revalidate`, or stronger).
- **FR-005**: The frontend MUST receive its backend API base URL per environment only through validated public configuration (`VITE_API_BASE_URL`), never hardcoded. Production deployment configuration MUST provide a valid absolute HTTPS URL; production builds MUST fail closed before publishing when `VITE_API_BASE_URL` is missing or invalid, while development and test may leave it optional. The frontend configuration module MUST validate it at startup and fail fast on invalid values.
- **FR-006**: Only public, non-sensitive `VITE_*` values may enter the frontend build. Deployment tokens, API keys, private keys, and other secrets MUST NOT be available to the frontend build step, embedded in the bundle, or exposed to the browser.
- **FR-007**: Frontend deployment MUST NOT deploy the backend, reuse Render credentials, or alter backend runtime configuration.

### Backend Hosting and Health

- **FR-008**: The backend production target MUST be a Render Web Service declared by a repository-root `render.yaml` Blueprint. The service MUST use the `backend` application root, the compiled backend produced by the existing `build` script, the existing `start` script (or equivalent direct start of compiled output), Node.js 24 from the repository pin, and provider auto-deploy disabled so only the release-gated workflow deploys.
- **FR-009**: Backend runtime configuration and secrets MUST be supplied through Render environment configuration (with secret values not committed to the repository), including `NODE_ENV=production`, the single exact production CORS origin, and proxy trust configuration required behind Render. No secret or sensitive configuration value may be committed, logged, or written to an artifact.
- **FR-010**: The backend MUST expose an unauthenticated `GET /api/health` endpoint that returns HTTP `200`, `Content-Type: application/json`, body `{"status":"ok"}`, and `Cache-Control: no-store`. It MUST perform no weather-provider call, database access, authentication check, or secret disclosure.
- **FR-011**: Render's service health check MUST use `/api/health`; a non-200 status, timeout, or invalid response MUST prevent promotion of the new backend deployment and leave the previous deployment serving.
- **FR-012**: Backend deployment MUST build and deploy the compiled API from the exact verified release tag commit and MUST NOT build, publish, or modify the frontend.
- **FR-013**: The health endpoint and any configuration validation strictly required by this feature are additive operational changes. Existing backend routes, request/response contracts, error envelopes, and product behavior MUST remain unchanged.

### Runtime Configuration and CORS

- **FR-014**: Frontend environment configuration MUST remain centralized in the existing validated configuration module and MUST fail fast on malformed `VITE_API_BASE_URL`; components and services MUST consume validated configuration rather than raw environment values.
- **FR-015**: Backend environment configuration MUST remain centralized in the existing Zod-validated configuration module and MUST fail fast on missing or invalid required values. Production validation MUST be activated by `NODE_ENV=production` and MUST reject empty values, malformed or non-HTTPS origins, multiple origins, wildcard `*` origins, localhost origins, and preview-labelled origins; exact Cloudflare default hosting origins such as `.workers.dev` and `.pages.dev` are accepted when configured as the single production origin. Development and test environments retain the documented localhost fallback.
- **FR-016**: In production, backend CORS MUST allow exactly one configured frontend production origin (a single exact HTTPS origin) through `CORS_ALLOWED_ORIGINS`. Production validation MUST reject multiple origins. No wildcard, localhost, development, preview-labelled, or topic-deployment origin is allowed in production.
- **FR-017**: CORS responses MUST set `Vary: Origin`, MUST return `Access-Control-Allow-Origin` only for exact allowed origins, and MUST NOT grant allow-origin headers to unknown origins.
- **FR-018**: Exact production frontend and backend domains MUST be owner-managed deployment configuration values, not repository constants. The deployment documentation MUST record the chosen HTTPS production origins and the required owner configuration before first deployment.
- **FR-019**: `frontend/.env.example` and `backend/.env.example` MUST document every documented runner/runtime environment variable used by each application, including public `VITE_*` values and production scheduling/trust configuration where documented, and MUST NOT contain real secrets.
- **FR-020**: Preview deployments and preview environments are out of scope; no preview host, preview workflow, preview environment configuration, or preview CORS origin may be added.

### Release-Gated Deployment and Verification

- **FR-021**: The deployment workflow MUST trigger only on a GitHub `release` event of type `published` for a valid Walday component release tag, and on an explicit `workflow_dispatch` that targets `main`. It MUST NOT run for pushes, pull requests, tag pushes, schedules, `develop`, topic branches, or other events.
- **FR-022**: Before any build or provider call, deployment MUST verify fail-closed: a release exists for the tag and is published, non-draft, and non-prerelease; the tag matches `frontend-vMAJOR.MINOR.PATCH` or `backend-vMAJOR.MINOR.PATCH` with a valid semantic version; the release tag matches the verified tag; the tag resolves to an immutable Git tag pointing to the expected commit; the tag commit is reachable from `main` (equal to or an ancestor of `origin/main`); the release record and tag commit agree; and the package version at that commit (including the corresponding lockfile version) equals the tag version.
- **FR-023**: Verification MUST fail closed on missing, malformed, or unreadable release, tag, ancestry, or version data, including shallow checkouts, missing tags, API failures, or ambiguous tag objects. A failed verification MUST not proceed to build, approval, or provider mutation.
- **FR-024**: Deployment MUST build and deploy only the component whose verified release tag matches: a frontend release MUST deploy only the frontend, and a backend release MUST deploy only the backend. Invalid or non-Walday release tags MUST deploy nothing.
- **FR-025**: A manual dispatch MUST require explicit component and exact tag inputs that correspond to a valid published release and MUST be rejected when the ref is not `main`, the component does not match the tag, or any verification check fails.
- **FR-026**: Release ancestry MUST require the tag commit to be on `main` history (reachable from `origin/main`). Deploying from `develop`, a topic branch, an unreleased commit, or any tag/branch not satisfying this ancestry rule MUST be impossible, while an older published release tag that is still an ancestor of `main` MUST remain eligible for rollback.
- **FR-027**: Only a human merge of the Release Pull Request authorizes a release; deployment MUST require an additional human approval through a protected production environment or equivalent gate restricted to `main` before any build artifact is published or provider mutation occurs. There MUST be no auto-approval, bypass, or automatic promotion.
- **FR-028**: The deployment workflow MUST use minimal permissions (read-only repository contents as required for verification/build and no write access to releases, tags, or pull requests), and MUST declare a non-cancelling concurrency group per component so concurrent runs for the same component cannot cancel or interleave mid-deployment.
- **FR-029**: The deployment process MUST never move, delete, recreate, edit, or force-push a component tag, MUST never edit a published release into a draft or prerelease, and MUST never create releases or tags.

### Authorization and Secrets

- **FR-030**: Cloudflare deployment credentials MUST be least-privilege tokens scoped to the frontend account and Worker/static-asset deployment only, stored as protected production environment secrets.
- **FR-031**: Render deployment credentials MUST be least-privilege credentials scoped to the backend service deployment only, stored as protected production environment secrets. Commit-targeted deployment MUST be used rather than a branch-latest deploy hook.
- **FR-032**: Cloudflare and Render credentials MUST be isolated by component-scoped protected environments or equivalent job scoping, so the frontend deployment cannot read Render credentials and the backend deployment cannot read Cloudflare credentials.
- **FR-033**: Missing, invalid, or insufficient credentials MUST fail the job closed before provider mutation, with no fallback to broader credentials or the workflow token.
- **FR-034**: No token, API key, deploy hook, private key, or secret value may be echoed, printed, logged, or written to artifacts, build output, browser bundles, or the repository. Log masking and step-scoped secret exposure MUST be used where available.

### Reliability, Idempotency, and Rollback

- **FR-035**: Deployment MUST be idempotent and safe to re-run for a verified published release: deploying the same component tag again MUST produce the same version/artifact outcome, MUST not create duplicate tags or releases, and MUST remain subject to verification and human approval.
- **FR-036**: A failed verification, approval, build, provider deployment, health check, or post-deploy verification MUST fail closed: the workflow fails with a clear non-zero result and leaves the previous deployment serving. Provider-side health/readiness gates MUST prevent unhealthy backend promotion; any post-promotion verification failure MUST trigger restoration of the previously serving version where the provider supports it, with documented manual rollback available otherwise.
- **FR-037**: A rollback MUST redeploy a previously published release through the documented workflow using manual dispatch against `main` with the exact component and tag, applying the same fail-closed verification and human approval, building from that exact immutable tag commit, and never mutating tags or releases.
- **FR-038**: Published releases and component tags MUST be retained immutably; the rollback path MUST NOT depend on expiring CI artifacts or local build output. Provider deployment/version retention and the documented rollback procedure MUST cover both frontend and backend independently.
- **FR-039**: Post-deployment verification MUST be defined and documented for both applications: frontend root/deep-link serving, cache headers, and configured public configuration behavior; backend health response and production CORS behavior. Verification failures MUST follow the failure behavior in FR-036.

### Tooling, Tests, Documentation, and Scope

- **FR-040**: Fail-closed release verification and its component/tag/version/ancestry/dispatch rules MUST be implemented as testable deployment tooling with offline, write-free automated tests covering valid and invalid cases. Deployment verification tests MUST be runnable in CI without network calls or repository writes, and existing CI job names and required checks MUST be preserved.
- **FR-041**: `docs/release-management.md` MUST be updated to document the deployment lifecycle, triggers, verification checks, protected-environment approval, credentials and secrets, health-check contract, SPA fallback, caching, production CORS and exact origin configuration, owner-only settings, verification steps, failure behavior, idempotent redeploy, rollback, and retention.
- **FR-042**: `docs/ci.md` MUST be updated with deployment workflow entries, triggers, job/component separation, environment gates, permissions, concurrency, and the separation between repository automation and owner-only settings.
- **FR-043**: `README.md`, `AGENTS.md`, and affected documentation references MUST be updated so they describe the release-gated deployment process, remove stale claims that no deployment configuration exists, link the deployment documentation and ADR, and state the operational rules contributors and maintainers must follow.
- **FR-044**: A new Architecture Decision Record (`docs/adr/0015-deployment-and-hosting.md`) MUST record the Cloudflare Workers with static assets and Render Blueprint decisions, the health/SPA/caching/CORS policy, the human approval and fail-closed gating model, exact-commit and rollback design, and the rejected alternatives (including Cloudflare Pages, Render dashboard-only configuration, a hosting provider other than Cloudflare/Render, branch-latest deploy hooks, auto-deploy on push, tag-mutating rollback, wildcard CORS, and preview deployments).
- **FR-045**: The constitution and `docs/product-overview.md` MUST be updated to remove hosting and deployment configuration from their deferred lists and record the resolved Cloudflare/Render decision with a reference to ADR 0015, following their governance and versioning rules. The feature MUST explicitly identify these updates rather than leaving them silently contradicted.
- **FR-046**: Documentation MUST clearly separate repository changes from owner-only external settings: Cloudflare and Render accounts/projects/domains, protected GitHub environments and reviewers, production secrets, tag rulesets, branch protection, provider auto-deploy settings, and custom domain/DNS setup. No documentation may claim these external settings are automated by the repository.
- **FR-047**: This feature MUST change only deployment/CI configuration, deployment tooling and tests, `.env.example` and configuration validation strictly needed for deployment, the additive `/api/health` operational endpoint, and documentation/ADRs. It MUST NOT change product features, UI behavior, existing routing or API contracts, database/Prisma, authentication, PWA scope, or add application runtime dependencies.
- **FR-048**: This feature MUST NOT create real tags, releases, deployments, provider resources, or production secrets during implementation. The first production deployment occurs only after a human-authorized published release is approved for deployment.
- **FR-049**: No secret, credential, private key, token, deploy hook, or sensitive environment value may be committed to the repository or printed in logs at any point in implementation or operation.

### Key Entities

- **Published release**: A non-draft, non-prerelease GitHub Release record carrying a component tag, package changelog, and target commit, created only by an authorized release flow.
- **Component tag**: An immutable `frontend-vX.Y.Z` or `backend-vX.Y.Z` Git tag; its resolved commit and package version are the deployment source of truth.
- **Release verification result**: The fail-closed outcome of checking release metadata, tag format, tag-to-release agreement, immutable tag resolution, `main` ancestry, and package version consistency before build.
- **Deployment run**: A single workflow execution started from a qualifying release event or an authorized `main` manual dispatch, scoped to one component.
- **Production environment**: A protected GitHub environment with required human reviewer approval and `main`-only deployment restriction, scoped per component with only that component's provider credentials.
- **Provider deployment**: A Cloudflare Workers version/static-asset deployment or a Render web service deployment targeting the exact verified commit.
- **Health check**: The unauthenticated `GET /api/health` operational endpoint returning `200` JSON `{"status":"ok"}` with `Cache-Control: no-store`, used by Render to gate backend promotion.
- **Production origin configuration**: The owner-managed exact HTTPS frontend origin and backend API base URL; the CORS allowlist accepts only the exact frontend origin.
- **Rollback target**: A previously published, still-immutable component release selected by component and exact tag for redeployment without mutating tags or releases.
- **Owner-only setting**: A Cloudflare, Render, GitHub, or DNS configuration value that lives outside the repository and is documented as a prerequisite, not automated.

## Conflicts and Resolutions

- **Health endpoint versus "no routing/API changes".** The required behaviors demand a defined health-check endpoint and expected success response, while the change-scope constraint prohibits changing routing and API contracts. The repository has no suitable existing endpoint, and using an existing provider-backed route would make health depend on Open-Meteo. Resolution: allow only one additive operational route, `GET /api/health`, with a fixed non-sensitive response; all existing product routes, API contracts, and application behavior remain unchanged. This narrow exception is recorded here and in ADR 0015.
- **Constitution and product overview defer hosting and deployment.** Both documents currently list hosting/deployment configuration among intentionally deferred decisions. Resolution: the hosting decision is now made as Cloudflare for the frontend and Render for the backend, so this feature MUST update both documents to record the resolution and reference ADR 0015, following their governance/versioning rules.
- **Feature 010 deferred deployment.** Feature 010 and its docs state that deployment is an unapproved separate follow-up with unresolved prerequisites. Resolution: this feature resolves those five prerequisites (hosting, health, SPA fallback, CORS/origin, fail-closed verification) and updates the current operational documentation; feature 010 remains the historical release-management specification, and its stated deferral is superseded by this approved follow-up.
- **Automatic release-triggered workflow versus human approval.** The deployment should be connected to published releases, but production changes require human authorization. Resolution: the workflow triggers automatically on `release.published`, then pauses at a protected production environment requiring human reviewer approval before build/promotion; manual dispatch on `main` uses the same gate.
- **Render deploy hook versus exact commit and rollback.** A Render deploy hook triggers deployment of the branch tip and cannot target a specific immutable tag commit or older rollback release. Resolution: use a least-privilege Render API credential to deploy the verified commit (or an equivalent commit-targeted mechanism), disable provider auto-deploy, and document the rejected deploy-hook alternative.
- **Exact production domains not present in the repository.** No verified production domain is recorded in the repository, and hardcoding one would violate configuration discipline and could conflict with owner-managed DNS. Resolution: the specification fixes the exact-origin policy and requires owner-managed HTTPS values to be recorded and configured before first deployment; no literal production domain is invented or committed. CORS allows only the configured exact frontend origin.
- **Scope says deployment/CI/docs only versus required health/config support.** The backend health route and any configuration validation strictly needed for production CORS/configuration cannot be delivered by documentation alone. Resolution: limit application changes to the additive health endpoint and deployment-related configuration validation/examples; do not alter product behavior, existing routes/contracts, database, authentication, or PWA scope, and record the exception in ADR 0015.
- **Existing stale documentation and status claims.** README, AGENTS.md, and current release/CI documentation state that no deployment configuration exists or that deployment is out of scope. Resolution: update them as part of this feature and keep the separation between historical feature specs and current operational docs.
- **Cloudflare Pages versus Workers with static assets.** Both can host a Vite SPA, but the feature requires a single versioned configuration artifact and atomic SPA/cache delivery. Resolution: choose Workers with static assets and `wrangler.jsonc`; record Pages as a rejected alternative.
- **Preview deployments.** Preview deployments would add preview origins, credentials, and CORS complexity outside the stated production-only objective. Resolution: explicitly keep preview deployments and preview origins out of scope.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of deployments originate from either a published, non-draft, non-prerelease Walday component release event or an explicitly authorized manual dispatch against `main`; zero deployments occur from pushes, pull requests, tag pushes, schedules, `develop`, topic branches, non-release events, or non-component tags.
- **SC-002**: Deploying a frontend release changes zero backend artifacts, tags, releases, or provider deployments; deploying a backend release changes zero frontend artifacts, tags, releases, or provider deployments.
- **SC-003**: 100% of invalid verification cases (missing/draft/prerelease release, malformed/non-component tag, tag/release mismatch, version mismatch, non-`main` ancestry, mismatched manual dispatch, shallow/missing tag data, API failure) fail before any build or provider mutation, with zero tag/release changes and the previous deployment still serving.
- **SC-004**: 100% of production deployments require human approval in a protected environment restricted to `main`; zero provider deployments occur before approval, and zero deployments bypass verification or approval.
- **SC-005**: Direct navigation to any client-side route returns the application shell with HTTP `200`; hashed assets return long-lived immutable caching of at least one year; HTML and SPA-fallback responses are served without stale caching.
- **SC-006**: The production frontend bundle uses the configured backend API base URL per environment and contains zero deployment tokens, private keys, or other secret values; no secret is present in the repository, logs, or artifacts.
- **SC-007**: The backend health endpoint returns HTTP `200` with `Content-Type: application/json`, body `{"status":"ok"}`, and `Cache-Control: no-store` without calling external services; Render uses this path and does not promote an unhealthy deployment.
- **SC-008**: Production CORS allows exactly the configured frontend production origin and returns no allow-origin header for every other tested origin, including localhost, preview, and wildcard attempts; startup/config validation rejects invalid or wildcard production origins.
- **SC-009**: A rollback to a previously published release succeeds through documented manual dispatch against `main` with the exact component and tag, rebuilds from the immutable tag commit, and changes zero tags or releases; re-running the same deployment is idempotent and safe.
- **SC-010**: In all tested failure paths (verification, approval, credentials, build, provider deployment, health check, post-deploy verification), the previous deployment remains serving or is restored, and the workflow reports failure without partial promotion or tag mutation.
- **SC-011**: A maintainer completes a frontend deployment, a backend deployment, post-deploy verification, and a rollback using only `docs/release-management.md`, `docs/ci.md`, `README.md`, `AGENTS.md`, and ADR 0015, with zero undocumented steps.
- **SC-012**: Existing application behavior, existing routes and API response contracts, database/Prisma, authentication, and PWA scope remain unchanged except for the additive `/api/health` operational endpoint; existing CI checks and required check names remain intact.

## Assumptions

- The repository owner has Cloudflare and Render accounts and permissions to create the frontend Worker/static-asset project, the Render web service/Blueprint, custom domains, least-privilege deployment credentials, and provider environment configuration.
- The repository owner can configure GitHub protected environments with required reviewers, restrict deployment to `main`, store environment secrets, and keep provider auto-deploy disabled.
- The exact production frontend origin and backend API base URL are chosen and supplied by the owner through protected configuration and documented before first deployment; no literal production domain exists in the repository baseline.
- The existing release management from feature 010 remains in force: published component releases and immutable tags are the only release source of truth, and a human merge of a Release Pull Request authorizes each release.
- Tags and releases remain immutable and protected by existing owner-only tag rulesets; no feature implementation creates real tags, releases, or deployments.
- Cloudflare Workers with static assets supports a versioned Wrangler configuration, SPA fallback, custom headers, and versioned/rollback-capable deployments; Render supports Blueprint service configuration, health check paths, environment variables, and commit-targeted deployment via API.
- Node.js 24 remains pinned in the repository and the existing frontend/backend build and start scripts remain the canonical commands.
- The backend remains stateless with no database, authentication, or persistence in this feature; health checking is a local liveness check and needs no external dependency.
- Only production deployments are in scope; there is no preview deployment channel, staging environment requirement, or preview CORS origin.
- Owner-only settings, provider plans/regions, custom domain DNS configuration, and provider account setup are external prerequisites documented rather than created by repository automation.
- Existing CI checks and workflow names are preserved; deployment verification tooling tests can run offline and write-free as part of CI.

## Out of Scope and Follow-Up

The following are explicitly out of scope for this specification:

- Authentication, user accounts, database/persistence, Prisma, migrations, and server-side user data.
- PWA installation, offline behavior, service workers, and synchronization.
- Product features, UI/UX changes, design changes, existing routing changes, and existing API contract changes.
- Application runtime dependency additions beyond deployment/development tooling needed for verification and provider deployment.
- Any hosting provider other than Cloudflare for the frontend and Render for the backend, or a different Cloudflare product than Workers with static assets.
- Preview deployments, pull-request deployments, staging environments, and preview CORS origins.
- Automated source-branch validation, branch-name validation, tag mutation automation, or automatic promotion of `develop` to `main`.
- Monitoring, logging, observability tooling, error tracking, and performance budgets beyond deployment gates and health checks.
- Creating real releases, tags, deployments, provider resources, custom domains, DNS records, or secrets as part of implementation.
- Modifying feature 010 release tooling beyond documentation references and integration needed by deployment verification.

## Open Decisions for Planning

These are implementation-planning choices, not unresolved product requirements:

- Exact workflow file/script names, dependency-free tooling layout, and placement of fail-closed verification helpers and offline tests, provided all FR verification and test requirements are met.
- Exact pinned versions of Cloudflare and Render deployment actions/CLIs or API endpoints, within the approved least-privilege and exact-commit constraints.
- Exact protected environment names (component-scoped production environments) and exact owner-only secret/variable names, provided the documented names and isolation requirements are met.
- Render service plan, region, workspace, service name, and Cloudflare Worker/account/static-asset routing details, which are owner/provider settings.
- Whether Cloudflare deployment uses an official action or a pinned CLI invocation, provided no runtime dependency is added to either application and secrets stay step-scoped.
- Exact post-deploy smoke-check implementation and provider rollback/restore mechanism, provided failures follow the fail-closed and previous-version-serving requirements.
- Exact documentation structure and wording, provided all required lifecycle, owner-only settings, verification, failure, rollback, caching, SPA, health, and CORS content is covered and the ADR records rejected alternatives.
