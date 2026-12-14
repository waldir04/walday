# Continuous Integration and Required Checks

This is the reference for the repository's CI workflows, their triggers, and the
status checks that can be configured as required. Owner-only GitHub settings
(branch protection, required-check selection, rulesets) are configured outside
the repository; see [Release Management](./release-management.md#owner-only-settings).

## Workflows

| Workflow | File | Trigger | Purpose |
| --- | --- | --- | --- |
| `CI` | `.github/workflows/ci.yml` | `push` to `main`/`develop`, `pull_request` | Lint, format check, typecheck, tests, coverage, build, and release tooling tests. |
| `Validate PR title` | `.github/workflows/pr-title.yml` | `pull_request` types `opened`, `reopened`, `edited`, `synchronized` | Enforce the Conventional Commits title grammar on `develop` pull requests. |
| `Release bootstrap check` | `.github/workflows/release-bootstrap.yml` | `pull_request` types `opened`, `reopened`, `edited`, `synchronized` | Fail closed when a bootstrap pin coexists with its component tag. |
| `Release` | `.github/workflows/release-please.yml` | `push` to `main`, `workflow_dispatch` on `main` | Run Release Please in manifest mode. |

The new workflows are separate, additive files. The existing `CI` workflow and
its `build` job name are preserved.

## `CI` — the `build` job

The `build` job keeps its name and required-check role and runs every quality
gate for both applications once. It avoids duplicate work: the coverage run
includes the tests, the frontend build includes its TypeScript project build,
and only the backend keeps a separate typecheck because its build config
excludes `tests/`.

Steps, in order:

1. Checkout and Node setup from `.nvmrc` (Node 24) with npm cache.
2. `npm ci`, then `npm ci --prefix frontend`, `npm ci --prefix backend`.
3. `npm run test:release` — dependency-free `node:test` suites for the release
   tooling, offline and write-free.
4. `npm run lint`.
5. `npm run format:check`.
6. `npm run typecheck:backend` — checks backend `src`, `tests`, and
   `vitest.config.ts`. The frontend typecheck is covered by its build
   (`tsc -b`).
7. `npm run test:coverage` — runs the frontend and backend suites once with
   coverage thresholds. No separate `npm run test` step.
8. `npm run build` — frontend `tsc -b && vite build` and backend
   `tsc -p tsconfig.build.json`.

## `Validate PR title`

- **Check name:** `Validate PR title`.
- **Events:** pull request `opened`, `reopened`, `edited`, `synchronized`; a title
  edit re-evaluates.
- **Grammar:** the root `commitlint.config.js` only, executed through
  `npx commitlint --config commitlint.config.js`.
- **`develop` base:** the title is linted; an invalid or non-conventional title
  fails with the commitlint report.
- **Empty title:** always fails with an explicit message.
- **Any other base:** succeeds with a notice that the check does not apply, so
  `main` Release Pull Requests are not blocked.
- **Permissions:** read-only. The check never edits, approves, or merges a pull
  request and does not use the App token.

## `Release bootstrap check`

- **Check name:** `Release bootstrap check`.
- **Events:** pull request `opened`, `reopened`, `edited`, `synchronized`.
- **Evaluation:** the checked-out pull-request head SHA with full tag history
  (`fetch-depth: 0`, `fetch-tags: true`).
- **Result:** fails only when a package still has an effective `release-as` and a
  matching `frontend-v*` / `backend-v*` tag exists. Passes when the pin is gone,
  or when no matching tag exists. Structural/read failures, including a shallow
  checkout, fail closed.
- **Side effects:** none. It creates no tag or release and writes nothing.
- **Permissions:** read-only.

## `Release`

- **Triggers:** `push` to `main` only, and `workflow_dispatch` guarded to
  `refs/heads/main`. It must not run on `develop`, topic branches, tags,
  schedules, pull requests, or release events.
- **Authentication:** a GitHub App installation token minted from
  `RELEASE_PLEASE_APP_ID` and `RELEASE_PLEASE_APP_PRIVATE_KEY`. A preflight step
  fails the job when either secret is empty. The workflow token is read-only and
  is not used for release creation.
- **Concurrency:** `release-please-main` with `cancel-in-progress: false`, so a
  queued run never cancels an in-progress release.
- **Target:** `main`, with repository-root `release-please-config.json` and
  `.release-please-manifest.json`.
- **No build or deploy:** the workflow never verifies, builds, smoke-tests, or
  deploys.

## Required checks

| Check | Applies to | Events |
| --- | --- | --- |
| `build` | All pushes and pull requests | `push`, `pull_request` |
| `Validate PR title` | Pull requests targeting `develop` (success-with-notice elsewhere) | `pull_request` `opened`, `reopened`, `edited`, `synchronized` |
| `Release bootstrap check` | Pull requests targeting `develop` and `main` | `pull_request` `opened`, `reopened`, `edited`, `synchronized` |

Selecting these checks as required, and configuring branch protection, is an
owner-only GitHub setting. It is documented in
[Release Management](./release-management.md#owner-only-settings), not automated
by the repository.

## Troubleshooting required checks

A required status check must match the name of a job that a workflow actually
runs. This repository produces `build`, `Validate PR title`, and
`Release bootstrap check` for pull requests. If branch protection requires any
other name — for example `Frontend checks`, `Backend checks`, or
`Branch name validation` — that check never reports and the pull request stays
blocked even though CI is healthy. Configure only the checks listed above, or
add a separate, approved CI feature before requiring new names.

Branch-name and source-branch rules are currently owner-enforced, as described
in [Release Management](./release-management.md#branch-and-merge-policy); they
are not automated by a repository workflow.
