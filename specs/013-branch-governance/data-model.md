# Phase 1 Data Model: Branch Governance and PR Source-Branch Validation

This feature has no database or application persistence. The model describes repository governance concepts, policy values, and validation outcomes used by configuration, workflow, documentation, and tests.

## Entity: BranchNamePolicy

| Field | Type / Values | Rules |
| --- | --- | --- |
| `format` | string | `<prefix>/<kebab-case-description>` |
| `allowedPrefixes` | list of records `{ prefix, canonical, description }` | `feature/` (alias `feat/`), `bugfix/` (alias `fix/`), `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, `release/`. `feature/` and `bugfix/` are recommended canonical spellings; `feat/` and `fix/` are accepted aliases. |
| `slugPattern` | regex | `^[a-z0-9]+(?:-[a-z0-9]+)*$` (lowercase letters, digits, single hyphens only; forbids spaces, underscores, uppercase, double hyphens, leading/trailing hyphens, and slashes). |
| `forbiddenForms` | list | Spaces, underscores, uppercase letters, double slashes, trailing slashes. |
| `examples` | list of strings | At least three valid examples including issue references, e.g. `feature/012-task-reminders`, `bugfix/045-fix-agenda-timezone`, `docs/013-update-release-runbook`. |
| `reservedBranches` | list of exact strings | `main`, `develop`, `release-please--branches--main--components--frontend`, `release-please--branches--main--components--backend`. |
| `legacyExemption` | string rule | Branches created before the policy remain valid, are legacy, and are never renamed or deleted by automation. |
| `conventionalCommitsIndependent` | boolean rule | Branch prefixes never replace Conventional Commit rules for commit messages or pull request titles. |
| `specKitBranchTemplate` | string | `feature/{number}-{slug}` in `.specify/extensions/git/git-config.yml`; uses tokens `{author}`, `{app}`, `{number}`, `{slug}` where applicable but statically selects `feature/`; template cannot dynamically choose a prefix by change type. |

Validation relationships:

- Reserved branches are exempt from `<prefix>/<slug>` matching.
- Legacy branches are exempt from enforcement and are not renamed.
- Allowed aliases are accepted but canonical spellings are recommended.
- The branch policy does not affect existing branch names or release/deployment automation.

## Entity: PullRequestSourceRelationship

| Field | Type / Values | Rules |
| --- | --- | --- |
| `headRef` | string | `github.head_ref` from the pull request event; compared exactly, case-sensitive, no trimming/normalization. Empty or unexpected values on `main` fail closed. |
| `baseRef` | string | `github.base_ref` from the pull request event; compared exactly. Empty/unexpected values follow the documented other-base behavior (notice) except `main` validation failures; documented required check applies to `main`. |
| `allowedMainSources` | set of exact strings | `develop`, `release-please--branches--main--components--frontend`, `release-please--branches--main--components--backend`. |
| `sameRepositoryOrFork` | n/a | Same rule applies to both; only branch names in event metadata matter; no checkout or API lookup. |

Decision matrix:

| `baseRef` | `headRef` | Outcome |
| --- | --- | --- |
| `main` | Any of `allowedMainSources` | Pass (success). |
| `main` | Anything else, including empty, case variant (`Develop`), whitespace variant, prefix/suffix variation of a Release Please branch | Fail with error message naming the invalid source and target relationship (`headRef` → `baseRef`). |
| `develop` | Any value, including names invalid for `main` | Pass with notice: source restriction applies only to pull requests targeting `main`. |
| Any other/empty base | Any value | Pass with explicit notice: source restriction applies to pull requests targeting `main`; documented so a required check is not silently skipped. |

## Entity: ValidationOutcome

| Field | Type / Values | Rules |
| --- | --- | --- |
| `status` | `success` or `failure` | Derived from decision matrix; exit code `0` for success, non-zero for failure. |
| `message` | string | Human-readable; failure names invalid source and target branch relationship without secrets or untrusted shell execution. |
| `annotationKind` | `::error::` or `::notice::` | Error for failure; notice for `develop` and other-base passes. |
| `escaping` | workflow command escaping | `%` → `%25`, CR → `%0D`, LF → `%0A` applied to untrusted branch values before printing; branch values passed only via env and quoted `printf`. |

## Entity: WorkflowContract

| Field | Type / Values | Rules |
| --- | --- | --- |
| `file` | `.github/workflows/pr-source-branch.yml` | Additive workflow, separate from existing workflows. |
| `workflowName` | `Validate PR Source Branch` | Matches exact job/check name. |
| `events` | `pull_request` types `opened`, `reopened`, `edited`, `synchronize` | No other triggers. |
| `jobName` | `Validate PR Source Branch` | Exact required status check name; no duplicate check name. |
| `permissions` | `contents: read` | Top-level and only permission; no writes. |
| `steps` | one inline decision step | No repository checkout, no network calls, no npm/dependency install, no App token, no PR edits/approvals/merges, no secrets. |
| `inputHandling` | env-only | `HEAD_REF` and `BASE_REF` passed through `env:`; never interpolated directly into shell script text. |

## Entity: OwnerOnlySetting

| Field | Type / Values | Rules |
| --- | --- | --- |
| `requiredCheckEnablement` | GitHub setting | Selecting `Validate PR Source Branch` as required on `main` (and configuring branch protection/rulesets) is owner-only and outside repository files. |
| `existingRequiredChecks` | GitHub setting | `build`, `Validate PR title`, `Release bootstrap check` keep existing names/behavior; no duplicate source-branch check. |
| `repositoryManaged` | repository files | Workflow, `git-config.yml` template, offline tests, docs are repository-managed. |
| `notRepositoryManaged` | external | Branch protection, rulesets, required-check selection, reviewers, environments/secrets/provider accounts remain owner-only; repository makes no claim of automating them. |

## State Transitions

Pull request source-branch validation is stateless per event:

```text
pull_request event (opened | reopened | edited | synchronize)
  -> read baseRef/headRef from event metadata (no checkout)
  -> apply decision matrix
  -> emit success notice (develop / other base) OR pass silently (allowed main source)
     OR error annotation and exit non-zero (disallowed main source)
```

Re-running on `edited` with unchanged base/head produces the same outcome; branch prefix policy is documentation/configuration guidance, not runtime enforcement, and never renames branches.
