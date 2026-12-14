# Phase 1 Data Model: Release-Gated Deployment and Hosting

This feature adds no database, persistence, or product domain entities. The models below are configuration/workflow contracts and transient verification/deployment records. All repository configuration values are non-secret; credentials and production origins live only in protected external configuration.

## 1. Component and tag

- **Component**: literal union `'frontend' | 'backend'`.
- **ComponentTag**:
  - `component`: `Component`
  - `version`: strict `MAJOR.MINOR.PATCH` (no prerelease/build metadata)
  - `name`: `${component}-v${version}` (from existing `scripts/release/constants.js`/`tags.js`)
- **Validation**:
  - Tag must match `^frontend-v\d+\.\d+\.\d+$` or `^backend-v\d+\.\d+\.\d+$`; anything else is non-component/invalid.
  - Component and tag prefix must agree; tag version must be parseable strict semver.
  - A component tag is immutable once published; this feature never creates, moves, deletes, recreates, or force-pushes it.

## 2. Published release record

Fields consumed from GitHub Releases API (read-only):

| Field | Meaning | Validation |
| --- | --- | --- |
| `tag_name` | Release tag | Must equal verified component tag exactly. |
| `draft` | Draft flag | Must be `false`. |
| `prerelease` | Prerelease flag | Must be `false`. |
| presence/published state | Published release record exists | Missing/unreadable/published=false fails closed. |
| `target_commitish` (informational) | Release target | Must not contradict tag resolution; tag resolution/commit is authoritative. |

## 3. Verification input facts

Supplied to the pure verification core (collected by CLI from Git + GitHub API):

- `event`: `release-published` or `workflow-dispatch`
- `ref`: event ref/dispatch ref (`refs/heads/main` required for dispatch; release tag ref for release event)
- `dispatch`: `{ component?, tag? }` (required for manual dispatch)
- `tag`: candidate component tag (from release event or dispatch)
- `repository`: `{ isShallow, originMainAvailable }`
- `tagResolution`: `{ exists, matchCount, refObjectType?, commitSha }`
- `ancestry`: `{ isAncestorOfMain }`
- `release`: GitHub release record or missing/error
- `package`: `{ packageJsonVersion, packageLockVersion }` read from the tag commit (`frontend/package.json` + root version and `packages[""].version` in `frontend/package-lock.json`; equivalent backend paths)
- `readErrors`: any Git/API/file read failure encountered

## 4. Release verification result

Discriminated result returned by pure core/CLI:

```text
ReleaseVerificationResult =
  | { valid: true, component: Component, tag: string, version: string, commit: string, failures: [] }
  | { valid: false, component: Component | null, failures: VerificationFailure[] }
```

- `VerificationFailure`: `{ code: string, message: string }` with stable machine-readable codes covering:
  - invalid trigger/ref;
  - dispatch input missing/mismatched component-tag;
  - malformed/non-component tag;
  - shallow repository/missing `origin/main`/missing or ambiguous tag;
  - release missing/draft/prerelease/tag mismatch/API failure;
  - tag commit not ancestor of `origin/main`;
  - package.json or package-lock.json version mismatch with tag version;
  - unreadable package files / Git or GitHub read error.
- Validation rules:
  - Any failure ⇒ `valid: false` ⇒ CLI non-zero (`1` failure, `2` read/error) ⇒ no build, approval, or provider call.
  - Success requires every check simultaneously; missing data never defaults to pass.
  - CLI produces no writes and mutates no tag/release.

## 5. Deployment trigger and run

**DeploymentTrigger**:
- `release`: GitHub `release` event type `published` carrying a valid component release tag.
- `workflow_dispatch`: ref exactly `refs/heads/main`, explicit `component` input (`frontend|backend`), explicit exact `tag` input.

Forbidden triggers: pushes, pull requests, tag pushes, schedules, `develop`, topic branches, non-`main` dispatch, other events, non-component tags.

**DeploymentRun** (one workflow execution scoped to one component):

| Field | Description |
| --- | --- |
| `component` | Verified component (`frontend` or `backend`). |
| `tag` / `version` / `commit` | Verified immutable release identity; `commit` is the exact checkout/build target. |
| `trigger` | `release` or `workflow_dispatch` (redeploy/rollback). |
| `environment` | `production-frontend` or `production-backend` (protected GitHub environment). |
| `concurrencyGroup` | `deploy-frontend-production` or `deploy-backend-production`, `cancel-in-progress: false`. |
| `permissions` | `contents: read` only; no release/tag/PR write. |

**State transitions**:

```text
triggered -> verifying -> (failed [closed: stop])
                       -> verified -> awaiting human approval
                                     -> rejected/timeout/restricted [stop, no mutation]
                                     -> approved -> building
                                                  -> build failed [stop]
                                                  -> provider deploying
                                                     -> failed/health-gated out [previous serving]
                                                     -> promoted -> post-deploy smoke
                                                                    -> pass [done]
                                                                    -> fail [restore previous if supported; fail job; manual rollback documented]
```

Re-running the same tag repeats the same states with the same approval/verification gates and produces the same commit-derived artifact; no tags/releases are created or mutated.

## 6. Protected production environments and credentials

| Environment | Job | Credentials/secrets (protected secrets) | Non-secret protected variables | Forbidden access |
| --- | --- | --- | --- | --- |
| `production-frontend` | `deploy-frontend` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `VITE_API_BASE_URL` (public HTTPS API base), `PRODUCTION_FRONTEND_ORIGIN` (for smoke checks) | Render credentials/backend env; any secret passed to Vite build. |
| `production-backend` | `deploy-backend` | `RENDER_API_KEY` (+ `RENDER_SERVICE_ID` as protected variable), `GITHUB_TOKEN` only read-only for verification job | `PRODUCTION_BACKEND_URL`, `PRODUCTION_FRONTEND_ORIGIN` (smoke checks) | Cloudflare credentials/frontend env. |

- Approval: each environment has required human reviewer(s) and deployment restricted to `main`; configured by owner outside the repository. No auto-approval/bypass.
- Credentials are least-privilege: Cloudflare token scoped to frontend account/Worker deployment; Render credential scoped to the backend service deployment. Missing/invalid credentials fail before provider mutation.
- Secret values: never committed, echoed, logged, or written to artifacts; step-scoped env only; masked where available.

## 7. Hosting configuration models (non-secret, repository-versioned)

**Cloudflare frontend config (`frontend/wrangler.jsonc`)**:
- Worker/static-asset project; `assets.directory: "./dist"`; `assets.not_found_handling: "single-page-application"`.
- No secrets; account/name placeholders or owner-provided identifiers per docs.

**Cloudflare header policy (`frontend/public/_headers`)**:
- `/assets/*` → `Cache-Control: public, max-age=31536000, immutable`.
- `/*` (HTML entry and SPA fallback) → `Cache-Control: no-cache, must-revalidate` (no stale caching).

**Render Blueprint (`render.yaml`)**:
- Exactly one backend `web` service; `rootDir: backend`, `runtime: node`, Node 24 from repository pin, existing build/start scripts, `healthCheckPath: /api/health`, auto-deploy disabled.
- Non-secret env: `NODE_ENV=production`, `TRUST_PROXY=true`; owner-provided non-synced `CORS_ALLOWED_ORIGINS` (single exact HTTPS frontend origin); no committed secrets.

**Production origin configuration**:
- `CORS_ALLOWED_ORIGINS`: exactly one exact HTTPS frontend origin in production; validated at backend startup.
- `VITE_API_BASE_URL`: valid absolute HTTPS backend API base URL for production frontend builds; validated at frontend build and runtime.
- No literal production domain is a repository constant.

## 8. HTTP contracts

### Backend health (`GET /api/health`)

| Property | Contract |
| --- | --- |
| Auth | None |
| Response status | `200` |
| `Content-Type` | `application/json` |
| Body | `{"status":"ok"}` |
| `Cache-Control` | `no-store` |
| External calls | None (no Open-Meteo/DB/auth/secret disclosure) |
| Invalid input | Strict Zod validation; stable error envelope if rejected |

### Backend CORS (production)

- Allowed origin: exactly the single configured HTTPS frontend origin.
- Matching origin: `Access-Control-Allow-Origin: <origin>`, `Vary: Origin`.
- Unknown/localhost/preview/wildcard origin: no `Access-Control-Allow-Origin`, `Vary: Origin` still present.
- Methods: `GET, OPTIONS`; headers: `Accept, Content-Type`.

### Frontend delivery

- SPA fallback: direct navigation to any client-side route serves `index.html` with `200` HTTP; existing files/hashed assets served directly.
- Cache: hashed assets `public, max-age=31536000, immutable` (≥1 year); HTML entry and SPA fallback `no-cache`/revalidation.
- Public config: only `VITE_*` public values reach build/browser; production build fails closed when `VITE_API_BASE_URL` missing/invalid/non-HTTPS.

## 9. Provider deployment and rollback records

- **Provider deployment target**: Cloudflare Worker static-asset version/deployment for frontend; Render deploy record for backend, both targeting verified commit SHA.
- **Previous serving record**: Cloudflare current deployment/version and Render active deploy ID captured before mutation (kept in workflow runtime only, not artifacts/logs).
- **Post-deploy smoke result**: `{ pass: boolean, checks: Array<{ name, pass, detail? }> }` covering frontend root/deep-link/cache/public-config and backend health/CORS.
- **Rollback target**: any previously published component tag still reachable from `main`; dispatched on `main` with exact component/tag, verified and approved like a release, built from that immutable tag commit; tags/releases unchanged. Provider-side restoration on smoke failure uses captured previous serving record where supported; otherwise documented manual rollback.

## 10. Environment configuration variables

**Frontend (`.env.example`)**:
- `VITE_API_BASE_URL` — optional in development/test; required absolute HTTPS in production build/runtime (document only public values; no secrets).

**Backend (`.env.example`)**:
- Existing variables retained (`PORT`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, Open-Meteo endpoints, timeouts/cache TTLs, rate limits) plus documented `NODE_ENV` values and production rules.
- Production: `NODE_ENV=production`, single exact HTTPS `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY=true`, no secrets in example.
