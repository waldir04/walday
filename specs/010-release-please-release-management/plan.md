# Implementation Plan: Release Management with Release Please

**Branch**: `010-release-please-release-management` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/010-release-please-release-management/spec.md`

## Summary

Adopt Release Please in manifest mode with exactly two independently versioned packages, `frontend/` and `backend/`, producing `frontend-vX.Y.Z` and `backend-vX.Y.Z` component tags, separate Release Pull Requests, and published non-draft releases. A single release workflow runs only on `main` pushes and manual dispatches against `main`, authenticating with a GitHub App installation token. Human merge of each Release Pull Request is the only authorization. A per-package `release-as: 1.0.0` bootstrap pinned in the manifest is guarded by a required read-only pull-request check that fails closed when a pin and its component tag coexist, with a staged per-package cleanup. A single root commitlint configuration drives the local `commit-msg` hook, the pull-request title check, and a shared acceptance test corpus. Deployment is explicitly deferred; the change adds no application code and no runtime dependencies.

## Technical Context

**Language/Version**: Node.js 24 (pinned in `.nvmrc`); release tooling written as dependency-free ESM JavaScript (`.js`, `"type": "module"` at the root).

**Primary Dependencies**: `googleapis/release-please-action@v4` (release automation), `actions/create-github-app-token@v1` (App installation token), `actions/checkout@v4`; root development-only `@commitlint/cli`, `@commitlint/config-conventional`, `@commitlint/core`. Release tooling under `scripts/release/` uses only Node built-ins (`node:fs`, `node:path`, `node:child_process`, `node:test`, `node:assert`). No runtime dependency is added to the root, frontend, or backend.

**Storage**: Repository files only — `release-please-config.json`, `.release-please-manifest.json`, `commitlint.config.js`, per-package `package.json`/`package-lock.json`/`CHANGELOG.md`. No database, no external storage.

**Testing**: `node:test` for release tooling (config/manifest validation, component-tag parsing, bootstrap evaluation, shared conventional-message grammar). Existing Vitest suites remain untouched. New root script `test:release` runs the tooling tests and is wired into the existing `build` CI job.

**Target Platform**: GitHub Actions (ubuntu-latest) and local developer machines on Node.js 24. No hosting or deployment target.

**Project Type**: Repository-level tooling and CI configuration for a two-application monorepo without workspaces.

**Performance Goals**: Bootstrap check completes in seconds on a full-history checkout; release workflow is idempotent and non-cancelling.

**Constraints**: Read-only default workflow permissions; App credentials required and fail-closed; no secrets logged or committed; checks must run on opened, reopened, edited, and synchronized pull-request events; existing CI job names preserved; CI changes additive.

**Scale/Scope**: Two packages, two component-tag prefixes, two new checks, one release workflow, one PR-title workflow, one bootstrap workflow, three new documents plus an ADR and a PR template.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment |
|---|---|
| I. Clean Code, SOLID, and Simplicity | PASS — pure functions per concern (config, manifest, tags, bootstrap), no speculative abstraction; scripts remain single-purpose and reviewable. |
| II. Strict TypeScript and Type Safety | PASS (scoped) — Principle II governs frontend/backend TypeScript; release tooling is Node ESM tooling, not an application project. No application TypeScript settings change. Tooling uses JSDoc typedefs and explicit runtime validation. |
| III. Frontend FSD / IV. Backend Architecture | PASS — no application code touched. |
| V. React Components / VI. Styling / XIII. Accessibility / XIV. i18n | N/A — no UI or user-facing text added. |
| VII. Testing Strategy and Quality Assurance | PASS with justified scope — `node:test` is used for dependency-free release tooling per FR-037; existing Vitest suites and the `build` job are unchanged. Tests are deterministic, offline, and write-free. |
| VIII. Performance / IX. Resilience | PASS — bounded, offline checks; bootstrap check fails closed rather than assuming absence of tags. |
| X. API Contracts and Independent Deployment | PASS — independent release streams reinforce independent deployability; no API change. |
| XI. Constants and Configuration | PASS — package names, tag prefixes, and check names are centralized as named constants in the release tooling. |
| XII. Security and Data Protection | PASS — GitHub App secrets are owner-managed; least-privilege permissions; read-only checks; no secret logging. |
| XV. Documentation and Technical Communication | PASS — `docs/release-management.md`, `docs/ci.md`, ADR 0014, README, AGENTS.md, and PR template. |
| XVI. Automated Quality Gates and Git Hooks | PASS — `commit-msg` hook added; existing `pre-commit`/`pre-push` preserved; `test:release` runs in CI; existing script contract preserved. |
| XVII. Server State / XVIII. Prisma / XIX. Weather | N/A — no application runtime change. |
| XX. Technology Stack Governance and Dependency Discipline | PASS — only development tooling added (`@commitlint/*`), justified below; no runtime dependency; lockfiles committed and updated. |

**Gate result: PASS.** No unjustified violations. One scoped interpretation (node:test and JS tooling vs Principles II/VII) is recorded in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/010-release-please-release-management/
├── plan.md              # This file
├── spec.md              # Feature specification
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── release-please-config.md
│   ├── release-packaged-files.md
│   ├── bootstrap-check.md
│   ├── pr-title-check.md
│   └── release-workflow.md
└── tasks.md             # Phase 2 output (/speckit.tasks — not created here)
```

### Source Code (repository root)

```text
.github/
├── workflows/
│   ├── ci.yml                     # EXISTING — additive: add `npm run test:release`
│   ├── release-please.yml         # NEW — release automation (push main + dispatch main)
│   ├── pr-title.yml               # NEW — required `Validate PR title` check
│   └── release-bootstrap.yml      # NEW — required `Release bootstrap check`
└── pull_request_template.md       # NEW — title, target branch, tests, release notes

.husky/
├── pre-commit                     # EXISTING — unchanged
├── pre-push                       # EXISTING — unchanged
└── commit-msg                     # NEW — `npx commitlint --edit "$1"`

release-please-config.json         # NEW — two packages, component tags, changelog sections, release-as pins
.release-please-manifest.json      # NEW — both packages at 0.0.0
commitlint.config.js               # NEW — extends @commitlint/config-conventional

scripts/release/
├── constants.js                   # package names, tag prefixes, check names
├── config.js                      # release-please-config.json validation
├── manifest.js                    # .release-please-manifest.json validation
├── tags.js                        # component tag parsing
├── messages.js                    # conventional-message corpus + shared lint adapter
├── bootstrap-check.js             # CLI: evaluate PR head revision, fail closed
├── dry-run.js                     # CLI wrapper for the documented dry run
└── tests/
    ├── config.test.js
    ├── manifest.test.js
    ├── tags.test.js
    ├── messages.test.js
    └── bootstrap-check.test.js

docs/
├── release-management.md          # NEW — lifecycle, dry run, checklist, cleanup, troubleshooting
├── ci.md                          # NEW — CI and required-check reference
└── adr/
    └── 0014-release-management.md # NEW — decision and rejected alternatives

README.md                          # UPDATE — describe release process, link docs
AGENTS.md                          # UPDATE — commit/branch/merge/release conventions
```

**Structure Decision**: Repository root hosts release configuration and tooling, matching Release Please manifest mode with the root excluded as a package. Application directories `frontend/` and `backend/` receive only release-managed version/lockfile/changelog files, never new source. New workflows are separate additive files so the existing `build` job name and CI behavior are preserved (FR-049).

## Complexity Tracking

| Deviation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Release tooling is dependency-free ESM JavaScript with `node:test` (Principles II/VII name TypeScript and Vitest) | FR-036/FR-037 require dependency-free Node built-ins and offline, write-free tests; the root is not a TypeScript project and adding a build step would introduce tooling complexity and dependencies. | Adding TypeScript plus a test runner to the root would add runtime-adjacent tooling and dependencies, contradicting FR-036/FR-039 and Principle XX dependency discipline. Application Vitest suites are unaffected. |
| Three additive workflows instead of one | FR-009 restricts the release workflow to `main`; the checks must run on pull-request events, and FR-049 forbids restructuring existing CI. | Merging checks into `ci.yml` would either broaden the release workflow's triggers or alter existing job names, violating FR-009/FR-049. |

## Phase 0 — Research Outcomes

All open planning decisions are resolved in [research.md](./research.md): Release Please action version and manifest options, App-token wiring, tag format, `release-as` bootstrap mechanics, staged cleanup guard, shared commitlint grammar, and check/workflow split.

## Phase 1 — Design Artifacts

- [data-model.md](./data-model.md) — configuration, manifest, tag, and check-result entities and validation rules.
- [contracts/](./contracts/) — release Please config, packaged-file boundaries, bootstrap-check CLI, PR-title check, and release workflow contracts.
- [quickstart.md](./quickstart.md) — runnable validation scenarios (dry run, guard behavior, grammar parity, local tests).

## Post-Design Constitution Re-Check

Re-evaluated after Phase 1: all gates remain PASS. The design adds no application runtime code, keeps default workflow permissions read-only, centralizes constants, preserves existing quality gates, and records the scoped tooling interpretation above. No new violation introduced.
