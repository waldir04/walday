# Implementation Plan: Release-Gated Deployment and Hosting

**Branch**: `011-release-gated-deployment` | **Date**: 2026-12-14 | **Spec**: [../spec.md](./spec.md)

**Input**: Feature specification from `/specs/011-release-gated-deployment/spec.md`

## Summary

Add production hosting and release-gated, fail-closed deployment for Walday's two independent packages: the Vite/React frontend on Cloudflare Workers with static assets and the Express backend on a Render Web Service declared by a Blueprint. Deployments trigger only from a published component release or an explicit `main`-only manual dispatch, verify the immutable release tag/commit/ancestry/package versions before any build or provider call, wait for a human reviewer in a component-scoped protected GitHub production environment, build from the exact tag commit, deploy only the matching component with step-scoped least-privilege credentials, and verify the deployed result. The only additive application surface is an unauthenticated `GET /api/health` endpoint plus production-strict environment/CORS validation and production frontend build-time `VITE_API_BASE_URL` validation. Repository tooling adds dependency-free Node.js verification and smoke-check scripts with offline tests, versioned Cloudflare/Render configuration, workflow contracts, documentation, ADR 0015, and the constitution/product-overview hosting-decision updates.

## Technical Context

**Language/Version**: TypeScript 5 for frontend/backend application code; Node.js 24 (`.nvmrc`) for runtime, CI, and dependency-free ESM tooling (`scripts/deploy/*.js` with JSDoc, matching existing `scripts/release/` style and `node:test`); GitHub Actions YAML; JSON/JSONC/YAML hosting configuration.

**Primary Dependencies**: Existing frontend (React 19, Vite, Zod, TanStack Query) and backend (Express 5, Zod); existing GitHub Actions (`actions/checkout`, `actions/setup-node`); Cloudflare Wrangler (pinned CLI/action, not an application runtime dependency); Render Blueprint and commit-targeted Render API. No new application runtime dependencies.

**Storage**: N/A. The backend is stateless (no database, auth, or persistence); deployment has no persistence beyond Git tags/releases and provider deployment history.

**Testing**: Existing Vitest suites for frontend/backend; new dependency-free `node:test` suites under `scripts/deploy/tests/` for release verification, smoke-check rules, and repository workflow/config contracts, runnable offline and write-free in CI via a new `test:deploy` root script; existing `test:release` preserved.

**Target Platform**: Cloudflare Workers with static assets (frontend SPA), Render Web Service on Node.js 24 (backend), GitHub Actions deployment workflow with protected GitHub production environments.

**Project Type**: Web application split (`frontend/` + `backend/`) with repository-root CI/deployment tooling and documentation.

**Performance Goals**: No new product performance targets; existing frontend/backend performance budgets unchanged. `GET /api/health` performs no external/provider calls and responds with a fixed tiny JSON body; deployment verification/smoke scripts use bounded timeouts and fail closed.

**Constraints**: Fail-closed release verification before build/provider calls; exact immutable tag-commit builds; protected component-scoped production environments with human approval and `main`-only restriction; least-privilege credentials isolated per component; no secrets in repository, logs, build artifacts, or browser bundles; no preview deployments; no tag/release mutation; no changes to existing product routes/contracts beyond additive `/api/health`; existing CI job name `build` and required checks preserved.

**Scale/Scope**: One production environment per component; no staging/preview environments. Scope is deployment workflow and tooling, Cloudflare/Render configuration, health endpoint, deployment-related env validation/examples, tests, ADR/docs, and constitution/product-overview governance updates.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment |
| --- | --- |
| **I. Clean Code, SOLID, and Simplicity** | PASS. Verification and smoke checks are pure, single-purpose modules with thin CLIs; the health endpoint stays a small route/controller with no speculative abstraction. Workflow jobs are separated by component and responsibility. |
| **II. Strict TypeScript and Type Safety** | PASS. Frontend/backend changes remain strict TypeScript with Zod boundary validation. Deployment tooling is root repository tooling in the existing dependency-free ESM JS + JSDoc + `node:test` pattern (same as `scripts/release/`), not application code; runtime inputs are validated/narrowed. |
| **III. Frontend Architecture: Feature-Sliced Design** | PASS. Changes stay in `frontend/src/shared/config/env.ts` and build/hosting config; no FSD layer dependency or UI behavior changes. |
| **IV. Backend Architecture and Modular Design** | PASS. `GET /api/health` follows `routes → controllers` in the existing Express app; request input is validated with strict Zod schemas even though the endpoint takes no input. Configuration stays centralized and validated at startup; CORS remains an explicit per-environment allowlist. |
| **VII. Testing Strategy and Quality Assurance** | PASS. Backend/frontend config, health, and CORS behavior have Vitest tests; deployment verification, smoke rules, and workflow/config invariants have offline write-free `node:test` tests. Coverage thresholds remain intact. |
| **IX. Scalability, Resilience, and Fault Isolation** | PASS. Health is independent of Open-Meteo/weather providers; provider failures fail closed without promoting bad deployments; deployment paths are component-isolated. |
| **X. API Contracts and Independent Deployment** | PASS. Frontend and backend deploy independently with component-scoped jobs/environments/concurrency; the additive health contract is documented; CORS remains explicit; SPA/cache headers follow documented policy; existing API contracts are unchanged. |
| **XI. Constants, Hardcoded Values, and Configuration Management** | PASS. Environment validation remains in dedicated typed config modules; production origins/URLs/credentials are owner-managed values, never committed; `.env.example` files document all variables; deployment tooling shares named constants. |
| **XII. Security and Data Protection** | PASS. Least-privilege provider credentials are stored only in protected environment secrets, never passed to frontend builds or unrelated jobs; HTTPS production origins; no wildcard CORS; no secret logging/artifacts; read-only workflow permissions. |
| **XV. Documentation and Technical Communication** | PASS. ADR 0015, release/CI docs, README, AGENTS.md, constitution, and product overview are updated. |
| **XVI. Automated Quality Gates and Git Hooks** | PASS. Existing CI job `build`/required checks are preserved; deployment tests run offline in CI; all quality scripts remain passing. |
| **XIX. External Integrations and Weather Resilience** | PASS. Health endpoint performs no weather-provider call; weather-provider outage cannot affect health checks or deployment promotion. |
| **XX. Technology Stack Governance and Dependency Discipline** | PASS. No new application runtime dependencies. Hosting (Cloudflare/Render) is resolved through the Spec Kit workflow and recorded in ADR 0015 with constitution (MINOR amendment) and product-overview updates. |

**Scope exception**: the additive `GET /api/health` operational route is the single approved exception to the "no routing/API contract changes" scope constraint, recorded in the specification's Conflicts and Resolutions and in ADR 0015. No other product behavior changes.

**Post-Phase 1 re-check**: PASS. The design keeps verification pure/testable, component isolation, fail-closed behavior, explicit configuration validation, and minimal additive application surface. No unresolved constitutional violations; no Complexity Tracking entries required.

## Project Structure

### Documentation (this feature)

```text
specs/011-release-gated-deployment/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   ├── deployment-workflow.md
│   ├── release-verification.md
│   ├── http-deployment-contracts.md
│   └── provider-hosting-config.md
└── tasks.md             # Phase 2 output (/speckit.tasks — not created here)
```

### Source Code (repository root)

```text
.github/workflows/
├── ci.yml                        # Preserve `build` job; add offline `test:deploy` step
└── deploy.yml                    # New release-gated per-component deployment workflow

render.yaml                       # Render Blueprint for backend web service

frontend/
├── wrangler.jsonc                # Cloudflare Workers static-assets config
├── public/_headers               # Cache headers for hashed assets and HTML
├── vite.config.ts                # Production build fail-closed env validation
├── .env.example                  # Documented public env contract
├── src/shared/config/env.ts      # Validated runtime env + production-strict schema
└── tests/env.test.ts             # Production/dev/test validation tests

backend/
├── .env.example                  # Documented runtime env contract
├── src/config/env.ts             # NODE_ENV=production strict CORS/config validation
├── src/routes/healthRoutes.ts    # Additive GET /api/health route
├── src/controllers/healthController.ts
├── src/app.ts                    # Mount health route
└── tests/
    ├── config.test.ts            # Production origin/trust-proxy validation tests
    ├── health-route.test.ts      # Contract/no-external-call tests
    └── security.test.ts          # Production CORS/header tests

scripts/deploy/
├── constants.js                  # Shared component/env/path/timeout constants
├── verify-release.js             # Pure verification core + CLI
├── smoke-check.js                # Pure smoke-check rules + CLI
├── render-deploy.js              # Commit-targeted Render API helper + rollback
└── tests/
    ├── verify-release.test.js
    ├── smoke-check.test.js
    └── deployment-contract.test.js

scripts/release/                  # Unchanged; component tag parser/constants reused

docs/
├── adr/0015-deployment-and-hosting.md
├── release-management.md         # Deployment lifecycle/runbook/owner settings
├── ci.md                         # Deploy workflow reference
└── product-overview.md           # Remove hosting deferral; record decision

README.md
AGENTS.md
package.json                      # Add `test:deploy` script
.specify/memory/constitution.md   # Remove hosting deferral; record decision; MINOR bump
```

**Structure Decision**: Web application (`frontend/` + `backend/`) with root-only deployment tooling and configuration, consistent with the existing non-workspace two-package repository. Hosting configuration lives with each application (`frontend/wrangler.jsonc`, `frontend/public/_headers`) and at the repository root (`render.yaml`). Deployment verification/smoke logic lives under `scripts/deploy/` as dependency-free ESM modules so tests run offline with `node:test`; application code changes are limited to `frontend/src/shared/config/env.ts`/`vite.config.ts`, `backend/src/config/env.ts`, and the additive health route/controller.

## Complexity Tracking

No violations requiring justification.
