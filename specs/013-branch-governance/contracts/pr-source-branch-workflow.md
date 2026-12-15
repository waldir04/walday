# Contract: `Validate PR Source Branch` Workflow

## Identity

- **Workflow file:** `.github/workflows/pr-source-branch.yml` (new, additive)
- **Workflow name:** `Validate PR Source Branch`
- **Job/check name:** `Validate PR Source Branch` (exact; required status check name)
- **Runner:** `ubuntu-latest`
- **Dependencies:** none beyond the runner's Bash shell; no marketplace actions, no npm install, no `node`.

## Triggers

```yaml
on:
  pull_request:
    types: [opened, reopened, edited, synchronize]
```

- Must run on all four pull-request event types.
- Must not add `push`, `release`, `workflow_dispatch`, `schedule`, tag triggers, or other events.
- Applies to pull requests regardless of target base; behavior differs by base as specified below.
- `edited` re-triggers validation but does not change the decision unless the source or base changed.

## Permissions and Side Effects

- Top-level and only permission: `contents: read`.
- No write permissions (`contents: write`, `pull-requests: write`, `issues: write`, `id-token: write`, `packages: write`, etc.).
- No `actions/checkout` and no repository files needed at runtime.
- No external network calls, dependency installs, App tokens, or provider credentials.
- No pull-request edits, approvals, merges, comments, label changes, or other mutations.
- No secret echoing; no untrusted branch value executed or interpolated into shell script text.
- Inputs are passed through environment variables (`HEAD_REF: ${{ github.head_ref }}`, `BASE_REF: ${{ github.base_ref }}`) and referenced only as quoted shell variables.
- Workflow command output escapes `%` → `%25`, CR → `%0D`, LF → `%0A` for untrusted values.

## Decision Rules

| Target base (`BASE_REF`) | Head branch (`HEAD_REF`) | Result |
| --- | --- | --- |
| `main` | `develop` | Success (exit 0) |
| `main` | `release-please--branches--main--components--frontend` | Success (exit 0) |
| `main` | `release-please--branches--main--components--backend` | Success (exit 0) |
| `main` | Any other value, including empty, different case, whitespace variant, prefix/suffix variation of Release Please names, fork branches | Failure (non-zero exit) with `::error::` naming the invalid source and target relationship |
| `develop` | Any value, including branches invalid for `main` | Success (exit 0) with `::notice::` that the source restriction applies to pull requests targeting `main` |
| Any other/empty base | Any value | Success (exit 0) with `::notice::` stating the source restriction applies to pull requests targeting `main` (explicit behavior; documented so required-check expectations are clear) |

- Comparisons are exact, case-sensitive full branch-name comparisons with no normalization.
- Same-repository and fork pull requests follow the same rule.
- Empty/unexpected head refs targeting `main` fail closed.
- Existing check names `build`, `Validate PR title`, and `Release bootstrap check` are unaffected; no duplicate source-branch check name is introduced.

## Required-Check and Owner-Only Boundary

- Repository files provide the workflow and tests only.
- Enabling `Validate PR Source Branch` as a required status check on `main`, configuring branch protection/rulesets, and selecting reviewers are owner-only GitHub external settings; documentation must state this and must not claim repository automation configures them.
- Documentation must state that the check applies to pull requests targeting `main` (and reports success-with-notice on `develop`/other bases), and that a workflow not triggered for a protected base cannot satisfy a required check there — configure the check for `main`.
