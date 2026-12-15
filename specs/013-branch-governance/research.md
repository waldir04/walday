# Phase 0 Research: Branch Governance and PR Source-Branch Validation

The specification contains no `[NEEDS CLARIFICATION]` markers. This document records the technical decisions for planning the policy configuration, workflow, tests, and documentation.

## 1. Source-branch validation workflow mechanism

- **Decision**: Add one additive workflow `.github/workflows/pr-source-branch.yml` with:
  - Top-level `name: Validate PR Source Branch`.
  - `on: pull_request: types: [opened, reopened, edited, synchronize]` (no other events).
  - Top-level `permissions: contents: read` only.
  - One job whose `name` is exactly `Validate PR Source Branch` on `ubuntu-latest`, containing one inline Bash step with no `actions/checkout`, no `setup-node`, no network calls, and no PR mutation.
  - The step reads event values only through `env:` (`HEAD_REF: ${{ github.head_ref }}`, `BASE_REF: ${{ github.base_ref }}`), never via direct expression interpolation into the script body.
  - Decision rules:
    - `BASE_REF == main`: pass only when `HEAD_REF` is exactly `develop`,
      `release-please--branches--main--components--frontend`, or
      `release-please--branches--main--components--backend`; otherwise emit an error annotation naming the exact head and base relationship and exit non-zero.
    - `BASE_REF == develop`: pass with `::notice::` explaining the source restriction applies to pull requests targeting `main`.
    - Any other or empty base: pass with an explicit `::notice::` that the source restriction applies to `main` and this base is not restricted, so the check is not silently absent or ambiguous.
    - Empty/unexpected `HEAD_REF` when targeting `main` fails closed (no match in allowlist). Matching is exact and case-sensitive; no normalization.
  - Annotation messages escape workflow-command data (`%` → `%25`, CR → `%0D`, LF → `%0A`) before printing, and use quoted `printf` so branch values are data, never shell code.
- **Rationale**: The workflow needs only event metadata, so no checkout or dependency installation is required. One inline, self-contained decision step keeps the check minimal, read-only, fast, and free of external network access. A dedicated job name guarantees the exact required check name and avoids duplicating existing checks.
- **Alternatives considered**:
  - A Node script checked out and executed by the workflow — rejected: required `actions/checkout` and setup, violating the no-checkout constraint and adding weight for a tiny decision.
  - Shell condition inline with `github.head_ref` interpolated into `run:` — rejected: untrusted input interpolation/command-injection risk.
  - A third-party action for branch checks — rejected: network dependency, supply-chain risk, and unnecessary dependency outside approved stack.
  - Failing pull requests to every non-`main` base — rejected: would block normal `develop` integration and contradicts the specification; silently skipping is also rejected by explicit notice behavior.
  - Adding the source check into an existing workflow/job — rejected: would risk changing existing check names/behavior; an additive separate workflow is isolated.

## 2. How the workflow uses the UI event `edited`

- **Decision**: Include `edited` in `types` so title/description edits re-trigger validation; the decision continues to depend only on the current `github.head_ref` and `github.base_ref`, so an edit that does not change source/base yields the same result.
- **Rationale**: Matches the existing PR checks' event list and the spec's requirement that edits re-trigger without changing the decision unless source/base changed.
- **Alternatives considered**: Omitting `edited` — rejected by FR-007 and acceptance scenario US1-5.

## 3. Offline testing of the workflow decision and contract

- **Decision**: Create `scripts/governance/tests/source-branch-validation.test.js` using `node:test`, `node:assert/strict`, and `node:child_process`:
  - Parse `.github/workflows/pr-source-branch.yml` text, extract the validation step's `run:` script, and execute it offline with `bash -e` (or `bash`) and controlled `HEAD_REF`/`BASE_REF` env values. Assert:
    - `main` + each of the three allowed heads → exit 0 with a pass outcome;
    - `main` + disallowed topic head, empty head, case variant `Develop`, approximate Release Please variation, and other invalid names → non-zero exit and error annotation naming both head and base, with no shell interpretation of special characters (including a value containing shell metacharacters/dollar/parentheses verified as literal in message);
    - `develop` + any head (including invalid-for-main names) → exit 0 with notice mentioning `main`;
    - other base (e.g., `release/x`) → exit 0 with explicit notice;
    - output contains no secrets/tokens and does not execute command substitutions present in branch values.
  - Static contract assertions on the workflow text: `name: Validate PR Source Branch`; `pull_request` with exact `types` list; no extra triggers; top-level `permissions:` only `contents: read`; job `name: Validate PR Source Branch`; absence of `actions/checkout`, `setup-node`, `curl`, `wget`, `gh `, `npm `, write permissions (`contents: write`, `pull-requests: write`, `id-token: write`, `packages: write`), `GITHUB_TOKEN` write use, PR mutation commands (`gh pr merge/approve/edit`), and app-token actions; exactly one job; no direct `${{ github.head_ref }}`/`base_ref` interpolation in `run:` lines (env-only).
  - Assert the new test does not write files or call the network.
  - Add root script `"test:governance": "node --test scripts/governance/tests/*.test.js"` and run `npm run test:governance` in the existing CI `build` job (after `npm run test:deploy`). Existing `test:release`, `test:deploy`, and check names remain unchanged.
- **Rationale**: Executing the actual extracted script tests observable behavior of the real workflow logic without invoking GitHub, duplicating the decision in a separate module, or requiring checkout in the workflow. `node:test` and Bash are already available in the repo/CI environment; no dependencies or writes are needed.
- **Alternatives considered**:
  - Pure unit tests of a duplicated JS decision function — rejected: the workflow itself is inline Bash and the duplicate could drift from the shipped behavior.
  - Putting the script in `scripts/deploy/tests` or `scripts/release/tests` and extending their scripts — rejected: governance is a distinct concern; a `scripts/governance/` suite keeps ownership clear. (The assumption allows hosting tests in existing tooling, not requiring it.)
  - Actually running GitHub Actions in tests — rejected: requires network/writes and is not offline.

## 4. Spec Kit branch configuration

- **Decision**: Update tracked `.specify/extensions/git/git-config.yml`:
  - `branch_template: "feature/{number}-{slug}"`
  - Keep `branch_numbering: sequential`, `branch_prefix: ""`.
  - Document in the policy docs that the template statically selects the canonical `feature/` prefix because the available tokens (`{author}`, `{app}`, `{number}`, `{slug}`) and validation rules (final segment must start with `{number}-`, `{slug}` after `{number}`) cannot choose a prefix dynamically by change type; contributors creating other branch types use the documented prefix manually (or `GIT_BRANCH_NAME` override), and `feature/` remains the canonical default.
- **Rationale**: The git extension's branch-template validation requires `{number}-` at the start of the final segment and `{slug}` after `{number}`, so `feature/{number}-{slug}` is a valid static alignment (e.g., `feature/013-branch-governance`). The config file is already tracked and is the repository's `git-config.yml` referenced in the spec.
- **Alternatives considered**:
  - Adding a free-form branch naming config file elsewhere — rejected: duplicated configuration and no automation consumes it; the spec scopes configuration to `git-config.yml`.
  - Template such as `{author}/{number}-{slug}` or `bugfix/{number}-{slug}` — rejected: user/app prefixes are not in the approved prefix list; a fixed `bugfix/` would mislabel features; dynamic selection is unsupported by the extension.
  - Leaving `branch_template` empty — rejected: future branches would be `013-slug` without an approved prefix, failing FR-006/FR-001 alignment.

## 5. Canonical policy content and conflict resolution

- **Decision**: Document the policy with a single canonical section in `docs/release-management.md` (referenced from `docs/ci.md`, `AGENTS.md`, and README where appropriate):
  - Format `<prefix>/<kebab-case-description>`.
  - Allowed prefixes and aliases: `feature/` (alias `feat/`), `bugfix/` (alias `fix/`), `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, `release/`; recommend canonical `feature/` and `bugfix/` spellings (aliases accepted, not preferred).
  - Slug rules: only lowercase letters `a-z`, digits `0-9`, and hyphens; canonical pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$`; no spaces, underscores, uppercase, leading/trailing hyphens, double slashes, or trailing slashes. Full name pattern `^<prefix>/(<slug>)$`.
  - Three valid examples including issue references: e.g. `feature/012-task-reminders`, `bugfix/045-fix-agenda-timezone`, `docs/013-update-release-runbook`.
  - Legacy exemption: existing branches created before the policy are legacy, remain valid, and are never renamed or deleted by automation.
  - Reserved branches: `main`, `develop`, `release-please--branches--main--components--frontend`, `release-please--branches--main--components--backend`; exempt from the naming convention and never renamed.
  - Conventional Commits still govern commit messages and PR titles independently of branch prefix.
  - Clarify `hotfix/` and `release/` are branch-name namespaces only: they do not add a hotfix/release branch workflow, prerelease channel, or release automation change, preserving the existing statement that releases are created only by merging Release Please PRs on `main`.
- **Rationale**: Centralizing policy in release-management docs avoids duplication and keeps the existing release/merge documentation authoritative; explicit examples and rules make policy checkable by tests/review. Resolving the "no hotfix or release branch" sentence prevents an internal documentation contradiction.
- **Alternatives considered**:
  - A new standalone branch-governance document — rejected: more duplication and drift with release-management/AGENTS/CI docs; spec names existing docs.
  - Allowing consecutive/leading hyphens — rejected: the canonical kebab-case form is clearer and stricter while satisfying FR-002's restrictions.

## 6. Documentation of workflow vs. owner-only settings

- **Decision**:
  - `docs/release-management.md`: add branch naming policy, source-branch validation workflow description (triggers, exact job name, allowed heads, `develop`/other-base notice behavior, exact matching, read-only/no-checkout/fail-closed), and update the owner-only settings section: enabling `Validate PR Source Branch` as a required check and branch protection/rulesets remain owner-only GitHub settings; remove the stale sentence "This feature does not add an automated source-branch validation workflow."
  - `docs/ci.md`: add workflow row and section, add `test:governance` step to `CI` steps, add `Validate PR Source Branch` to the required-checks table (applies to PRs targeting `main`; reports success-with-notice for `develop`/other bases), update troubleshooting text to remove "source-branch rules are not automated" and note required-check configuration ownership.
  - `AGENTS.md`: add brief branch naming policy reference/prefix list, the PR source rule, and that required-check/branch-protection enablement is owner-only.
  - `README.md`: update only stale statements (e.g., workflow list/required checks summary, documentation feature range) to reference the new check/policy without rewriting unrelated content.
- **Rationale**: Satisfies FR-012 and SC-005/SC-006 while keeping the repository-versus-owner-only boundary explicit and consistent with existing docs.
- **Alternatives considered**: Updating only one document — rejected: docs would disagree and tests/reviewers couldn't verify consistent policy across configuration and documentation (SC-003).
