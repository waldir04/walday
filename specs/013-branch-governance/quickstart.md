# Quickstart Validation Guide: Branch Governance and PR Source-Branch Validation

Runnable validation scenarios proving the feature works end-to-end. Contracts and details are in [`contracts/`](./contracts/) and [`data-model.md`](./data-model.md); policy and workflow documentation live in [`docs/release-management.md`](../../docs/release-management.md) and [`docs/ci.md`](../../docs/ci.md).

## Prerequisites

- Repository checkout on branch `013-branch-governance`.
- Node.js 24 (`.nvmrc`) and Bash (used by the offline test harness to execute the workflow's inline decision script).
- No network access, tokens, or GitHub configuration are required for offline validation.

## 1. Offline automated validation (no network, no writes)

Run the new governance suite and confirm existing gates remain green:

```bash
npm run test:governance
npm run test:release
npm run test:deploy
npm run lint
npm run format:check
npm run typecheck
npm run test
npm run test:coverage
npm run build
```

Expected:
- `test:governance` passes cases covering:
  - `main` accepts exactly `develop`, `release-please--branches--main--components--frontend`, and `release-please--branches--main--components--backend`;
  - `main` rejects other heads, empty head, case variants (`Develop`), whitespace-like variants, and prefix/suffix variations of Release Please names with a non-zero exit and error naming the invalid source/target relationship;
  - `develop` passes with a notice that the restriction applies to pull requests targeting `main`, regardless of head name;
  - other bases pass with an explicit notice;
  - branch values containing shell metacharacters are treated as literal data (no command execution, no secret/token leakage);
  - workflow contract: `pull_request` types `[opened, reopened, edited, synchronize]`, exact workflow and job name `Validate PR Source Branch`, `contents: read` only, no checkout, no network commands/dependencies, no write permissions, no App token, no PR mutations, and env-only handling of `head_ref`/`base_ref`.
- Existing release/deploy/application suites and checks pass unchanged.

## 2. Simulate the validation decision locally

Your offline suite already executes the workflow's inline step. For a manual spot check, extract the workflow validation script and run it with environment overrides:

- `HEAD_REF=develop BASE_REF=main` → exit `0`.
- `HEAD_REF=release-please--branches--main--components--frontend BASE_REF=main` → exit `0`.
- `HEAD_REF=release-please--branches--main--components--backend BASE_REF=main` → exit `0`.
- `HEAD_REF=feature/012-task-reminders BASE_REF=main` → non-zero exit, error names the source and base relationship.
- `HEAD_REF=feature/012-task-reminders BASE_REF=develop` → exit `0` with notice mentioning `main`.
- `HEAD_REF=feature/012-task-reminders BASE_REF=some-other-base` → exit `0` with explicit notice.
- `HEAD_REF=Develop BASE_REF=main` and `HEAD_REF=release-please--branches--main--components--frontend-extra BASE_REF=main` → non-zero exit (exact matching).

## 3. Pull request behavior on GitHub (after implementation)

- Open/update a pull request targeting `main`:
  - from `develop` → `Validate PR Source Branch` succeeds;
  - from either exact Release Please head branch → succeeds;
  - from any topic/other branch → fails with an error naming the invalid source and target; check triggers on `opened`, `reopened`, `edited`, and `synchronize`.
- Open/update a pull request targeting `develop` → check succeeds with a notice that the restriction applies to pull requests targeting `main`.
- Edit only the title/description of a PR → validation re-runs and yields the same outcome.
- Confirm the job runs without checkout/network steps and with read-only permissions in the workflow.

## 4. Policy and documentation consistency review

Verify across `.specify/extensions/git/git-config.yml`, `docs/release-management.md`, `docs/ci.md`, `AGENTS.md`, and stale parts of `README.md`:

- Format `<prefix>/<kebab-case-description>` and all prefixes/aliases (`feature/`/`feat/`, `bugfix/`/`fix/`, `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, `release/`) with `feature/`/`bugfix/` canonical.
- Slug restrictions (lowercase letters/digits/hyphens only; no spaces, underscores, uppercase, double slashes, trailing slashes) and at least three valid examples including issue references.
- Four reserved branches (`main`, `develop`, both exact Release Please heads), legacy exemption/no renaming, Conventional Commit independence.
- Spec Kit `branch_template: "feature/{number}-{slug}"` with tokens `{author}`, `{app}`, `{number}`, `{slug}` and the documented limitation that templates cannot choose a prefix dynamically by change type.
- `hotfix/` and `release/` prefixes are explained as branch namespaces only, not new release channels or changes to release/deployment automation.
- No stale statement claiming source-branch validation is not automated.

## 5. Owner-only settings boundary review

- Documentation states that enabling `Validate PR Source Branch` as a required check (on `main`) and configuring branch protection/rulesets/reviewers are owner-only GitHub settings outside repository files.
- Documentation states required check name `Validate PR Source Branch` applies to pull requests targeting `main` (success-with-notice elsewhere) and that a check not triggered for a base cannot satisfy a required check there.
- Existing checks `build`, `Validate PR title`, and `Release bootstrap check` keep their names/behavior; no duplicate source-branch check exists.
- Repository files do not claim to configure GitHub protections; no application, deployment, release, or provider behavior changed.
