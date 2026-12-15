---
description: "Task list for branch governance and PR source-branch validation"
---

# Tasks: Branch Governance and PR Source-Branch Validation

**Input**: Design documents from `/specs/013-branch-governance/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: Required by FR-013. This feature explicitly requires offline, write-free tests covering allowed/invalid source-branch combinations and the workflow contract; test tasks are included below.

**Organization**: Tasks are grouped by user story so each story can be implemented and verified independently. This is a repository-governance-only feature; no application, deployment, or release source changes are permitted.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- Repository root: `.github/workflows/`, `.specify/extensions/git/`, `scripts/governance/tests/`, `docs/`, `package.json`, `AGENTS.md`, `README.md`
- No files under `frontend/` or `backend/` are modified.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Enable the offline governance test runner and test directory.

- [x] T001 Add `"test:governance": "node --test scripts/governance/tests/*.test.js"` to `scripts` in root `package.json` and create the `scripts/governance/tests/` directory; do not add or change any dependencies.

**Checkpoint**: `npm run test:governance` script exists for the test suite.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: No additional foundational tasks are required. This feature is additive and has no shared database, application, or runtime infrastructure.

**Checkpoint**: Foundation ready - user story implementation can begin after T001.

---

## Phase 3: User Story 1 - Automated PR source-branch validation (Priority: P1) 🎯 MVP

**Goal**: Add the read-only `Validate PR Source Branch` workflow that fails pull requests targeting `main` unless the head is `develop` or one of the two exact Release Please head branches, passes `develop` with a notice, and passes any other/empty base with an explicit notice, plus offline tests of the real decision script and workflow contract.

**Independent Test**: Run `npm run test:governance` (after T001-T004) and, per quickstart §2, extract the workflow decision script and run it with controlled `HEAD_REF`/`BASE_REF` values to observe pass/fail outcomes and notices.

### Implementation for User Story 1

- [x] T002 [US1] Create `.github/workflows/pr-source-branch.yml` as a new additive workflow with: top-level `name: Validate PR Source Branch`; trigger `on: pull_request: types: [opened, reopened, edited, synchronize]` only (no `push`, `release`, `workflow_dispatch`, `schedule`, tag, or other events); top-level and only permission `contents: read`; exactly one job whose `name` is exactly `Validate PR Source Branch` on `ubuntu-latest`; one inline Bash step with no `actions/checkout`, `setup-node`, marketplace actions, `node`, npm install, network commands, App tokens, secrets, or PR mutations. Pass `HEAD_REF: ${{ github.head_ref }}` and `BASE_REF: ${{ github.base_ref }}` through `env:` only (no direct expression interpolation into `run:` text). Implement the exact case-sensitive full-name matrix (no normalization): if `BASE_REF` is `main`, exit 0 only for `HEAD_REF` exactly `develop`, `release-please--branches--main--components--frontend`, or `release-please--branches--main--components--backend`, otherwise emit `::error::` naming the invalid source and target relationship and exit non-zero (including empty/unexpected head); if `BASE_REF` is `develop`, emit `::notice::` that the source restriction applies to pull requests targeting `main` and exit 0; for any other/empty base, emit an explicit `::notice::` that the restriction applies to `main` and exit 0. Escape workflow-command data for untrusted values exactly `%` → `%25`, CR → `%0D`, LF → `%0A`, and print branch values only via quoted `printf` as data (never evaluated as shell code or secrets). Do not add a duplicate check name.
- [x] T003 [US1] Create `scripts/governance/tests/source-branch-validation.test.js` using dependency-free Node 24 ESM, `node:test`, `node:assert/strict`, `node:child_process`, and `node:fs` matching `scripts/release/tests/` and `scripts/deploy/tests/`. Parse `.github/workflows/pr-source-branch.yml`, extract the validation step's `run:` script, and execute it offline with `bash` and controlled `HEAD_REF`/`BASE_REF` env values. Assert: `main` + each of the three allowed head values exits 0; `main` + disallowed topic head, empty head, case variant `Develop`, whitespace-like variant, prefix/suffix variations of both Release Please names, and fork/other names exits non-zero with an `::error::` annotation naming both head and base; `develop` + any head (including names invalid for `main`) exits 0 with a notice mentioning `main`; other base (e.g. `release/x`) and empty base exit 0 with an explicit notice mentioning `main`; branch values containing shell metacharacters, `$()`, backticks, `%`, CR/LF, or token-like strings are treated literally, do not execute commands, produce escaped workflow-command output (`%` → `%25`, CR → `%0D`, LF → `%0A`), and leak no secrets. The test must perform no file writes and no network calls.
- [x] T004 [US1] Extend `scripts/governance/tests/source-branch-validation.test.js` with static workflow-contract assertions against `.github/workflows/pr-source-branch.yml`: workflow `name: Validate PR Source Branch`; only `pull_request` trigger with exact types `[opened, reopened, edited, synchronize]`; top-level `permissions:` only `contents: read`; exactly one job named exactly `Validate PR Source Branch`; absence of `actions/checkout`, `setup-node`, other marketplace actions, `curl`, `wget`, `gh `, `npm `, wrangler, write permissions (`contents: write`, `pull-requests: write`, `issues: write`, `id-token: write`, `packages: write`), App-token actions, secret usage, PR mutation commands (`gh pr merge/approve/edit`), and direct `${{ github.head_ref }}`/`${{ github.base_ref }}` interpolation in `run:` lines (env-only). Assert no duplicate source-branch job/check name is introduced and no existing check names are defined in this workflow.
- [x] T005 [US1] Run `npm run test:governance` from the repository root and fix any failures in `.github/workflows/pr-source-branch.yml` or `scripts/governance/tests/source-branch-validation.test.js` until all behavior and contract assertions pass offline without writes.

**Checkpoint**: `Validate PR Source Branch` workflow and its offline behavior/contract tests are complete and independently runnable.

---

## Phase 4: User Story 2 - Branch naming convention for new work (Priority: P2)

**Goal**: Establish a single canonical, documented branch naming policy and align Spec Kit's tracked branch template with the canonical `feature/` prefix.

**Independent Test**: Review `.specify/extensions/git/git-config.yml`, `docs/release-management.md`, and `AGENTS.md` and confirm every prefix, alias, slug restriction, example, reserved branch, legacy exemption, Conventional Commit rule, and Spec Kit template limitation is present and consistent.

### Implementation for User Story 2

- [x] T006 [P] [US2] Update `.specify/extensions/git/git-config.yml` to set `branch_template: "feature/{number}-{slug}"` while keeping `branch_numbering: sequential` and `branch_prefix: ""`. Update the config comments to document supported tokens `{author}`, `{app}`, `{number}`, `{slug}`, the extension template constraints (must include `{number}`; `{slug}` must not appear before `{number}`; final path segment must start with `{number}-`), that the template statically selects the canonical `feature/` prefix, and that static templates cannot choose a prefix dynamically by change type.
- [x] T007 [US2] Update `docs/release-management.md` to add the canonical branch naming policy section with: format `<prefix>/<kebab-case-description>`; all allowed prefixes `feature/` (alias `feat/`), `bugfix/` (alias `fix/`), `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, `release/` with `feature/` and `bugfix/` recommended canonical spellings; slug pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` and forbidden forms (spaces, underscores, uppercase letters, double slashes, trailing slashes, leading/trailing/consecutive hyphens); at least three valid examples including issue references (`feature/012-task-reminders`, `bugfix/045-fix-agenda-timezone`, `docs/013-update-release-runbook`); the four reserved branches `main`, `develop`, `release-please--branches--main--components--frontend`, `release-please--branches--main--components--backend`; legacy exemption and no renaming/deletion of existing branches; Conventional Commits independence for commit messages and PR titles; clarification that `hotfix/` and `release/` are branch-name namespaces for new human work only and do not change release channels or release/deployment automation; and the Spec Kit `feature/{number}-{slug}` template plus limitation that it cannot dynamically select a prefix by change type (contributors choose other prefixes manually / via `GIT_BRANCH_NAME` override). Do not alter the existing `develop`/`main` merge or deployment rules.
- [x] T008 [P] [US2] Update `AGENTS.md` under "Commit, Branch, and Release Conventions" to document the branch naming policy: `<prefix>/<kebab-case-description>`, allowed prefixes and aliases with canonical `feature/`/`bugfix/`, slug restrictions, valid examples, reserved branches, legacy exemption/no automatic renaming, Conventional Commit independence, and the Spec Kit template limitation (static `feature/` prefix, manual prefix choice for other change types). Preserve existing commit, PR, release, and deployment conventions.

**Checkpoint**: Branch naming policy is defined in config and documentation and is independently reviewable for completeness and consistency.

---

## Phase 5: User Story 3 - Documented verification and owner setup (Priority: P3)

**Goal**: Wire the offline governance suite into CI without adding a duplicate status check, document the new workflow and required-check/owner-only boundary, and remove stale statements that source-branch validation is not automated.

**Independent Test**: Run `npm run test:governance` via the existing CI `build` job definition, then review `docs/ci.md`, `docs/release-management.md`, `AGENTS.md`, and `README.md` to confirm workflow documentation, required-check guidance, and repository-versus-owner-only separation.

### Implementation for User Story 3

- [x] T009 [P] [US3] Update `docs/ci.md` to: add a `Validate PR Source Branch` workflow table row pointing to `.github/workflows/pr-source-branch.yml` with trigger `pull_request` types `opened`, `reopened`, `edited`, `synchronize`; add a dedicated section documenting exact check/job name `Validate PR Source Branch`, triggers, decision matrix (allowed `main` heads `develop` and the two exact Release Please branches; fail-closed with error naming source/base; `develop`/other-base success notices), exact case-sensitive matching, read-only `contents: read`, no checkout/network/writes, and no PR mutations; add `npm run test:governance` to the CI `build` job steps immediately after `test:deploy`; add `Validate PR Source Branch` to the required-checks guidance stating it applies to pull requests targeting `main` (success-with-notice on `develop`/other bases) and that enabling it as required plus branch protection/rulesets are owner-only GitHub settings; remove any stale statement that source-branch validation is not automated.
- [x] T010 [US3] Update `docs/release-management.md` in the "Branch and merge policy" and "Owner-only settings" sections to document the automated `Validate PR Source Branch` check (triggers, allowed `main` sources, fail-closed exact matching, `develop`/other-base notices, read-only/no-checkout behavior) and replace the stale "This feature does not add an automated source-branch validation workflow" bullet with owner-only guidance: requiring `Validate PR Source Branch` on `main` and configuring branch protection/rulesets/reviewers remain owner-only GitHub settings, existing checks `build`, `Validate PR title`, and `Release bootstrap check` keep their names/behavior, and no duplicate source-branch check is configured by repository files.
- [x] T011 [US3] Update `AGENTS.md` to document the PR source-branch rule for `main` (`develop` plus the two exact Release Please head branches only), the exact check name `Validate PR Source Branch`, its `develop`/other-base notice behavior, read-only/no-checkout/no-write constraints, and that selecting it as a required check and configuring branch protection are owner-only GitHub settings; state that existing check names `build`, `Validate PR title`, and `Release bootstrap check` remain unchanged.
- [x] T012 [P] [US3] Update `README.md` only where stale/relevant: include `test:release`, `test:deploy`, and `test:governance` in the CI/testing command summary; list `Validate PR Source Branch` alongside `Validate PR title` and `Release bootstrap check` for pull requests targeting `main` (with notice behavior elsewhere and owner-only required-check setup); reference the branch naming policy in the release/contributor documentation; and correct stale feature-spec/documentation references (e.g., feature range `001–013`, `scripts/governance/`). Do not rewrite unrelated content.
- [x] T013 [US3] Update `.github/workflows/ci.yml` to add `- run: npm run test:governance` in the existing `build` job immediately after `- run: npm run test:deploy`; preserve the workflow name, triggers, `build` job/check name, existing steps, and all other workflow behavior unchanged.

**Checkpoint**: CI runs the offline governance suite in the existing `build` check, and all docs consistently document the workflow and owner-only boundary.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Verify the complete feature against quickstart and success criteria without touching application, deployment, or release code.

- [x] T014 [P] Run the quickstart §1 offline validation commands from the repository root: `npm run test:governance`, `npm run test:release`, `npm run test:deploy`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run test`, `npm run test:coverage`, and `npm run build`; fix any governance-related failures while leaving application, deployment, and release behavior unchanged.
- [x] T015 [P] Audit consistency across `.specify/extensions/git/git-config.yml`, `docs/release-management.md`, `docs/ci.md`, `AGENTS.md`, and `README.md` for all SC-003/SC-005 policy elements (all prefixes/aliases, format restrictions, three examples, four reserved branches, legacy exemption, Conventional Commit clarification, Spec Kit template limitation, source-branch rule, exact check name, owner-only required-check boundary) and confirm via `git diff --stat` that no files under `frontend/`, `backend/`, `.github/workflows/deploy.yml`, release workflows, provider config, tags, or existing check names were changed.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 has no dependencies; creates the test script.
- **Foundational (Phase 2)**: No blocking tasks.
- **User Story 1 (Phase 3)**: T002 depends on T001 (script only for verification); T003 depends on T002; T004 depends on T003; T005 depends on T002-T004. US1 has no dependency on US2/US3.
- **User Story 2 (Phase 4)**: T006, T007, T008 are independent of US1 and of each other (different files).
- **User Story 3 (Phase 5)**: T009-T013 are independent of US2 file conflicts except T010 depends on T007 (same file `docs/release-management.md`) and T011 depends on T008 (same file `AGENTS.md`); T013 depends on T001 (script exists) and references the workflow contract from T002.
- **Polish (Phase 6)**: T014-T015 depend on all implementation tasks.

### User Story Dependencies

- **User Story 1 (P1)**: Can start after T001 - no dependency on US2/US3.
- **User Story 2 (P2)**: Can start after T001 - no dependency on US1/US3 (config/docs only).
- **User Story 3 (P3)**: Can start after T001/T002 for documentation and after T007/T008 for same-file edits - integrates US1/US2 documentation but each story remains independently verifiable.

### Within Each User Story

- US1: workflow (T002) → behavior tests (T003) → contract assertions (T004) → run/fix (T005).
- US2: config (T006) can run in parallel with documentation tasks T007/T008.
- US3: independent-file docs (T009, T012) and CI step (T013) can run in parallel; same-file doc edits T010 and T011 are ordered after T007 and T008 respectively.

### Parallel Opportunities

- T006 (`.specify/extensions/git/git-config.yml`), T008 (`AGENTS.md`), T009 (`docs/ci.md`), and T012 (`README.md`) touch different files and can run in parallel once T001/T002 context is available.
- T014 and T015 are verification-only and can run in parallel.

---

## Parallel Example: User Story 1

```bash
# Sequential because tests extract and verify the workflow:
Task: "Create .github/workflows/pr-source-branch.yml (T002)"
Task: "Create scripts/governance/tests/source-branch-validation.test.js behavior tests (T003)"
Task: "Extend scripts/governance/tests/source-branch-validation.test.js with workflow contract assertions (T004)"
Task: "Run npm run test:governance and fix failures (T005)"
```

## Parallel Example: User Story 2

```bash
# Launch policy config and docs edits together (different files):
Task: "Update .specify/extensions/git/git-config.yml branch_template and comments (T006)"
Task: "Update docs/release-management.md branch naming policy section (T007)"
Task: "Update AGENTS.md branch naming policy (T008)"
```

## Parallel Example: User Story 3

```bash
# Launch independent-file documentation and CI edits together:
Task: "Update docs/ci.md workflow, CI step, required checks, troubleshooting (T009)"
Task: "Update README.md stale CI/check/documentation references (T012)"
Task: "Update .github/workflows/ci.yml build job with test:governance step (T013)"
# Then same-file follow-ups:
Task: "Update docs/release-management.md source-branch automation and owner-only settings (T010)"
Task: "Update AGENTS.md source-branch rule and owner-only required check (T011)"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: T001.
2. Complete Phase 3: US1 (T002-T005).
3. **STOP and VALIDATE**: Run `npm run test:governance` and manually simulate the decision script per quickstart §2.
4. This delivers the automated `Validate PR Source Branch` check and its offline behavior/contract tests; docs/config remain independently deliverable.

### Incremental Delivery

1. Setup T001 → governance test script ready.
2. Add US1 (T002-T005) → automated PR source-branch validation with tests (MVP).
3. Add US2 (T006-T008) → documented branch naming policy and aligned Spec Kit branch template.
4. Add US3 (T009-T013) → CI integration, workflow/owner-only documentation, stale-doc cleanup.
5. Polish (T014-T015) → full quickstart gates and consistency audit.

### Parallel Team Strategy

1. Complete T001 together.
2. Once T001 is done:
   - Developer A: US1 workflow and tests (T002-T005)
   - Developer B: US2 policy config and docs (T006-T008)
3. Once T002/T003 are available:
   - Developer C: US3 CI and docs (T009-T013), coordinating T010/T011 after B's same-file edits.
4. Complete Polish T014-T015 together.

---

## Notes

- [P] tasks touch different files and have no dependency on incomplete tasks.
- [Story] labels map tasks to user stories for traceability.
- Policy values and exact contract strings in T002-T013 come from `specs/013-branch-governance/contracts/` and `data-model.md`; keep them verbatim and consistent.
- The test suite is mandatory (FR-013), not optional.
- Do not modify application source, deployment workflow, release automation, provider configuration, tags/releases, or existing check names.
