---
description: "Task list for Release Management with Release Please"
---

# Tasks: Release Management with Release Please

**Input**: Design documents from `/specs/010-release-please-release-management/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: INCLUDED — the specification explicitly requires `node:test` coverage for release tooling and a shared conventional-message corpus (FR-029, FR-037).

**Organization**: Tasks are grouped by user story. This feature is repository tooling and CI configuration only; it changes no application code and adds no runtime dependency (FR-036, FR-046, FR-047).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (US1–US5)
- Every task names an exact file path

## Path Conventions

- Repository root hosts `release-please-config.json`, `.release-please-manifest.json`, `commitlint.config.js`, `scripts/release/`, `.github/`, `docs/`.
- Release tooling is dependency-free Node.js 24 ESM under `scripts/release/` using only Node built-ins (`node:fs`, `node:path`, `node:child_process`, `node:test`, `node:assert`) (FR-036).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Root tooling dependencies and script contract

- [X] T001 Add `@commitlint/cli`, `@commitlint/config-conventional`, and `@commitlint/core` to root `devDependencies` and add root scripts `test:release` (`node --test scripts/release/tests/`), `release:validate` (`node scripts/release/validate.js`), and `release:dry-run` (`node scripts/release/dry-run.js`) in `package.json`; run `npm install` and commit the updated root `package-lock.json` (FR-036, FR-038, FR-039)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared constants, configuration, manifest, validators, tag parsing, and validation CLI that every user story depends on

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T002 [P] Create `scripts/release/constants.js` exporting the named constants `PACKAGES = ['frontend','backend']`, `TAG_PREFIXES = { frontend: 'frontend-v', backend: 'backend-v' }`, the strict-semver regex `^\d+\.\d+\.\d+$`, the component-tag matcher builder `^<component>-v<semver>$`, the check names (`build`, `Validate PR title`, `Release bootstrap check`), and exit codes (0 pass, 1 fail, 2 error) (FR-003, Principle XI)
- [X] T003 [P] Create `release-please-config.json` at the repository root with `$schema`, `separate-pull-requests: true`, `include-component-in-tag: true`, `tag-separator: "-"`, the explicit `changelog-sections` (visible `feat`/`fix`/`perf`; hidden `docs`/`style`/`test`/`build`/`ci`/`chore`/`refactor`), and exactly two `packages` entries `frontend` and `backend` each `release-type: "node"` with `release-as: "1.0.0"`; no root/`.` package, workspace, or linked-versions group (FR-001 through FR-007, FR-016, contracts/release-please-config.md)
- [X] T004 [P] Create `.release-please-manifest.json` at the repository root with `{"frontend":"0.0.0","backend":"0.0.0"}` (FR-016, contracts/release-please-config.md)
- [X] T005 [P] Create root `commitlint.config.js` exporting an ESM config that extends `@commitlint/config-conventional` as the single grammar; no custom or duplicated rules (FR-024)
- [X] T006 Create `scripts/release/config.js` exporting a pure `validateConfig(json)` that enforces C-01–C-06: exactly `frontend`/`backend` package keys, no root package, no workspace/linked-versions, `separate-pull-requests === true`, `include-component-in-tag === true`, `tag-separator === "-"`, changelog-section visibility rules, `release-type === "node"`, and each present `release-as` matching strict `MAJOR.MINOR.PATCH`; returns structured violations (FR-021, contracts/release-please-config.md)
- [X] T007 Create `scripts/release/manifest.js` exporting a pure `validateManifest(json, config)` that requires parseable JSON, keys exactly equal to the configured package set (no missing/extra), and every value a strict semantic version; reports each violation (FR-021, data-model.md)
- [X] T008 Create `scripts/release/tags.js` exporting a pure `parseComponentTag(name)` and `matchComponentTags(tags, component)` that accept only `^<component>-v<semver>$`, reject unexpected prefixes/missing components/invalid semver, and report rejected entries (FR-003, FR-005, data-model.md tag parsing)
- [X] T009 Create `scripts/release/validate.js` CLI that reads `release-please-config.json` and `.release-please-manifest.json`, runs T006/T007 validators, prints each violated invariant to stderr, and exits `0` only on full compliance; performs no network access and writes nothing (contracts/release-please-config.md validation command)
- [X] T010 [P] Create `scripts/release/tests/config.test.js` with `node:test` cases covering the valid shipped config and each C-01–C-06 rejection (root package present, third package, workspace group, wrong booleans/separator, unlisted changelog type rendered, malformed `release-as`) (FR-021, FR-037)
- [X] T011 [P] Create `scripts/release/tests/manifest.test.js` with `node:test` cases for valid manifest, missing key, extra key, and invalid semver value (FR-021, FR-037)
- [X] T012 [P] Create `scripts/release/tests/tags.test.js` with `node:test` cases for valid `frontend-vX.Y.Z`/`backend-vX.Y.Z`, wrong prefix, missing `-v`, and invalid semver; must reject cross-component matches (FR-003, FR-005, FR-037)

**Checkpoint**: Constants, config, manifest, grammar, parsers, and validators ready — user stories can proceed.

---

## Phase 3: User Story 1 - Release the frontend independently (Priority: P1) 🎯 MVP

**Goal**: A human merge of a frontend Release Pull Request creates exactly one `frontend-vX.Y.Z` tag and a published release, touching only frontend artifacts.

**Independent Test**: With a releasable frontend change on a controlled branch, confirm a separate frontend Release Pull Request appears, merging it creates one frontend tag and one published release, and no backend artifact changes.

### Implementation for User Story 1

- [X] T013 [US1] Create `.github/workflows/release-please.yml` with triggers `push` to `main` only and `workflow_dispatch` guarded to `refs/heads/main`, `permissions: contents: read`, a preflight step failing when `RELEASE_PLEASE_APP_ID` or `RELEASE_PLEASE_APP_PRIVATE_KEY` is empty, `actions/create-github-app-token@v1` minting the App token, and `googleapis/release-please-action@v4` with `token`, `target-branch: main`, and repository-root `config-file`/`manifest-file`; `concurrency: { group: release-please-main, cancel-in-progress: false }`; no build/deploy step; never echo credentials (FR-009 through FR-015, contracts/release-workflow.md W-01–W-06)
- [X] T014 [P] [US1] Create `scripts/release/tests/packaging.test.js` asserting that for `frontend` the allowed artifacts are exactly `frontend/package.json`, `frontend/package-lock.json`, `frontend/CHANGELOG.md`, and the frontend manifest entry, and that no `backend/**` path appears in the frontend release scope (FR-002, contracts/release-packaged-files.md P-01)
- [X] T015 [P] [US1] Add frontend release-tag cases to `scripts/release/tests/tags.test.js` proving `frontend-v1.0.0` matches frontend and `backend-v1.0.0` does not, and that a component match requires the matching prefix (FR-003, FR-005)

**Checkpoint**: Frontend release stream is configured and independently verifiable.

---

## Phase 4: User Story 2 - Release the backend independently (Priority: P1)

**Goal**: The same flow produces a `backend-vX.Y.Z` tag and published release, leaving the frontend untouched.

**Independent Test**: Release only the backend on a controlled branch; confirm exactly one backend tag and release, and no frontend version, changelog, tag, or release change.

### Implementation for User Story 2

- [X] T016 [P] [US2] Extend `scripts/release/tests/packaging.test.js` with backend cases asserting the allowed artifacts are exactly `backend/package.json`, `backend/package-lock.json`, `backend/CHANGELOG.md`, and the backend manifest entry, and that no `frontend/**` path appears in the backend release scope (FR-002, contracts/release-packaged-files.md P-01)
- [X] T017 [P] [US2] Add backend release-tag cases to `scripts/release/tests/tags.test.js` proving `backend-v1.0.0` matches backend and `frontend-v1.0.0` does not, and asserting both packages remain independent within the single config (FR-002, FR-003, FR-005)
- [X] T018 [P] [US2] Add a config test to `scripts/release/tests/config.test.js` asserting `separate-pull-requests: true` yields one Release Pull Request per package even when both have releasable changes (FR-004, SC-006)

**Checkpoint**: Both P1 release streams work independently.

---

## Phase 5: User Story 3 - Trust release history from topic pull requests (Priority: P2)

**Goal**: A required `Validate PR title` check and the local `commit-msg` hook share one commitlint grammar, accept breaking forms, and reject invalid titles.

**Independent Test**: Run the shared corpus through both the local and CI channels and confirm identical accept/reject results for every message each channel can carry.

### Implementation for User Story 3

- [X] T019 [P] [US3] Create `.husky/commit-msg` running `npx commitlint --edit "$1"`, marked executable, leaving existing `.husky/pre-commit` and `.husky/pre-push` unchanged (FR-024, FR-025)
- [X] T020 [P] [US3] Create `.github/workflows/pr-title.yml` triggered on `pull_request` types `[opened, reopened, edited, synchronized]`, read-only, that on empty title fails explicitly, on base `develop` pipes the title into `npx commitlint --config commitlint.config.js` and fails with the report, and on any other base emits success with a notice; never edits/approves/merges (FR-026, FR-027, FR-030, contracts/pr-title-check.md T-01–T-05)
- [X] T021 [US3] Create `scripts/release/messages.js` exporting a shared corpus of valid/invalid messages (including `feat(api)!: ...`, `BREAKING CHANGE:` and `BREAKING-CHANGE:` footers, and invalid titles) and a `lintThroughConfig(message, channel)` adapter that invokes `@commitlint/core` with the root `commitlint.config.js` (FR-024, FR-027, FR-029)
- [X] T022 [US3] Create `scripts/release/tests/messages.test.js` asserting the corpus accepts/rejects consistently across the local commit channel and the pull-request-title channel, and that `!` and both footer spellings are accepted wherever the channel supports them (FR-027, FR-029, SC-009)

**Checkpoint**: Grammar parity is enforced locally and in CI.

---

## Phase 6: User Story 4 - Bootstrap the first 1.0.0 releases safely (Priority: P2)

**Goal**: A documented dry run proposes 1.0.0 for both packages without writes, and a required read-only guard fails closed when a pin coexists with its component tag while passing the cleanup revision.

**Independent Test**: Run the dry run on `develop` and confirm both 1.0.0 proposals with zero writes; evaluate a still-pinned revision after the tag exists (fails) and the cleanup revision (passes).

### Implementation for User Story 4

- [X] T023 [P] [US4] Create `scripts/release/dry-run.js` that invokes the pinned `release-please` CLI (`release-pr --dry-run`) against `develop` using a read-capable token read from `GITHUB_TOKEN`/`RELEASE_PLEASE_TOKEN` and never logged, and prints a "no refs were written" summary (FR-017)
- [X] T024 [US4] Create `scripts/release/bootstrap-check.js` CLI accepting `--config`, `--manifest`, `--revision`, validating structure via T006/T007, enumerating tags with `git tag --list`, failing (exit 1) only when a package has an effective `release-as` and a matching component tag, exiting 2 on structural/read failures (fail closed), and printing the JSON result plus a human summary naming package, pin, and tag; read-only, no secrets (FR-019 through FR-022, contracts/bootstrap-check.md B-01–B-06)
- [X] T025 [P] [US4] Create `.github/workflows/release-bootstrap.yml` triggered on `pull_request` types `[opened, reopened, edited, synchronized]`, read-only, checking out the PR head SHA with full tag history, and running `node scripts/release/bootstrap-check.js` with `--revision ${{ github.event.pull_request.head.sha }}` (FR-019, FR-020, contracts/bootstrap-check.md)
- [X] T026 [US4] Create `scripts/release/tests/bootstrap-check.test.js` covering: pin + existing tag → exit 1; pin removed + tag → exit 0; pin + no tag → exit 0; malformed config / missing manifest / mismatched keys → exit 2; unavailable tag list or shallow history → exit 2 (quickstart.md §2, FR-021, FR-022)

**Checkpoint**: Bootstrap guard and dry run behave per contract.

---

## Phase 7: User Story 5 - Operate the release process from documentation (Priority: P3)

**Goal**: A maintainer executes dry run, first releases, staged cleanup, and routine release using only the documentation, with owner-only settings clearly separated.

**Independent Test**: Have a maintainer perform a scripted release walkthrough using only the documentation and report any undocumented step.

### Implementation for User Story 5

- [X] T027 [P] [US5] Create `docs/release-management.md` covering release units, lifecycle, dry run, first-release checklist, staged per-package bootstrap cleanup (FR-018), routine independent release, version/tag verification, failure behavior, troubleshooting, the back-merge recommendation (FR-034), the merge policy (FR-031), the two Release Please head branches as the only `main`-targeting exception (FR-032), and the separate owner-only settings checklist (FR-043, FR-044) (FR-040, FR-045)
- [X] T028 [P] [US5] Create `docs/ci.md` as the CI and required-check reference documenting `build`, `Validate PR title` (develop-only with notice elsewhere), and `Release bootstrap check`, their trigger events, and that existing job names are preserved (FR-042, FR-049)
- [X] T029 [P] [US5] Create `docs/adr/0014-release-management.md` recording the two independent packages, component tags, separate Release Pull Requests, human-merge authorization, GitHub App authentication, root exclusion, single commit grammar, bootstrap and staged cleanup, branch/merge policy, deployment deferral, and rejected alternatives (FR-041)
- [X] T030 [P] [US5] Update `README.md` to describe the release process and link to `docs/release-management.md` and `docs/ci.md`, removing the stale "no release process exists" statement while staying accurate about which releases have occurred (FR-042)
- [X] T031 [P] [US5] Update `AGENTS.md` with the commit, branch, squash/merge-commit, Release Pull Request, and release conventions contributors must follow (FR-042)
- [X] T032 [P] [US5] Create `.github/pull_request_template.md` with the Conventional Commit title convention (including `!` for breaking changes), target-branch expectation, test expectations, and a Release Pull Request note (FR-028, FR-042)

**Checkpoint**: The process is fully documented and externally separated from repository changes.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: CI wiring, full validation, and secret hygiene

- [X] T033 Add an additive `npm run test:release` step to the existing `build` job in `.github/workflows/ci.yml` without renaming the job or altering existing steps (FR-038, FR-049, SC-011)
- [X] T034 Run `npm run test:release`, `npm run release:validate`, `npm run lint`, and `npm run format:check`; fix all failures so the release tooling and validators pass cleanly (FR-037, SC-011)
- [X] T035 Validate against `quickstart.md`: config/manifest validation, bootstrap unit cases, grammar parity, and (where a token is available) the dry run; confirm no branch, pull request, tag, or release is written (FR-017, SC-001, SC-009)
- [X] T036 Review `release-please-config.json`, `.release-please-manifest.json`, `commitlint.config.js`, `.github/workflows/*.yml`, and `scripts/release/**` to confirm no secret, token, private key, or credential is committed or logged, and that the root stays private at `0.0.0` with no root changelog/tag/release wiring (FR-007, FR-050, SC-007, SC-010)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately.
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories.
- **User Stories (Phase 3+)**: All depend on Foundational completion. US1 and US2 share the config/workflow foundation; US3, US4, US5 are independent of US1/US2 behavior but require Foundational.
- **Polish (Phase 8)**: Depends on all desired user stories.

### User Story Dependencies

- **US1 (P1)**: After Foundational. Delivers the release workflow consumed conceptually by US2.
- **US2 (P1)**: After Foundational; task T016–T018 extend existing test files, so run after T014/T015/T010 edits to avoid file conflicts.
- **US3 (P2)**: After Foundational (needs root `commitlint.config.js`). Independent of US1/US2.
- **US4 (P2)**: After Foundational (needs config, manifest, tag parsing). Independent of US1/US2/US3.
- **US5 (P3)**: After the behavior it documents (US1–US4) is defined.

### Within Each User Story

- Modules before their tests; tests before marking the story complete.
- Workflow files before their reference documentation.
- Cleanup simulation tests must fail on the pinned revision and pass on the cleanup revision.

### Parallel Opportunities

- Phase 1: T001 alone.
- Phase 2: T002–T005 in parallel; then T006–T009; then T010–T012 in parallel.
- US1: T014 and T015 in parallel after T013.
- US2: T016, T017, T018 in parallel after their US1 counterparts.
- US3: T019 and T020 in parallel; T021 then T022.
- US4: T023 and T025 in parallel; T024 then T026.
- US5: T027–T032 fully parallel once US1–US4 behavior is fixed.

---

## Parallel Example: Foundational

```bash
# Author shared files together:
Task: "Create scripts/release/constants.js"
Task: "Create release-please-config.json"
Task: "Create .release-please-manifest.json"
Task: "Create commitlint.config.js"
```

## Parallel Example: User Story 4

```bash
Task: "Create scripts/release/dry-run.js"
Task: "Create .github/workflows/release-bootstrap.yml"
```

## Parallel Example: User Story 5

```bash
Task: "Create docs/release-management.md"
Task: "Create docs/ci.md"
Task: "Create docs/adr/0014-release-management.md"
Task: "Update README.md"
Task: "Update AGENTS.md"
Task: "Create .github/pull_request_template.md"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories).
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: confirm the frontend release stream and independence test pass.
5. Proceed to US2, then US3/US4 (required checks), then US5 docs, then Polish.

### Incremental Delivery

1. Setup + Foundational → shared config, manifest, grammar, validators ready.
2. US1 → frontend Release Pull Request, tag, and published release (MVP).
3. US2 → backend parity and independence.
4. US3 → PR title check and local hook parity.
5. US4 → dry run and fail-closed bootstrap guard.
6. US5 → operator documentation and external-settings separation.
7. Polish → CI wiring and end-to-end validation.

---

## Notes

- [P] tasks touch different files with no incomplete dependencies.
- This feature adds no application code, routing, API, or runtime dependency (FR-046, FR-047).
- Do not create real tags, releases, pull requests, or deployments (FR-048, FR-035).
- Commit after each task or logical group; verify tests fail before implementing them.
