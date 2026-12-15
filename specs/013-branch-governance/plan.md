# Implementation Plan: Branch Governance and PR Source-Branch Validation

**Branch**: `013-branch-governance` | **Date**: 2026-12-15 | **Spec**: [./spec.md](./spec.md)

**Input**: Feature specification from `/specs/013-branch-governance/spec.md`

## Summary

Add repository-governance-only branch policy and automatic pull-request source-branch validation without touching application code, deployment, release automation, or existing check names. The design adds one additive, checkout-free, read-only GitHub Actions workflow named `Validate PR Source Branch` that evaluates the pull-request head/base relationship from event context: pull requests targeting `main` pass only from `develop` or the two exact Release Please head branches, pull requests targeting `develop` pass with a notice, and other bases pass with an explicit documented notice. The canonical branch naming policy (`<prefix>/<kebab-case-description>`, allowed prefixes/aliases, slug rules, examples, reserved branches, legacy exemption, and Conventional Commit independence) is documented in `docs/release-management.md`, `docs/ci.md`, `AGENTS.md`, and `README.md` where stale, and Spec Kit's tracked `.specify/extensions/git/git-config.yml` sets `branch_template: "feature/{number}-{slug}"` to align future generated branches while documenting that static templates cannot choose a prefix by change type. Offline, write-free `node:test` tests under `scripts/governance/tests/` execute the extracted workflow decision script for allowed/invalid cases and assert workflow contract properties (triggers, job name, permissions, no checkout/network/writes). A new root `test:governance` script runs in the existing CI `build` job without adding a duplicate status check.

## Technical Context

**Language/Version**: YAML (GitHub Actions workflow), POSIX/Bash shell inline decision step on `ubuntu-latest`, Markdown documentation/YAML config; dependency-free Node.js 24 ESM tests with `node:test` matching `scripts/release/` and `scripts/deploy/`.

**Primary Dependencies**: Existing GitHub Actions runner (`ubuntu-latest`) with built-in Bash and event context only. No marketplace actions, no `actions/checkout`, no `setup-node`, no npm install, no external network access, and no new runtime/development dependencies.

**Storage**: N/A. No persistence; branch policy lives in tracked `.specify/extensions/git/git-config.yml` and documentation.

**Testing**: New offline, write-free `node:test` suite `scripts/governance/tests/source-branch-validation.test.js` run by new root script `npm run test:governance`; asserts allowed and invalid source/base combinations by executing the workflow's extracted inline decision script with controlled `HEAD_REF`/`BASE_REF` env values, plus workflow contract assertions (events, exact job name, `contents: read`, no write permissions, no checkout/network/app-token/PR mutation). Existing `test:release`, `test:deploy`, frontend/backend suites, lint, format check, typecheck, coverage, and build remain unchanged and must pass.

**Target Platform**: GitHub Actions pull-request events; local/CI Node.js 24 for offline contract tests; repository documentation/config.

**Project Type**: Two-package web application repository (`frontend/` + `backend/`) plus root-only CI/governance tooling and documentation; feature introduces no application source change.

**Performance Goals**: Validation check is a single short shell step with no network or checkout; negligible runtime. Tests run fully offline in a few seconds.

**Constraints**: Read-only (`contents: read`), no checkout, no network, no write permissions, no App token, no PR edits/approvals/merges, no untrusted branch interpolation into shell code, no secret echoing, fail closed on empty/unexpected refs, exact case-sensitive branch matching. Existing workflows/checks `build`, `Validate PR title`, and `Release bootstrap check` retain names and behavior; no duplicate source-branch check.

**Scale/Scope**: One new workflow, one config change, documentation updates, and one offline contract test suite. No renames/deletion of existing branches, no branch-protection automation, no application/deployment/release behavior changes.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment |
| --- | --- |
| **I. Clean Code, SOLID, and Simplicity** | PASS. One additive workflow with a single responsibility and a small, explicit decision script; one focused test suite; documentation reuses the existing policy sections rather than introducing new infrastructure. |
| **II. Strict TypeScript and Type Safety** | PASS. No application TypeScript changes. Root test tooling follows the existing dependency-free ESM JavaScript + JSDoc + `node:test` convention (`scripts/release/`, `scripts/deploy/`), not application code. |
| **III. Frontend Architecture: Feature-Sliced Design** | PASS. No frontend files or UI behavior change. |
| **IV. Backend Architecture and Modular Design** | PASS. No backend routes, controllers, services, or persistence change. |
| **V. React Component Design and Reusability** | PASS. No React components change. |
| **VI. Styling, Design Tokens, and Visual Consistency** | PASS. No UI or styling change. |
| **VII. Testing Strategy and Quality Assurance** | PASS. Offline, write-free `node:test` tests cover all allowed/invalid source-branch cases, edge cases (empty/approximate/case-variant refs, other bases), and workflow contract properties; existing test suites remain intact. |
| **VIII. Performance and Resource Efficiency** | PASS. Workflow performs no checkout/network work; test suite is dependency-free and fast. |
| **IX. Scalability, Resilience, and Fault Isolation** | PASS. Validation is independent of release/deploy/application workflows and fails closed; failure cannot affect deployment or product behavior. |
| **X. API Contracts and Independent Deployment** | PASS. No API contract or deployment behavior changes; release-gated deployment remains untouched. |
| **XI. Constants, Hardcoded Values, and Configuration Management** | PASS. Policy values are centralized in the tracked Spec Kit git config and documented once; the workflow uses the documented exact reserved names and base branches inline where self-explanatory for a single-purpose script. |
| **XII. Security and Data Protection** | PASS. Least privilege `contents: read`; untrusted branch values passed via environment variables, never interpolated into shell code or commands; outputs escaped for GitHub workflow commands; no secrets, tokens, checkout, writes, or PR mutations. |
| **XIII. Accessibility and Inclusive Design (a11y)** | PASS. No user-facing interface change. |
| **XIV. Internationalization and Localization (i18n/l10n)** | PASS. No user-facing product text; CI annotations are developer-facing English per convention. |
| **XV. Documentation and Technical Communication** | PASS. Policy, workflow behavior, required-check guidance, and repository-versus-owner-only boundary are documented in `docs/release-management.md`, `docs/ci.md`, `AGENTS.md`, and stale README statements are corrected. |
| **XVI. Automated Quality Gates and Git Hooks** | PASS. New offline `test:governance` runs in the existing CI `build` job; existing script contract and check names are preserved; no hook bypass. |
| **XVII. Frontend Server State and Async UX** | PASS. No frontend state or async surface change. |
| **XVIII. Data Integrity and Persistence with Prisma** | PASS. No persistence change. |
| **XIX. External Integrations and Weather Resilience** | PASS. No weather or external integration change; workflow makes no external calls. |
| **XX. Technology Stack Governance and Dependency Discipline** | PASS. No new dependency, runtime, or technology introduced; uses existing GitHub Actions YAML, Bash, Node `node:test`, and tracked repository config. |

**Scope reconciliation**: `docs/release-management.md` currently states there is no "hotfix branch or release branch" while this feature defines `hotfix/` and `release/` branch-name prefixes. The documentation will clarify that these are branch-name namespaces for new human work, not release channels, release automation branches, or a change to the release/deployment process. The existing `develop`/`main` merge model, Release Please branches, tags, releases, and deployment workflow remain authoritative and unchanged.

**Post-Phase 1 re-check**: PASS. Design artifacts preserve the single additive workflow, checkout/network-free read-only behavior, exact-match fail-closed rules, offline testability, documentation/governance boundary, and no application/release/deployment changes. No unresolved constitutional violations; no Complexity Tracking entries required.

## Project Structure

### Documentation (this feature)

```text
specs/013-branch-governance/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   ├── pr-source-branch-workflow.md
│   └── branch-naming-policy.md
└── tasks.md             # Phase 2 output (/speckit.tasks — not created here)
```

### Source Code (repository root)

```text
.github/workflows/
├── ci.yml                          # Add offline `npm run test:governance` step to existing `build` job (name/behavior preserved)
└── pr-source-branch.yml            # New read-only PR source-branch validation workflow (`Validate PR Source Branch`)

.specify/extensions/git/
└── git-config.yml                  # Set branch_template: "feature/{number}-{slug}"

scripts/governance/
└── tests/
    └── source-branch-validation.test.js   # Offline, write-free behavior + workflow contract tests

package.json                        # Add `test:governance` script (no dependency changes)

docs/
├── release-management.md           # Canonical branch naming policy, source-branch automation, owner-only required-check boundary
└── ci.md                           # Workflow table/section, CI step, required checks, troubleshooting, remove stale "not automated" statements

AGENTS.md                           # Document branch naming policy and `Validate PR Source Branch` source rule/owner-only required check
README.md                           # Update only stale workflow/testing/documentation references
```

**Structure Decision**: Repository-governance overlay on the existing two-package repository (`frontend/` + `backend/`). The workflow is additive under `.github/workflows/`, the policy configuration remains in the tracked Spec Kit git extension config (`.specify/extensions/git/git-config.yml`), and dependency-free `node:test` contract tests live under `scripts/governance/tests/` consistent with `scripts/release/tests/` and `scripts/deploy/tests/`. No application source files are touched.

## Complexity Tracking

No violations requiring justification.
