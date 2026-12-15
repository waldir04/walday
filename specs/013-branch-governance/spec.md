# Feature Specification: Branch Governance and PR Source-Branch Validation

**Feature Branch**: `013-branch-governance`

**Created**: 2026-12-15

**Status**: Draft

**Input**: Create a small isolated repository-governance and CI feature that adopts a branch naming convention and adds the automated `Validate PR Source Branch` workflow, without changing deployment, application, or release automation behavior.

## Relationship to Existing Features

- **Release Management (spec 010; `docs/release-management.md`)**: Defines `develop` as the integration branch, `main` as the release branch, topic-to-`develop` squash merges, `develop`-to-`main` merge commits, and Release Please head branches. This feature documents and automates the source-branch rule implied by that model without changing release automation.
- **Release-Gated Deployment (spec 011; ADR 0015)**: Deployment remains release-gated and separate. This feature does not modify `.github/workflows/deploy.yml`, provider configuration, tags, releases, or feature 011 behavior.
- **CI (`.github/workflows/ci.yml`; `docs/ci.md`)**: Existing checks `build`, `Validate PR title`, and `Release bootstrap check` retain their names and behavior. This feature adds one new read-only check named `Validate PR Source Branch`.
- **Product Overview and Constitution**: This is repository governance and supporting documentation only; it adds no product behavior and introduces no application code.

## Scope

### In Scope

- Canonical branch naming policy in repository configuration (`git-config.yml`) and documentation (`docs/release-management.md`, `AGENTS.md`, `docs/ci.md`, and `README.md` only where stale).
- Accepted aliases, examples, reserved branches, legacy-branch exemption, and the distinction between branch prefixes and Conventional Commits.
- A read-only automation that produces the required status check `Validate PR Source Branch` for pull requests.
- Offline, write-free contract tests covering allowed and invalid source-branch relationships and workflow contract properties.
- Documentation of owner-only required-check and branch-protection settings.

### Out of Scope

- Renaming or deleting existing branches, or enforcing the naming convention on historical branches.
- GitHub branch protection, rulesets, required status checks, reviewers, or environment protection configured outside repository files.
- Changes to application source, frontend, backend, deployment workflows, release automation, provider configuration, tag/release rules, or existing check names.
- Automatic branch-prefix selection by change type in Spec Kit's branch template.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Automated PR source-branch validation (Priority: P1)

As a repository maintainer, I want pull requests against `main` to be blocked unless they come from `develop` or an exact Release Please head branch, so that only the approved release flow can reach `main`.

**Why this priority**: Protects the release-branch model from direct topic-to-`main` pull requests.

**Independent Test**: Open or update a pull request targeting `main` from an allowed or disallowed head branch and observe the `Validate PR Source Branch` result; also verify pull requests targeting `develop` succeed with a notice.

**Acceptance Scenarios**:

1. **Given** a pull request targeting `main` from `develop`, **When** validation runs, **Then** `Validate PR Source Branch` reports success.
2. **Given** a pull request targeting `main` from `release-please--branches--main--components--frontend` or `release-please--branches--main--components--backend`, **When** validation runs, **Then** `Validate PR Source Branch` reports success.
3. **Given** a pull request targeting `main` from any other head branch, **When** validation runs, **Then** `Validate PR Source Branch` fails with an error message naming the invalid source and target relationship.
4. **Given** a pull request targeting `develop`, **When** validation runs, **Then** `Validate PR Source Branch` reports success with a notice that the source restriction applies to pull requests targeting `main`.
5. **Given** pull request events `opened`, `reopened`, `edited`, or `synchronize`, **When** any of these occurs, **Then** validation is triggered.

---

### User Story 2 - Branch naming convention for new work (Priority: P2)

As a contributor, I want a single documented branch naming convention with allowed prefixes and clear format rules, so that new branches are recognizable and consistent.

**Why this priority**: Establishes discoverable naming expectations without blocking or renaming legacy work.

**Independent Test**: Review repository configuration and documentation for the policy; verify every listed prefix, alias, format rule, example, reserved branch, and legacy exemption is present and consistent.

**Acceptance Scenarios**:

1. **Given** a contributor creating a branch, **When** they consult the repository docs, **Then** they find all allowed prefixes (`feature/` with aliases `feat/`, `bugfix/` with alias `fix/`, `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, `release/`) and the recommended canonical spellings.
2. **Given** a proposed branch name, **When** it follows `<prefix>/<kebab-case-description>`, **Then** only lowercase letters, digits, and hyphens appear after the prefix with no spaces, underscores, uppercase letters, double slashes, or trailing slashes.
3. **Given** existing or reserved branches (`main`, `develop`, and the two Release Please branches), **When** the convention is applied, **Then** they are exempt and never renamed.
4. **Given** a commit message or pull request title, **When** it is created, **Then** Conventional Commit rules still apply independently of the branch prefix.
5. **Given** future Spec Kit branches, **When** the branch template is applied, **Then** generated branches align with the convention while documenting that the template cannot choose a prefix dynamically by change type.

---

### User Story 3 - Documented verification and owner setup (Priority: P3)

As a maintainer, I want offline tests and explicit documentation of owner-only settings, so that the workflow contract is verified in CI and the boundary between repository automation and external settings is clear.

**Why this priority**: Prevents silent regressions and avoids implying repository files configure GitHub protections.

**Independent Test**: Run the repository's offline release/deploy test suites and review `docs/ci.md` for repository-versus-owner-only separation.

**Acceptance Scenarios**:

1. **Given** the new workflow and tests, **When** offline tests run, **Then** allowed and invalid source-branch cases and the workflow contract (triggers, job name, permissions, no checkout/network) are asserted without network or writes.
2. **Given** the documentation, **When** a maintainer reviews required-check setup, **Then** it states that enabling `Validate PR Source Branch` as a required check and branch protection are owner-only GitHub settings.

### Edge Cases

- A pull request targeting `main` from a branch whose name merely resembles a Release Please branch (for example a prefix or suffix variation) is rejected; matching is exact for the two permitted Release Please names.
- A pull request targeting `main` from `develop` with a different case or whitespace-like variant is not treated as `develop`; names are compared exactly.
- A pull request targeting `develop` always passes the check with a notice, regardless of head branch name.
- Same-repository and fork-based pull requests targeting `main` follow the same source-branch rule; unexpected or empty head refs fail closed.
- Pull request edits that change only the title or description re-trigger validation on `edited` without changing the decision unless the source or base changed.
- Branches created before this policy remain valid and exempt; no automation renames them.
- A workflow that is not triggered for other target bases must not silently satisfy a required check on protected branches; documentation states the applicable base and required-check expectation.
- Error output must not echo secrets or interpolate untrusted branch input into shell commands.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The repository MUST define and document the canonical branch naming format `<prefix>/<kebab-case-description>` with allowed prefixes `feature/` (alias `feat/`), `bugfix/` (alias `fix/`), `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, and `release/`, recommending `feature/` and `bugfix/` as canonical spellings.
- **FR-002**: Branch slugs after the prefix MUST allow only lowercase letters, digits, and hyphens, forbidding spaces, underscores, uppercase letters, double slashes, and trailing slashes.
- **FR-003**: Documentation MUST include valid examples (including issue references) and state that existing branches are legacy and exempt from renaming.
- **FR-004**: Documentation MUST list reserved non-feature branches `main`, `develop`, `release-please--branches--main--components--frontend`, and `release-please--branches--main--components--backend`.
- **FR-005**: Documentation MUST state that branch prefixes do not replace Conventional Commits for commit messages and pull request titles.
- **FR-006**: Spec Kit branch configuration MUST align future feature branch names with the convention using available tokens (`{author}`, `{app}`, `{number}`, `{slug}`) and MUST document that the template cannot dynamically choose a prefix by change type.
- **FR-007**: A read-only automation MUST run on pull request events `opened`, `reopened`, `edited`, and `synchronize` and produce a status check with the exact job name `Validate PR Source Branch`.
- **FR-008**: For pull requests targeting `main`, the automation MUST accept only head branches `develop`, `release-please--branches--main--components--frontend`, and `release-please--branches--main--components--backend`.
- **FR-009**: Any other head branch targeting `main` MUST fail the check with a clear error message naming the invalid source and base relationship, without echoing secrets or executing untrusted input as shell code.
- **FR-010**: For pull requests targeting `develop`, the automation MUST succeed with a notice explaining that the source restriction applies to pull requests targeting `main`; behavior for other bases MUST be explicit and documented so a required check is not silently skipped.
- **FR-011**: The automation MUST use minimal read-only permissions (`contents: read`), require no repository checkout, no external network calls, no write permissions, no App token, and no pull request edits, approvals, or merges.
- **FR-012**: Documentation MUST describe triggers, job name, behavior, permissions, required-check recommendation, and the separation between repository-managed files and owner-only GitHub settings, removing stale statements that source-branch validation is not automated.
- **FR-013**: Offline, write-free tests MUST cover allowed and invalid source-branch cases and assert the workflow contract (triggers, job name, permissions, and absence of write/network/checkout behavior).
- **FR-014**: Existing checks and workflows (`build`, `Validate PR title`, `Release bootstrap check`) MUST retain their names and behavior; no duplicate check name may be introduced.

### Key Entities

- **Branch name policy**: Allowed prefixes, aliases, slug format rules, examples, reserved branches, and legacy exemptions.
- **Pull request source/base relationship**: The head branch and target base branch evaluated by the validation check.
- **Validation outcome**: A pass or fail status with a human-readable message or notice.
- **Owner-only settings**: GitHub branch protection and required status check configuration outside repository files.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every pull request targeting `main` from a branch other than `develop` or the two exact Release Please branches receives a failing `Validate PR Source Branch` result naming the invalid relationship.
- **SC-002**: Pull requests targeting `main` from the three allowed head branches and all pull requests targeting `develop` receive a passing `Validate PR Source Branch` result on all four configured trigger events.
- **SC-003**: 100% of the policy elements (prefixes, aliases, format restrictions, three examples, four reserved branches, legacy exemption, Conventional Commit clarification) appear consistently across configuration and documentation.
- **SC-004**: The automated check completes without repository checkout, write permissions, or external network calls, and repository tests pass fully offline without file writes.
- **SC-005**: Documentation identifies the `Validate PR Source Branch` check name and states that enabling it as required and configuring branch protection are owner-only settings.
- **SC-006**: Existing checks `build`, `Validate PR title`, and `Release bootstrap check` remain unchanged with no duplicate source-branch check.

## Assumptions

- The repository's existing release model (`develop` integration, `main` release, Release Please head branches) remains authoritative and unchanged.
- Exact branch-name matching is case-sensitive and compares full branch names without normalization.
- Spec Kit branch templates support only static prefix selection; contributors choose the prefix matching their change type outside Spec Kit-generated branches.
- Repository files can add and test the workflow contract, but GitHub branch protection, rulesets, and required-check enablement are configured by repository owners in GitHub settings.
- Existing release and deployment test tooling can host offline contract assertions without new network or write dependencies.
