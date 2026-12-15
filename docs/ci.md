# Continuous Integration and Required Checks

This is the reference for the repository's CI workflows, their triggers, and the
status checks that can be configured as required. Owner-only GitHub settings
(branch protection, required-check selection, rulesets) are configured outside
the repository; see [Release Management](./release-management.md#owner-only-settings).

## Workflows

| Workflow | File | Trigger | Purpose |
| --- | --- | --- | --- |
| `CI` | `.github/workflows/ci.yml` | `push` to `main`/`develop`, `pull_request` | Lint, format check, typecheck, tests, coverage, build, and release tooling tests. |
| `Validate PR Source Branch` | `.github/workflows/pr-source-branch.yml` | `pull_request` types `opened`, `reopened`, `edited`, `synchronize` | Restrict pull requests targeting `main` to `develop` and the two exact Release Please head branches. |
| `Validate PR title` | `.github/workflows/pr-title.yml` | `pull_request` types `opened`, `reopened`, `edited`, `synchronize` | Enforce the Conventional Commits title grammar on `develop` pull requests. |
| `Release bootstrap check` | `.github/workflows/release-bootstrap.yml` | `pull_request` types `opened`, `reopened`, `edited`, `synchronize` | Fail closed when a bootstrap pin coexists with its component tag. |
| `Release` | `.github/workflows/release-please.yml` | `push` to `main`, `workflow_dispatch` on `main` | Run Release Please in manifest mode. |
| `Deploy` | `.github/workflows/deploy.yml` | `release` `published`, `main`-only `workflow_dispatch` | Verify a published component release, wait for protected-environment approval, build the exact commit, deploy one component, and smoke-check it. |

The workflows are separate, additive files. The existing `CI` workflow and its
`build` job name are preserved.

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
4. `npm run test:deploy` — dependency-free `node:test` suites for release
   verification, smoke-check rules, and deployment workflow/config contracts,
   offline and write-free.
5. `npm run test:governance` — offline, write-free `node:test` suites for the
   pull-request source-branch decision script and workflow contract.
6. `npm run lint`.
7. `npm run format:check`.
8. `npm run typecheck:backend` — checks backend `src`, `tests`, and
   `vitest.config.ts`. The frontend typecheck is covered by its build
   (`tsc -b`).
9. `npm run test:coverage` — runs the frontend and backend suites once with
   coverage thresholds. No separate `npm run test` step.
10. `npm run build` — frontend `tsc -b && vite build` and backend
   `tsc -p tsconfig.build.json`. The CI build step supplies a public non-secret
   `VITE_API_BASE_URL` placeholder (`https://api.example.com`) for this offline
   production-build check; no secret is present.

## `Validate PR Source Branch`

- **Check name:** `Validate PR Source Branch` (exact job and workflow name).
- **Workflow:** `.github/workflows/pr-source-branch.yml`.
- **Events:** pull request `opened`, `reopened`, `edited`, `synchronize`; no
  other triggers.
- **Decision matrix:**
  - Pull requests targeting `main` pass only when the head is exactly `develop`,
    `release-please--branches--main--components--frontend`, or
    `release-please--branches--main--components--backend`.
  - Any other head targeting `main`, including empty, case, whitespace,
    prefix/suffix, or fork variants, fails closed with an `::error::` naming the
    invalid source and target relationship.
  - Pull requests targeting `develop` pass with an `::notice::` that the source
    restriction applies to pull requests targeting `main`.
  - Other or empty bases pass with an explicit `::notice::` stating the
    restriction applies to pull requests targeting `main`.
- **Matching:** exact, case-sensitive full branch-name comparison with no
  normalization; same rule for same-repository and fork pull requests.
- **Permissions and side effects:** read-only `contents: read`; the single
  inline Bash step uses no checkout, no marketplace actions, no network calls,
  no dependency installs, no App token, no secrets, and no pull request edits,
  approvals, comments, or merges. Branch values are passed through `env:` only
  and escaped in workflow-command output.
- **Required-check boundary:** this check applies to pull requests targeting
  `main` (success-with-notice on `develop`/other bases). Enabling it as a
  required status check on `main`, configuring branch protection/rulesets, and
  selecting reviewers are owner-only GitHub settings, not repository automation.

## `Validate PR title`

- **Check name:** `Validate PR title`.
- **Events:** pull request `opened`, `reopened`, `edited`, `synchronize`; a title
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
- **Events:** pull request `opened`, `reopened`, `edited`, `synchronize`.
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

## `Deploy`

- **Trigger scope:** only GitHub `release` events with type `published`, and
  `workflow_dispatch` on `refs/heads/main` with required `component`
  (`frontend`|`backend`) and exact `tag` inputs. No `push`, `pull_request`, tag
  push, schedule, or other event; a non-`main` dispatch runs no deployment job.
- **Jobs and component separation:**
  - `verify-frontend` / `verify-backend` run only for the matching release tag
    prefix or `main` dispatch component. Each checks out `main` with
    `fetch-depth: 0` and `fetch-tags: true`, runs
    `scripts/deploy/verify-release.js` fail-closed, and exposes verified
    `commit`, `tag`, and `version` outputs.
  - `deploy-frontend` depends on `verify-frontend`, uses the protected
    `production-frontend` environment, concurrency group
    `deploy-frontend-production` with `cancel-in-progress: false`, builds from
    the verified commit, deploys Cloudflare Workers static assets, and runs
    frontend smoke checks. It never touches backend/Render.
  - `deploy-backend` depends on `verify-backend`, uses the protected
    `production-backend` environment, concurrency group
    `deploy-backend-production` with `cancel-in-progress: false`, builds the
    verified commit, deploys that exact commit to Render via
    `scripts/deploy/render-deploy.js`, and runs backend smoke checks. It never
    touches frontend/Cloudflare.
- **Environment gates:** each deploy job declares its protected production
  environment. Required human reviewers and `main`-only deployment restriction
  are owner-configured in GitHub; the workflow never auto-approves or bypasses.
- **Permissions:** top-level and every job use `contents: read` only. No
  release/tag/PR write, `id-token: write`, or `packages: write`; the workflow
  never creates, edits, moves, or deletes tags or releases.
- **Credential isolation:** provider credentials are step-scoped in the deploy
  and restoration steps only; build and smoke steps receive only public
  variables. Each deploy job runs a fail-closed credential preflight before
  provider mutation.
- **Post-deploy and restoration:** smoke checks use bounded timeouts; on smoke
  failure the workflow attempts restoration of the captured previous provider
  deployment/version, reports the manual rollback fallback, and fails the job.
  Redeploy and rollback repeat the same gates and build from the exact verified
  tag commit.

### Repository automation vs. owner-only settings

The repository automates the workflow files, tooling/tests, hosting
configuration, and configuration validation. GitHub protected environments,
reviewer rules, branch/`main` restrictions, environment secrets/variables,
Cloudflare/Render accounts, plans, regions, custom domains, DNS, least-privilege
credentials, provider auto-deploy settings, tag rulesets, and Actions allowlist
are **owner-only external settings**. They are documented in
[Release Management](./release-management.md#owner-only-settings) and are not
created or changed by repository files.

## Branch naming policy

New human-created branches use `<prefix>/<kebab-case-description>`. Allowed
prefixes are `feature/` (alias `feat/`), `bugfix/` (alias `fix/`), `hotfix/`,
`chore/`, `docs/`, `refactor/`, `test/`, and `release/`, with `feature/` and
`bugfix/` the recommended canonical spellings. Slugs match
`^[a-z0-9]+(?:-[a-z0-9]+)*$` (lowercase letters, digits, and hyphens; no
spaces, underscores, uppercase letters, double slashes, trailing slashes, or
leading/trailing/consecutive hyphens). Valid examples include
`feature/012-task-reminders`, `bugfix/045-fix-agenda-timezone`, and
`docs/013-update-release-runbook`.

Reserved branches `main`, `develop`,
`release-please--branches--main--components--frontend`, and
`release-please--branches--main--components--backend` are exempt; branches
created before the policy are legacy and never renamed or deleted. Branch prefixes do not replace Conventional Commits for
commit messages or pull request titles. Spec Kit's tracked template
`feature/{number}-{slug}` (tokens `{author}`, `{app}`, `{number}`, `{slug}`)
cannot choose a prefix dynamically by change type; contributors choose other
prefixes manually (or via `GIT_BRANCH_NAME`). See
[Release Management](./release-management.md#branch-naming-policy).

## Required checks

| Check | Applies to | Events |
| --- | --- | --- |
| `build` | All pushes and pull requests | `push`, `pull_request` |
| `Validate PR Source Branch` | Pull requests targeting `main` (success-with-notice on `develop` and other bases) | `pull_request` `opened`, `reopened`, `edited`, `synchronize` |
| `Validate PR title` | Pull requests targeting `develop` (success-with-notice elsewhere) | `pull_request` `opened`, `reopened`, `edited`, `synchronize` |
| `Release bootstrap check` | Pull requests targeting `develop` and `main` | `pull_request` `opened`, `reopened`, `edited`, `synchronize` |

Selecting these checks as required, enabling `Validate PR Source Branch` as
required on `main`, and configuring branch protection/rulesets are owner-only
GitHub settings. They are documented in
[Release Management](./release-management.md#owner-only-settings), not automated
by repository files. The check applies to pull requests targeting `main`;
workflow runs for `develop` and other bases succeed with a notice, so configure
the required check for `main`.

## Troubleshooting required checks

A required status check must match the name of a job that a workflow actually
runs. This repository produces `build`, `Validate PR Source Branch`,
`Validate PR title`, and `Release bootstrap check` for pull requests. If branch
protection requires any other name — for example `Frontend checks`,
`Backend checks`, or `Branch name validation` — that check never reports and
the pull request stays blocked even though CI is healthy. Configure only the
checks listed above, or add a separate, approved CI feature before requiring
new names.

The PR source-branch restriction is automated by the
`Validate PR Source Branch` workflow. Selecting that check as required and
configuring branch protection remain owner-only GitHub settings. The branch
naming convention is documented guidance for new human work and is not
retroactively enforced or automated by a repository workflow; see
[Release Management](./release-management.md#branch-and-merge-policy).
