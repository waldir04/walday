# Feature Specification: Release Management with Release Please

**Feature Branch**: `010-release-please-release-management`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "Establish release management for Walday with Release Please: independent versions and changelogs for frontend and backend, component-scoped tags, separate Release Pull Requests, human merge authorization, and a safe 1.0.0 bootstrap, without deploying or changing hosting."

## Context and Baseline

Walday is a two-application repository with no workspaces: `frontend/` is a Vite and React single-page application and `backend/` is an Express JSON API on Node.js 24. Each application has its own `package.json` and `package-lock.json`. The root `package.json` is private, is versioned `0.0.0`, and delegates development scripts.

The current repository state is:

- `main` and `develop` are aligned at `7b04f15`, and `origin/main` exists. This resolves the previous branch-baseline question; it is not a blocker.
- There are no release tags and no GitHub Releases.
- CI is one workflow with a single `build` job on push and pull request. It runs lint, format check, typecheck, the test suites, coverage, and build.
- Husky has `pre-commit` and `pre-push` hooks only. There is no commitlint configuration, no `commit-msg` hook, and no pull-request title validation.
- There is no hosting, deployment, health endpoint, production environment configuration, branch protection, pull-request source validation, or pull-request template. `docs/ci.md` also does not exist yet.
- The constitution and product overview both defer hosting and deployment configuration.

Walplay already operates this release model with component tags `frontend-v1.0.0`, `frontend-v1.0.1`, `frontend-v1.1.0`, `backend-v1.0.0`, and `backend-v1.1.0`. Its operating lessons inform this specification, but Walplay's hosting, deployment, health-check, and SPA-fallback decisions are not part of Walday's scope.

## Resolved Decisions

| Decision | Resolution |
| --- | --- |
| Branch model | `develop` is the integration branch and `main` is the release branch. Topic branches merge into `develop` with squash; `develop` merges into `main` with a merge commit; Release Pull Requests merge into `main` with a merge commit. The alignment of `main` and `develop` at `7b04f15` is the documented baseline. |
| Commit attribution across the merge policy | Squash merging a topic pull request makes its title the commit subject that release automation reads. Merge-committing `develop` into `main` preserves the individual conventional commits on `main`, so release automation attributes them to the packages they touch. The merge commit itself is not a release entry. |
| Root-only and tooling commits | Root-only commits, including release tooling, CI, and documentation at the repository root, still follow Conventional Commits for a trustworthy history, but they are not attributed to either release package because the repository root is not a package. A commit that touches both application directories may be attributed to both packages; package-scoped commits are required when independent attribution is intended. |
| Root version | The root remains private and versioned `0.0.0`. Release automation never versions the root, never creates a root changelog, and never creates a root tag or release. |
| Bootstrap cleanup sequencing | Cleanup is staged per package. After the first package is released, its `release-as` is removed in a reviewed change before the second Release Pull Request is re-evaluated. After the second package is released, the remaining `release-as` is removed. This avoids a second Release Pull Request retaining a pin whose tag already exists. |
| GitHub App authentication | Adopt the GitHub App installation token from the start. Releases created with the workflow token would not be able to trigger future downstream workflows, so introducing the App now avoids an authentication migration later even though deployment is deferred. |
| Required checks | The existing `build` check plus `Validate PR title` and `Release bootstrap check` are the required status checks. `Validate PR title` applies to pull requests targeting `develop`; `Release bootstrap check` applies to pull requests targeting `develop` and `main`. Their configuration is an owner-only GitHub setting. |
| Automated branch and source validation | Branch protection, tag rulesets, merge policy, and the develop-only source rule are documented and owner-enforced. This feature does not add an automated source-branch validation workflow. |
| Missing CI document and pull-request template | Both are created as part of this feature: `docs/ci.md` becomes the CI and required-check reference, and a pull-request template records the title, branch, test, and release expectations. |
| Release-gated deployment | Explicitly out of scope. It is recorded as a follow-up with prerequisites: a hosting decision, a health check, SPA fallback, CORS policy, and fail-closed release verification. |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Release the frontend independently (Priority: P1)

A maintainer integrates completed work into `develop`, integrates `develop` into `main`, and receives a frontend Release Pull Request. After review, a human merges that pull request. The automation creates the `frontend-vX.Y.Z` tag and a published, non-prerelease release, and updates only the frontend version files, manifest entry, and changelog. The backend is untouched.

**Why this priority**: The frontend is the user-facing application. Releasing it independently, with a human merge as the only authorization, is the core value of the feature.

**Independent Test**: On a controlled branch with a releasable frontend change, confirm that the automation proposes a separate frontend Release Pull Request, that merging it creates exactly one frontend component tag and one published release, and that no backend version, changelog, tag, or release changes.

**Acceptance Scenarios**:

1. **Given** `develop` contains a releasable frontend change and `main` receives the integration merge, **When** the release workflow runs on `main`, **Then** it proposes a separate frontend Release Pull Request with the next version, changelog entry, package version, lockfile, and manifest update, and creates no tag or release yet.
2. **Given** a frontend Release Pull Request, **When** the required checks pass and a human merge-commits it, **Then** exactly one `frontend-vMAJOR.MINOR.PATCH` tag and one published, non-draft, non-prerelease release are created.
3. **Given** a merged frontend Release Pull Request, **When** the release completes, **Then** only `frontend/package.json`, `frontend/package-lock.json`, the frontend manifest entry, and `frontend/CHANGELOG.md` are updated by the release.
4. **Given** the backend has no releasable change, **When** the frontend is released, **Then** no backend Release Pull Request, tag, release, changelog entry, or version change is created.

---

### User Story 2 - Release the backend independently (Priority: P1)

A maintainer completes the same release flow for the backend. The backend Release Pull Request produces the `backend-vX.Y.Z` tag and a published release, and the frontend remains untouched.

**Why this priority**: The backend is independently deployable and must be releasable without forcing a frontend release.

**Independent Test**: Release only the backend on a controlled branch and confirm that exactly one backend tag and release are created and that no frontend version, changelog, tag, or release changes.

**Acceptance Scenarios**:

1. **Given** `main` contains a releasable backend change, **When** the release workflow runs, **Then** it proposes a backend Release Pull Request separate from any frontend Release Pull Request.
2. **Given** a backend Release Pull Request, **When** the required checks pass and a human merge-commits it, **Then** exactly one `backend-vMAJOR.MINOR.PATCH` tag and one published, non-draft, non-prerelease release are created.
3. **Given** both applications have releasable changes, **When** both Release Pull Requests are proposed, **Then** each shows its own version and changelog, and merging one does not merge, tag, or release the other.
4. **Given** the frontend has no releasable change, **When** the backend is released, **Then** no frontend Release Pull Request, tag, release, changelog entry, or version change is created.

---

### User Story 3 - Trust release history from topic pull requests (Priority: P2)

A contributor opens a topic pull request into `develop` with a Conventional Commit title. A required check validates the title with the same grammar as the local commit-message hook, accepts breaking-change forms, and rejects invalid titles. After the squash merge, the title becomes a commit subject that release automation can interpret.

**Why this priority**: Release automation derives versions and changelogs from commit history. If local and CI grammars diverge, or if titles are not valid, releases become unpredictable and changelogs become unreliable.

**Independent Test**: Run the same corpus of valid and invalid messages through the local commit-message validation and the pull-request title check, including `!`, `BREAKING CHANGE:`, and `BREAKING-CHANGE:`, and confirm identical accept/reject results for every message each channel can carry.

**Acceptance Scenarios**:

1. **Given** a pull request with base `develop` and a valid conventional title, **When** the title check runs, **Then** it succeeds.
2. **Given** a pull request with base `develop` and a non-conventional title, **When** the title check runs, **Then** it fails and reports an actionable violation.
3. **Given** a pull request with a base other than `develop`, **When** the title check runs, **Then** it reports success with a notice that the check does not apply.
4. **Given** a message accepted by the local commit-message hook, **When** the same message is evaluated by the pull-request title check, **Then** it is accepted; a message rejected locally is rejected in CI when the title channel can represent it.
5. **Given** a breaking change to be squash-merged, **When** the contributor prepares the pull request, **Then** the title carries the `!` marker so the breaking marker survives the squash and reaches release automation.

---

### User Story 4 - Bootstrap the first 1.0.0 releases safely (Priority: P2)

The maintainer establishes both release streams at 1.0.0. Both manifest entries start at 0.0.0, and each package has an independent `release-as: 1.0.0` bootstrap. A dry run on `develop` proposes frontend 1.0.0 and backend 1.0.0 with component tags and writes nothing. After each first release, a reviewed cleanup removes that package's `release-as`, and the cleanup revision itself passes the release bootstrap check.

**Why this priority**: A deliberate first version prevents an accidental 0.x release, and the cleanup guard prevents a duplicate 1.0.0 proposal after the tags already exist.

**Independent Test**: Run the release automation in dry-run mode on `develop` and confirm it proposes 1.0.0 for both components and performs no writes. Then evaluate a revision that still pins `release-as` after a matching tag exists and confirm the bootstrap check fails; evaluate the cleanup revision and confirm it passes.

**Acceptance Scenarios**:

1. **Given** both packages are at 0.0.0 with independent `release-as: 1.0.0` values, **When** the documented dry run executes on `develop`, **Then** it proposes `frontend-v1.0.0` and `backend-v1.0.0` and creates no branch, pull request, tag, or release.
2. **Given** the first frontend release exists, **When** a reviewed cleanup removes the frontend `release-as` and nothing else, **Then** the bootstrap check passes for that pull-request revision; the same sequence applies to the backend after its first release.
3. **Given** a package still has `release-as` and its component tag already exists, **When** the bootstrap check evaluates that pull-request revision, **Then** it fails, names the package, pin, and existing tag, and creates no tag or release.
4. **Given** the first package has been released but its cleanup is still pending, **When** the second Release Pull Request is evaluated, **Then** the bootstrap check fails on the first package's still-present pin and the documentation directs the maintainer to finish the staged cleanup before merging the second Release Pull Request.
5. **Given** the cleanup has not been completed, **When** the automation runs again, **Then** no duplicate component tag or release is created and the operator is directed to the documented cleanup.

---

### User Story 5 - Operate the release process from documentation (Priority: P3)

A maintainer who did not design the process performs a dry run, the first releases, the bootstrap cleanup, and a routine independent release using only `docs/release-management.md` and ADR 0014. Owner-only GitHub settings are clearly separated from repository changes.

**Why this priority**: The feature is operationally complete only when it can be run without tribal knowledge and without confusing external settings with repository automation.

**Independent Test**: Have a maintainer execute a scripted release walkthrough using only the documentation and report every step that required undocumented knowledge.

**Acceptance Scenarios**:

1. **Given** the repository and owner-only settings, **When** a maintainer follows the first-release checklist, **Then** both applications reach a published 1.0.0 release without bypassing protection or auto-merging.
2. **Given** a routine release, **When** the maintainer follows the lifecycle, dry-run, cleanup, and troubleshooting sections, **Then** no undocumented action is required.
3. **Given** a maintainer looks for deployment instructions, **When** they read the release documentation, **Then** they find that deployment is a separate, unapproved follow-up and not part of this process.

---

### Edge Cases

- A package still has `release-as` while its component tag already exists: the bootstrap check fails, and the release run must not create a duplicate tag or release.
- The first package has been released and its pin remains while the second Release Pull Request is open: the second pull request fails the guard until the staged cleanup removes the released package's pin.
- The automation opens a duplicate 1.0.0 proposal while a pin and its tag coexist: the guard fails that pull request, it must not be merged, and the staged cleanup removes the pin.
- The cleanup pull request still pins `release-as` in one package: the check fails only for that package and names it.
- The cleanup pull request removes `release-as` but the tags exist: the check passes because it evaluates the pull-request head revision, not the base branch.
- The configuration or manifest is missing, unreadable, malformed, or the tag list cannot be read: the bootstrap check fails closed.
- The evaluated revision lacks the full tag history, such as a shallow checkout or a fork with no fetched tags: the check fails closed rather than assuming that no tags exist.
- The repository root appears as a configured package: validation rejects the configuration.
- The manifest has an entry with no configured package, or a configured package has no manifest entry: validation fails.
- A component tag has an unexpected prefix, missing component, or invalid semantic version: it does not satisfy the matching rule and is reported.
- A topic pull request touches only root files: it is not attributed to either package and produces no package release, although it still requires a conventional title.
- A commit touches both application directories: it may appear in both changelogs; the documentation instructs maintainers to keep release-relevant commits package-scoped when independent attribution is intended.
- A topic pull request uses `BREAKING CHANGE:` only in its body: the squash commit may not preserve it, so the title must carry `!` for a reliable breaking marker.
- A pull request targets `main` from a branch other than `develop` or a Release Pull Request: the documented owner-enforced policy rejects it; this feature does not implement that rejection automatically.
- Both applications have releasable changes: two separate Release Pull Requests are proposed and each is merged independently.
- A Release Pull Request is merged while the other remains open: the remaining pull request is updated or left open without being merged automatically.
- `main` and `develop` are aligned but a maintainer merges `main` back into `develop` after a release: this is recommended to keep versions and changelogs aligned and is not a release gate.
- The first `develop` to `main` promotion has not happened: implementation must not perform it; the documented baseline assumes `main` already contains `develop`.
- The GitHub App secrets are absent or invalid: the release workflow fails closed and must not fall back to the workflow token.
- The release workflow is dispatched manually against a branch other than `main`: it must not create a release proposal for that branch.

## Requirements *(mandatory)*

### Release Units and Versioning

- **FR-001**: The Release Please configuration MUST define exactly two packages in manifest mode: `frontend/` and `backend/`. The repository root MUST NOT be a package, and no additional package, workspace, or linked-version group may be introduced.
- **FR-002**: Frontend and backend MUST have independent versions, independent changelogs, and independent Release Pull Requests. Releasing one application MUST NOT change, tag, or release the other.
- **FR-003**: Component tags MUST use the forms `frontend-vMAJOR.MINOR.PATCH` and `backend-vMAJOR.MINOR.PATCH`, with the component included in the tag and a `-` separator between the component and the version.
- **FR-004**: The release configuration MUST enable separate pull requests, so each application receives its own Release Pull Request even when both have releasable changes.
- **FR-005**: Releases MUST be published, non-draft, and non-prerelease. No prerelease channel, draft release stage, hotfix branch, or release branch may be introduced.
- **FR-006**: Each package MUST keep its own `CHANGELOG.md`. The visible changelog sections MUST be `feat`, `fix`, and `perf`; the hidden sections MUST be `docs`, `style`, `test`, `build`, `ci`, `chore`, and `refactor`. Any other commit type not listed, including `revert`, MUST NOT appear in the changelog.
- **FR-007**: The root `package.json` MUST remain private at version `0.0.0`. Release automation MUST NOT create a root version bump, root changelog, root tag, or root release.
- **FR-008**: Root-only and tooling commits MUST still use Conventional Commits, but MUST NOT be attributed to either release package. A commit that touches both application directories may be attributed to both; the documentation MUST explain this and recommend package-scoped commits when independent attribution is intended.

### Release Automation and Authorization

- **FR-009**: Exactly one release workflow MUST run Release Please. It MUST run only on a push to `main` and on a manual dispatch that targets `main`; it MUST NOT run on `develop`, topic branches, tags, schedules, pull requests, or release events.
- **FR-010**: The release workflow MUST authenticate with a GitHub App installation token created from `RELEASE_PLEASE_APP_ID` and `RELEASE_PLEASE_APP_PRIVATE_KEY`. It MUST NOT use the workflow token for release creation and MUST fail closed if the App credentials are unavailable.
- **FR-011**: The release workflow MUST run against `main` with the repository-root configuration and manifest files. It MUST declare read-only default workflow permissions and MUST NOT build a production artifact, deploy, change hosting, or modify production environment configuration.
- **FR-012**: A human merge of each Release Pull Request MUST be the only authorization for that application's tag and release. Auto-merge MUST NOT be configured, and no workflow or actor may bypass required checks to merge a Release Pull Request.
- **FR-013**: The release workflow MUST use a non-cancelling concurrency group so an in-progress release run is not cancelled by a subsequent run. Re-running it MUST be safe and idempotent.
- **FR-014**: Tags and releases are immutable. The process MUST NOT move, delete, recreate, or force-push a component tag, and MUST NOT edit a published release into a draft or prerelease.
- **FR-015**: The release workflow MUST NOT perform verification, build, smoke testing, or deployment work; those concerns belong to the explicitly deferred release-gated deployment follow-up.

### Bootstrap and Guard

- **FR-016**: Before the first release, `.release-please-manifest.json` MUST record `0.0.0` for both packages, and each package MUST carry its own `release-as: 1.0.0` bootstrap. `frontend/package.json`, `backend/package.json`, and the corresponding lockfile version fields MUST be `0.0.0` at bootstrap.
- **FR-017**: A documented dry run on `develop` using a read-capable token MUST propose `frontend-v1.0.0` and `backend-v1.0.0` and MUST create zero branches, pull requests, tags, or releases. The procedure MUST state how to verify that nothing was written.
- **FR-018**: The bootstrap cleanup MUST be staged per package. After a package's first release exists, a reviewed change MUST remove that package's `release-as` before the other package's Release Pull Request is merged or re-evaluated. After the second package's first release, a reviewed change MUST remove the remaining `release-as`. A combined cleanup after both releases is acceptable only when no Release Pull Request remains open; the staged sequence is the documented default because an open second Release Pull Request would otherwise retain the first package's pin and fail the guard.
- **FR-019**: A required `Release bootstrap check` MUST fail when a package still has an effective `release-as` value and a tag with that component's prefix already exists. It MUST pass when the package has no `release-as`, or when `release-as` exists but no matching component tag exists. It MUST run for every pull-request revision, including opened, reopened, edited, and synchronized events.
- **FR-020**: The bootstrap check MUST evaluate the pull-request head revision, including that revision's configuration, manifest, and full component tag list fetched for the evaluated revision, so the cleanup pull request passes even though the first tags exist. It MUST be read-only.
- **FR-021**: The bootstrap check MUST validate the configuration and manifest structure before evaluating pins: exactly the two supported packages, no root package, matching manifest keys, supported components, and valid semantic versions. It MUST fail closed on unreadable files or an unavailable tag list.
- **FR-022**: A bootstrap-check failure MUST identify the package, the remaining `release-as` value, and the existing tag, and MUST create no tag or release.

### Commit Grammar and History

- **FR-023**: Conventional Commits MUST be the single source of release history. Because topic pull requests are squash-merged, the pull-request title MUST become the commit subject that release automation reads.
- **FR-024**: A root `commitlint.config.js` MUST extend `@commitlint/config-conventional` and MUST be the only grammar used by the local `commit-msg` hook, the pull-request title check, and the tests.
- **FR-025**: The local `commit-msg` hook MUST validate commit messages with that configuration. The existing `pre-commit` and `pre-push` hooks and their checks MUST remain in place and keep working.
- **FR-026**: A required `Validate PR title` check MUST run on pull requests, including opened, reopened, edited, and synchronized events, so a title edit is re-evaluated. It MUST enforce the grammar when the base branch is `develop`, MUST report success with a notice for any other base branch, and MUST fail on an empty title.
- **FR-027**: The title check MUST execute the same configuration as the local hook rather than a separate hand-written rule set. It MUST accept `!` in the header and MUST accept both `BREAKING CHANGE:` and `BREAKING-CHANGE:` footer spellings wherever the message channel can carry a footer.
- **FR-028**: For squash-merged topic pull requests, a breaking change MUST be expressed with `!` in the title so the marker survives the squash. Documentation MUST explain that body-only breaking footers are not a reliable carrier for this merge policy.
- **FR-029**: Automated tests MUST compare local and CI acceptance over a shared corpus of valid and invalid messages, including breaking forms, and MUST fail if the two channels diverge.
- **FR-030**: The pull-request title check MUST NOT edit, approve, or merge a pull request. It reports failure only.

### Branch and Merge Policy

- **FR-031**: The documented merge policy MUST be: topic branch to `develop` uses squash; `develop` to `main` uses a merge commit; Release Pull Request to `main` uses a merge commit. `main` MUST allow merge commits.
- **FR-032**: The two exact Release Please head branches, `release-please--branches--main--components--frontend` and `release-please--branches--main--components--backend`, MUST be documented as the only automation-created exceptions permitted to target `main`. Every human pull request to `main` MUST originate from `develop`.
- **FR-033**: The develop-only source rule, branch protection, required checks, and the Release Pull Request exception MUST be documented as owner-only settings. This feature MUST NOT add an automated source-branch validation workflow or claim that the rule is enforced by repository automation.
- **FR-034**: After each release, back-merging `main` into `develop` MUST be documented as a recommendation to keep versions, lockfiles, and changelogs aligned. It MUST NOT be a release gate.
- **FR-035**: The implementation MUST NOT perform the first `develop` to `main` promotion, create branches, or rewrite either branch.

### Release Tooling and Tests

- **FR-036**: Release tooling MUST be dependency-free Node.js 24 ESM under `scripts/release/`, using only Node built-ins. It MUST NOT introduce a runtime dependency for either application.
- **FR-037**: The release tooling MUST cover configuration validation, manifest validation, component tag parsing, bootstrap evaluation, and the shared conventional-message grammar with `node:test` tests. Tests MUST NOT make network calls or write to the repository.
- **FR-038**: The root MUST expose a `test:release` script that runs the release tooling tests. CI MUST run that script, and a failure MUST fail the existing required CI check.
- **FR-039**: Commitlint CLI and the conventional configuration MAY be added as root development dependencies only. They MUST NOT become runtime dependencies of the root, frontend, or backend applications.

### Documentation and External Settings

- **FR-040**: `docs/release-management.md` MUST document the release units, lifecycle, dry run, first-release checklist, bootstrap cleanup, routine independent release, version and tag verification, failure behavior, troubleshooting, back-merge recommendation, and owner-only settings.
- **FR-041**: ADR 0014 MUST record the two independent release packages, component tags, separate Release Pull Requests, human merge authorization, GitHub App authentication, root exclusion, commit grammar, bootstrap, branch and merge policy, and the decision to defer deployment. It MUST record the rejected alternatives.
- **FR-042**: `docs/ci.md` MUST be created as the CI and required-check reference. `README.md` MUST describe the release process and link to the release documentation. `AGENTS.md` MUST record the commit, branch, merge, and release conventions contributors must follow. A pull-request template MUST be created with the title convention, target-branch expectation, test expectations, and a release-pull-request note.
- **FR-043**: The external settings checklist MUST cover, at minimum: the GitHub App and its write permissions; the two App secrets; branch protection and required checks on `develop` and `main`; tag rulesets that protect component tags from updates and deletion and allow creation by the release App; the `main` merge policy that allows merge commits and forbids auto-merge; and the Actions policy that keeps the default token read-only and permits only the actions in use.
- **FR-044**: Documentation MUST clearly separate repository changes from owner-only external settings and MUST NOT claim that external settings are automated.
- **FR-045**: Documentation MUST record release-gated deployment as an explicit, unapproved follow-up with its prerequisites: hosting decision, health check, SPA fallback, CORS policy, and fail-closed release verification. It MUST NOT present deployment as part of this feature.

### Scope Constraints

- **FR-046**: This feature MUST NOT change application code, design, routing, localization, API contracts, or runtime behavior.
- **FR-047**: This feature MUST NOT add hosting, deployment workflows, deployment verification, smoke checks, a health endpoint, CORS changes, SPA fallback configuration, or production environment variables.
- **FR-048**: This feature MUST NOT create real tags, releases, pull requests, or deployments, and MUST NOT perform the first `develop` to `main` promotion.
- **FR-049**: All existing CI jobs and job names MUST be preserved. CI changes MUST be additive, and the new title and bootstrap checks MUST be eligible to be required status checks.
- **FR-050**: No secret, credential, private key, token, or sensitive environment value may be committed or written to logs. The App credentials remain owner-managed repository secrets.

### Key Entities

- **Release package**: One independently versioned application, `frontend` or `backend`, with its own package version, lockfile, changelog, manifest entry, component tag prefix, and Release Pull Request.
- **Release manifest entry**: The per-package version plus the optional bootstrap pin that determines the proposed next version.
- **Component tag**: An immutable `frontend-v*` or `backend-v*` reference created only by the authorized merge of a Release Pull Request.
- **Published release**: The non-draft, non-prerelease record carrying a component tag and the package changelog.
- **Release Pull Request**: The automation-owned proposal that updates one package's version, lockfile, manifest entry, and changelog, gated by required checks and a human merge.
- **Bootstrap pin**: The per-package `release-as: 1.0.0` value that is present only until that package's first release is complete and then removed.
- **Bootstrap check result**: The pass or fail outcome that names each package, its pin, and any existing component tags.
- **Conventional message**: A commit subject or pull-request title that follows the shared commitlint grammar, including optional scope, `!`, and breaking-change footers.
- **Required check**: A status check that branch protection requires before a pull request can merge; its configuration is owner-only.
- **Merge policy**: The documented squash or merge-commit rule for each integration path.

## Conflicts and Resolutions

- **Root-only commits have no package.** The root is deliberately not a release package, so root-only tooling and documentation commits cannot produce a frontend or backend release. Resolution: keep them conventional for history quality, exclude them from package attribution, and document that release-relevant changes must touch the target package directory.
- **Merge commits versus conventional history.** A `develop` to `main` merge commit is not itself a conventional commit. Resolution: release automation reads the individual squash commits reachable from `main`; the merge commit is not a release entry, and the merge policy is documented in ADR 0014 and the release guide.
- **Body footers versus squash merge.** The local hook can validate a multi-line commit with `BREAKING CHANGE:` or `BREAKING-CHANGE:`, but a squash-merged topic pull request may not preserve the body. Resolution: the grammar supports both footer spellings and `!`; for a reliable breaking marker through squash, the title must use `!`. The documentation states this explicitly.
- **Current README status versus the new process.** `README.md` currently states that no release process exists and that package manifests report `0.0.0`. Resolution: update it to describe the configured release process and keep it accurate about which releases have actually occurred; the implementation does not create releases.
- **`docs/ci.md` and the pull-request template do not exist.** Resolution: create both as part of this feature instead of pretending to update missing files. The verified absence is recorded in the context.
- **Walplay's reference includes deployment.** Walplay's release workflow is paired with Cloudflare and Render deployment workflows, a health endpoint, SPA fallback, CORS, and release verification. Resolution: adopt only the release-management topology and explicitly defer deployment; Walday has no hosting decision and the constitution and product overview defer it.
- **GitHub App adoption while deployment is deferred.** The App is not needed to deploy yet, but releases created with the workflow token cannot trigger future downstream workflows. Resolution: adopt the App from the start, document the secrets as external prerequisites, and do not create deployment workflows.
- **Automated source validation is absent.** The develop-only source rule and the Release Pull Request exception are important, but adding a source-validation workflow would expand this feature beyond the identified commit-history gap. Resolution: document the policy as owner-enforced and leave automated validation to a future feature.
- **Constitution known-gaps register is stale.** The constitution says the backend does not exist yet, while the repository contains an implemented backend. Resolution: treat source, tests, and CI as current evidence, do not amend the constitution for this feature, and rely on release management as an engineering process that requires no product-scope change.
- **Product overview defers deployment.** The product overview lists deployment and hosting configuration as decisions to be made through a later specification. Resolution: this feature changes release management only and leaves that deferral intact.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A dry run on `develop` proposes frontend 1.0.0 and backend 1.0.0 with tags `frontend-v1.0.0` and `backend-v1.0.0`, and creates zero branches, pull requests, tags, or releases.
- **SC-002**: 100% of Release Pull Requests require a human review and merge; zero Release Pull Requests are auto-merged or merged without required checks.
- **SC-003**: Merging each Release Pull Request creates exactly the matching component tag and one published, non-draft, non-prerelease release, and updates only that package's `package.json`, `package-lock.json`, manifest entry, and `CHANGELOG.md`.
- **SC-004**: A package that still has `release-as` while its component tag exists fails the bootstrap check in 100% of evaluated pull-request revisions, and the corresponding run produces zero duplicate tags or releases.
- **SC-005**: A cleanup revision that removes each remaining `release-as` entry passes the bootstrap check in 100% of evaluations, even when the matching component tag exists, and the staged cleanup prevents an open second Release Pull Request from blocking on the first package's pin.
- **SC-006**: Releasing one application produces zero version changes, changelog changes, tags, or releases for the other application.
- **SC-007**: The implementation introduces zero application-code changes, zero new runtime dependencies, zero hosting changes, zero deployment workflows, and zero production side effects.
- **SC-008**: A maintainer completes a routine independent release and the bootstrap cleanup using only `docs/release-management.md` and ADR 0014, with no undocumented step.
- **SC-009**: The local commit-message validation and the CI pull-request title check accept and reject the same test corpus identically, including `!`, `BREAKING CHANGE:`, and `BREAKING-CHANGE:` forms represented in each channel.
- **SC-010**: The repository root remains at version `0.0.0` with no root changelog, root tag, or root release after both applications are released.
- **SC-011**: All existing CI checks continue to pass and retain their names; the new checks are additive and can be configured as required status checks.

## Assumptions

- The repository owner can create and install a GitHub App with Contents, Pull Requests, and Issues read/write access, and can store `RELEASE_PLEASE_APP_ID` and `RELEASE_PLEASE_APP_PRIVATE_KEY` as repository secrets.
- The owner can configure branch protection, required checks, tag rulesets, merge policy, and the Actions policy. These are external settings and are documented, not automated.
- `main` already contains `develop` at the documented baseline `7b04f15`; the first `develop` to `main` promotion is performed by a human outside this feature.
- Both applications remain at version `0.0.0` with matching lockfile versions at bootstrap.
- A read-capable token is available for the documented dry run; the dry run is local and does not write to GitHub.
- Node.js 24 and the existing root, frontend, and backend script contracts remain in place.
- Conventional Commits remain the team convention. Recent history already follows that convention informally.
- No hosting provider, production URL, health endpoint, or production environment is chosen by this feature; their absence does not block release management.
- The release automation and its checks are development and delivery tooling; they do not change the product's MVP scope or user-visible behavior.

## Out of Scope and Follow-Up

The following are explicitly out of scope for this specification:

- Choosing or configuring Cloudflare, Render, Vercel, Netlify, or any other hosting provider.
- Deployment workflows, deployment verification, smoke checks, or release-gated deployment.
- Adding `/api/health`, changing CORS, configuring SPA fallback, or injecting production environment variables.
- Creating real tags, releases, pull requests, or deployments.
- Changing application code, design, routing, or localization.
- Performing the first `develop` to `main` promotion.
- Adding automated source-branch validation or branch-name validation workflows.

**Deferred follow-up: release-gated deployment.** A future specification must first resolve:

1. The hosting decision for the frontend and backend.
2. A health-check contract, including the backend endpoint and expected response.
3. SPA fallback behavior for direct navigation to client-side routes.
4. The production CORS policy and the exact allowed frontend origin.
5. Fail-closed release verification that checks the published release, exact tag commit, ancestry, and package version before any build or deployment.

Until that follow-up is approved, a published Walday release authorizes nothing beyond the release record itself.

## Open Decisions for Planning

These are implementation-planning choices, not unresolved product requirements:

- Whether the new pull-request checks live in the existing CI workflow or a separate additive workflow, provided the `build` job name and existing checks are preserved.
- The exact pinned Release Please CLI version used by the documented dry run, within the major line supported by the chosen action.
- The exact commitlint and conventional-config dependency versions, and the exact hook invocation syntax.
- Whether branch protection requires one or two human approvals; the specification requires a human review and merge but leaves reviewer count to the owner-only setting.
- The wording and structure of `docs/ci.md`, `docs/release-management.md`, ADR 0014, and the pull-request template, provided all required content is covered.
