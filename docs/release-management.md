# Release Management

Walday ships two independently versioned applications from one repository:

- `frontend/` — the Vite and React single-page application.
- `backend/` — the Express JSON API on Node.js 24.

This document is the operator guide for the release and deployment process. It
covers the release units, lifecycle, dry run, first 1.0.0 releases, staged
bootstrap cleanup, routine releases, verification, failure behavior,
release-gated deployment, rollback, and the owner-only settings that live
outside the repository. The decision records are
[ADR 0014](./adr/0014-release-management.md) and
[ADR 0015](./adr/0015-deployment-and-hosting.md); the CI and required-check
reference is [CI](./ci.md).

## Scope

Release management is repository tooling and CI configuration. Publishing a
component release creates a published release record and immutable component
tag. Deployment is a separate, explicitly authorized step in the `Deploy`
workflow: a published release (or an explicit `main`-only `workflow_dispatch`)
is verified fail-closed and then waits for human approval in a protected
production environment before any provider mutation. See
[Deployment lifecycle and runbook](#deployment-lifecycle-and-runbook).

## Release units

| Unit | Package path | Tag form | Artifacts updated by a release |
| --- | --- | --- | --- |
| Frontend | `frontend/` | `frontend-vMAJOR.MINOR.PATCH` | `frontend/package.json`, `frontend/package-lock.json`, `frontend/CHANGELOG.md`, frontend manifest entry |
| Backend | `backend/` | `backend-vMAJOR.MINOR.PATCH` | `backend/package.json`, `backend/package-lock.json`, `backend/CHANGELOG.md`, backend manifest entry |

- The repository root is **not** a package. It stays `private` at version
  `0.0.0` and never receives a version bump, changelog, tag, or release.
- Each package has an independent version, changelog, and Release Pull Request.
  Releasing one package must never change, tag, or release the other.
- `release-please-config.json` and `.release-please-manifest.json` at the
  repository root drive the process in manifest mode with
  `separate-pull-requests: true` and component tags (`include-component-in-tag`,
  `tag-separator: "-"`).
- Releases are published, non-draft, and non-prerelease. There is no prerelease
  channel, draft stage, hotfix branch, or release branch.
- Tags and releases are immutable. Never move, delete, recreate, or force-push a
  component tag, and never edit a published release into a draft or prerelease.

## Commit grammar and attribution

[`commitlint.config.js`](../commitlint.config.js) extends
`@commitlint/config-conventional` and is the **single grammar**. The same
configuration drives:

- the local `commit-msg` hook (`.husky/commit-msg`),
- the required `Validate PR title` check, and
- the shared acceptance corpus in `scripts/release/tests/messages.test.js`.

Release history is Conventional Commits. Because topic pull requests are
squash-merged, the **pull-request title becomes the commit subject** that
release automation reads.

- **Breaking changes:** put `!` in the pull-request title, for example
  `feat(api)!: drop legacy field`. A body-only `BREAKING CHANGE:` footer may not
  survive the squash, so the title must carry `!`. The grammar also accepts
  `BREAKING CHANGE:` and `BREAKING-CHANGE:` footers wherever the channel carries
  a body (local commits).
- **Root-only commits** (tooling, CI, documentation at the repository root) must
  still use Conventional Commits for a trustworthy history, but the root is not
  a package and they are not attributed to either release.
- A commit that touches both `frontend/` and `backend/` may be attributed to
  both packages. Keep release-relevant commits package-scoped when independent
  attribution is intended.
- Changelog visibility is fixed: `feat`, `fix`, and `perf` render; `docs`,
  `style`, `test`, `build`, `ci`, `chore`, and `refactor` are hidden; every other
  type, including `revert`, is not rendered.

## Branch and merge policy

| Path | Merge style |
| --- | --- |
| Topic branch → `develop` | Squash merge |
| `develop` → `main` | Merge commit |
| Release Pull Request → `main` | Merge commit |

- `develop` is the integration branch; `main` is the release branch. `main` must
  allow merge commits.
- Every human pull request to `main` must originate from `develop`.
- The only automation-created exceptions permitted to target `main` are the two
  exact Release Please head branches:
  - `release-please--branches--main--components--frontend`
  - `release-please--branches--main--components--backend`
- A human merge of each Release Pull Request is the only authorization for that
  package's tag and release. Never configure auto-merge or merge a Release Pull
  Request without required checks.
- After each release, **back-merging `main` into `develop` is recommended** to
  keep versions, lockfiles, and changelogs aligned. It is a recommendation, not
  a release gate.

### Automated source-branch validation

The read-only `Validate PR Source Branch` workflow
(`.github/workflows/pr-source-branch.yml`) enforces this rule on pull request
events `opened`, `reopened`, `edited`, and `synchronize`.

- Pull requests targeting `main` pass only from exactly `develop`,
  `release-please--branches--main--components--frontend`, or
  `release-please--branches--main--components--backend`.
- Matching is exact and case-sensitive with no normalization; any other,
  empty, case, whitespace, prefix/suffix, or fork variant targeting `main` fails
  closed with an error naming the invalid source and target relationship.
- Pull requests targeting `develop` pass with a notice that the source
  restriction applies only to pull requests targeting `main`.
- Other or empty bases pass with an explicit notice stating the restriction
  applies to pull requests targeting `main`.
- The workflow uses only `contents: read`, with no checkout, no marketplace
  actions, no network calls, no dependency installs, no write permissions, no
  App token, no secrets, and no pull request mutations. Branch values are
  passed through `env:` only and escaped in workflow-command output.

Its exact check name is `Validate PR Source Branch`. Existing checks `build`,
`Validate PR title`, and `Release bootstrap check` retain their names and
behavior, and no duplicate source-branch check is introduced.

### Branch naming policy

New human-created branches use `<prefix>/<kebab-case-description>`.

- **Allowed prefixes:** `feature/` (alias `feat/`), `bugfix/` (alias `fix/`),
  `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, and `release/`.
  `feature/` and `bugfix/` are the recommended canonical spellings; `feat/` and
  `fix/` are accepted aliases.
- **Slug rules:** after the prefix, use only lowercase letters (`a-z`), digits
  (`0-9`), and hyphens matching `^[a-z0-9]+(?:-[a-z0-9]+)*$`. Spaces,
  underscores, uppercase letters, double slashes, trailing slashes,
  leading/trailing hyphens, and consecutive hyphens are forbidden.
- **Valid examples:** `feature/012-task-reminders`,
  `bugfix/045-fix-agenda-timezone`, and `docs/013-update-release-runbook`.
- **Reserved branches (exempt):** `main`, `develop`,
  `release-please--branches--main--components--frontend`, and
  `release-please--branches--main--components--backend`. These are reserved and
  are not subject to the `<prefix>/<slug>` format.
- **Legacy exemption:** branches created before this policy remain valid and are
  never renamed or deleted by automation.
- **Conventional Commits independence:** branch prefixes never replace
  Conventional Commits. Commit messages and pull request titles remain governed
  by `commitlint.config.js` and the `Validate PR title` check.
- **Release process boundary:** `hotfix/` and `release/` are branch-name
  namespaces for new human work only. They do not introduce a hotfix branch
  workflow, release branch, prerelease channel, or change to release/deployment
  automation.
- **Spec Kit template:** `.specify/extensions/git/git-config.yml` sets
  `branch_template: "feature/{number}-{slug}"`, using the supported tokens
  `{author}`, `{app}`, `{number}`, and `{slug}`. The template must include
  `{number}`, `{slug}` must not appear before `{number}`, and the final path
  segment must start with `{number}-`. The template statically selects the
  canonical `feature/` prefix; it cannot dynamically choose a prefix by change
  type, so contributors creating other change types choose the documented prefix
  manually (or via the extension's `GIT_BRANCH_NAME` override).

### Why the merge commit preserves attribution

Squash-merging a topic pull request makes its title the commit subject read by
release automation. Merge-committing `develop` into `main` preserves the
individual conventional commits, so each one is attributed to the package it
touches. The merge commit itself is not a release entry.

## Release lifecycle

### Routine independent release

1. Merge completed, Conventional-Commit-titled topic pull requests into
   `develop` with a squash merge.
2. Merge `develop` into `main` with a merge commit. This is a human action; the
   automation does not promote branches.
3. The `Release` workflow runs on the `main` push and opens one Release Pull
   Request per package with releasable changes. It creates no tag or release yet.
4. Review the proposed version, changelog, package version, lockfile, and
   manifest entry.
5. Confirm the required checks pass (`build`, `Validate PR title`,
   `Validate PR Source Branch`, `Release bootstrap check`), then **merge the
   Release Pull Request with a merge commit**.
6. Release Please creates exactly one component tag and one published release
   for that package and updates only that package's artifacts.
7. Back-merge `main` into `develop` to align versions and changelogs.

If both packages have releasable changes, two separate Release Pull Requests
appear. Merge each independently; merging one does not merge, tag, or release the
other.

### Dry run (before the first release and as a preflight)

The dry run is local, read-only, and requires a read-capable GitHub token. It
must propose `frontend-v1.0.0` and `backend-v1.0.0` and write nothing.

```sh
GITHUB_TOKEN=<read-token> npm run release:dry-run
# or: RELEASE_PLEASE_TOKEN=<read-token> npm run release:dry-run
```

Never commit, paste, or echo the token. Verify that nothing was written:

```sh
git ls-remote --heads origin 'release-please*'   # no new refs
git tag --list 'frontend-v*' 'backend-v*'        # empty before the first release
```

### First-release checklist (1.0.0 bootstrap)

Before the first release:

- [ ] `.release-please-manifest.json` records `{"frontend":"0.0.0","backend":"0.0.0"}`.
- [ ] `release-please-config.json` carries an independent `"release-as": "1.0.0"`
      for both `frontend` and `backend`.
- [ ] `frontend/package.json`, `backend/package.json`, and their lockfile version
      fields are `0.0.0`.
- [ ] The owner-only settings are configured (see
      [Owner-only settings](#owner-only-settings)).
- [ ] `npm run release:validate` and `npm run test:release` pass locally.
- [ ] The dry run proposes both 1.0.0 releases and writes nothing.

Then:

1. Merge `develop` (with the releasable changes) into `main` with a merge commit.
2. Review and human-merge the **frontend** Release Pull Request.
3. Confirm a single `frontend-v1.0.0` tag and one published release, with no
   `backend/**` change.
4. Remove **only** the frontend `release-as` in a reviewed change and merge it
   before re-evaluating the backend Release Pull Request. This staged cleanup is
   required: the cleanup revision passes the bootstrap check even though the
   frontend tag exists.
5. Merge the **backend** Release Pull Request, then remove the backend
   `release-as` in a reviewed change.
6. Confirm both checks pass and the root stays `0.0.0` with no root changelog,
   tag, or release.

A combined cleanup of both pins after both releases is acceptable **only** when
no Release Pull Request remains open. The staged sequence is the default because
an open second Release Pull Request would otherwise retain the first package's
pin and fail the guard.

See [Quickstart §5](../specs/010-release-please-release-management/quickstart.md)
for the scripted walkthrough.

## Bootstrap guard: `Release bootstrap check`

`scripts/release/bootstrap-check.js` is a read-only required check. It evaluates
the pull-request **head revision's** configuration, manifest, and full tag list:

| Revision state | Result |
| --- | --- |
| Package has `release-as` and a matching component tag exists | Fail (exit 1), names the package, pin, and tag |
| Package has no `release-as` | Pass (exit 0) |
| Package has `release-as` but no matching tag | Pass (exit 0) |
| Malformed/unreadable config or manifest, key mismatch, invalid semver | Fail closed (exit 2) |
| Tag list unavailable or shallow checkout | Fail closed (exit 2) |

Because it evaluates the head revision, a cleanup pull request that removes the
pin **passes** even though the tag already exists. A failure creates no tag or
release. The check is safe to run on every revision and never writes.

## Verification

After a release, confirm:

- `git tag --list 'frontend-v*'` (or `'backend-v*'`) shows exactly one new tag
  for the released package and none for the other.
- The release diff against the pre-release `main` contains only the released
  package's `package.json`, `package-lock.json`, `CHANGELOG.md`, and its manifest
  entry.
- The GitHub release is published, non-draft, and non-prerelease.
- The root remains `0.0.0`.

## Failure behavior and troubleshooting

| Symptom | Meaning | Action |
| --- | --- | --- |
| Release Please ran on `develop` | Trigger regression (contract W-04) | It must only run on `main` pushes and `main` dispatches. Fix the workflow. |
| Duplicate 1.0.0 proposal while a tag exists | Bootstrap guard regression | Do not merge. Finish the staged cleanup. |
| `Release bootstrap check` fails naming a released package | Its cleanup is still pending | Remove that package's `release-as` in a reviewed change, then re-evaluate. |
| Local and CI disagree on a message | Grammar drift | Only the root `commitlint.config.js` may be used. Run `npm run test:release`. |
| `backend/**` changed by a frontend release | Packaging violation | Verify `separate-pull-requests` and package keys; do not proceed. |
| Release workflow fails on missing credentials | App secrets absent/invalid | Configure `RELEASE_PLEASE_APP_ID` and `RELEASE_PLEASE_APP_PRIVATE_KEY`. Never fall back to the workflow token. |
| Dry run writes a ref | It was not run with `--dry-run` | Stop and verify with `git ls-remote` / `git tag --list`. |

Re-running the release workflow is safe and idempotent. Its concurrency group is
non-cancelling, so a queued run does not cancel an in-progress release.

## Deployment lifecycle and runbook

Deployment is release-gated, fail-closed, component-isolated, and requires human
approval. The repository configuration is in `.github/workflows/deploy.yml`,
`frontend/wrangler.jsonc`, `frontend/public/_headers`, and `render.yaml`; the
tools are under `scripts/deploy/`. Cloudflare Workers with static assets hosts
the frontend and a Render Blueprint Web Service hosts the backend
([ADR 0015](./adr/0015-deployment-and-hosting.md)).

### Triggers

| Trigger | Behavior |
| --- | --- |
| GitHub `release` event of type `published` for `frontend-vMAJOR.MINOR.PATCH` or `backend-vMAJOR.MINOR.PATCH` | Runs the matching `verify-*` then `deploy-*` path only. |
| `workflow_dispatch` on `refs/heads/main` with `component` (`frontend`/`backend`) and exact published `tag` | Redeploy or rollback path; repeats verification and approval. |
| Push, pull request, tag push, schedule, `develop`, topic branch, non-`main` dispatch | No deployment job runs. |
| Release tag with non-component prefix or malformed semver | No provider call; verification fails closed or no job runs. |

### Fail-closed release verification

`verify-frontend` and `verify-backend` check out `main` with full history and
tags (`fetch-depth: 0`, `fetch-tags: true`) and run
`node scripts/deploy/verify-release.js`. Before approval, build, or provider
mutation, verification requires all of:

- event is `release` published or `workflow_dispatch` on `refs/heads/main`;
- manual dispatch supplies both inputs, the component matches the tag prefix,
  and the tag matches the requested exact tag;
- tag matches `^<component>-v\d+\.\d+\.\d+$` (strict semver, no prerelease/build);
- a published, non-draft, non-prerelease GitHub release exists for that exact
  tag and its `tag_name` matches;
- the tag resolves uniquely to one commit and is not shallow, with `origin/main`
  available;
- the tag commit is equal to or an ancestor of `origin/main` (so an older
  published tag remains valid for rollback);
- `package.json` and both root/`packages[""]` lockfile versions at the tag
  commit equal the tag version;
- no read/API/parse data is missing. Missing data never defaults to pass.

The script exits `0` with JSON identity, `1` for verification failures with
stable codes, and `2` for read/runtime errors. The verified `commit`, `tag`, and
`version` become job outputs; deploy jobs check out that exact `commit`, never
the branch tip. Verification never creates, moves, edits, or deletes tags or
releases.

### Protected-environment human approval

`deploy-frontend` runs in protected GitHub environment `production-frontend` and
`deploy-backend` in `production-backend`. Each environment is owner-configured
with required human reviewers and deployment restricted to `main`. A rejected,
timed-out, or missing approval performs no build artifact publication and no
provider mutation; the previous deployment remains live. There is no
auto-approval, bypass, or automatic promotion.

### Credentials and secret isolation

| Job | Environment | Allowed credentials/variables | Forbidden |
| --- | --- | --- | --- |
| `verify-*` | none | read-only `GITHUB_TOKEN` | Cloudflare/Render credentials |
| `deploy-frontend` | `production-frontend` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` secrets (step-scoped); public `VITE_API_BASE_URL`, `PRODUCTION_FRONTEND_ORIGIN` variables | Render credentials/backend env; provider tokens in the build or smoke step |
| `deploy-backend` | `production-backend` | `RENDER_API_KEY` secret and `RENDER_SERVICE_ID` variable (step-scoped); public `PRODUCTION_BACKEND_URL`, `PRODUCTION_FRONTEND_ORIGIN` variables | Cloudflare credentials; `VITE_API_BASE_URL`; provider tokens in the build or smoke step |

Each deploy job first runs a fail-closed credential preflight. Missing or empty
`CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` (frontend) or
`RENDER_API_KEY`/`RENDER_SERVICE_ID` (backend) fails before provider mutation,
prints no values, and falls back to no broader credential. Frontend builds
receive only the public `VITE_API_BASE_URL`; only public, non-sensitive `VITE_*`
values may ever enter the build or browser bundle. Secret values are never
committed, echoed, logged, written to artifacts, or exposed through job outputs.

### Backend health-check contract

`GET /api/health` is the Render health check path. It is unauthenticated and
returns HTTP `200`, `Content-Type: application/json`, body exactly
`{"status":"ok"}`, and `Cache-Control: no-store`, with no Open-Meteo, database,
authentication, or secret access. Non-200, timeout, or invalid output prevents
Render from promoting the new deploy, leaving the previous deploy serving.

Backend production configuration fails fast at startup when
`NODE_ENV=production` is not paired with exactly one exact HTTPS
`CORS_ALLOWED_ORIGINS` origin (no wildcard, multiple origins, localhost,
preview-labelled host, path, query, hash, userinfo, or trailing slash) and
`TRUST_PROXY=true`. Exact Cloudflare default hosting origins such as
`https://walday.<subdomain>.workers.dev` or `https://walday.pages.dev` are valid
when configured as the single production origin; preview-labelled hosts remain
rejected. Allowed origins receive the exact `Access-Control-Allow-Origin` plus
`Vary: Origin`; unknown origins receive no allow-origin header and still receive
`Vary: Origin`.

### Production origin placeholders

Exact production domains and URLs are owner-managed values and are not
committed. Before first deployment, configure these protected environment
variables with real HTTPS values:

- `PRODUCTION_FRONTEND_ORIGIN` — `https://<frontend-production-origin>`
- `PRODUCTION_BACKEND_URL` — `https://<backend-production-origin>`
- `VITE_API_BASE_URL` — the same public `https://<backend-production-origin>`
  API base URL (or documented API base path prefix), with no secrets
- `CORS_ALLOWED_ORIGINS` in Render — `https://<frontend-production-origin>`

### SPA fallback and caching

`frontend/wrangler.jsonc` publishes `./dist` as Worker static assets with
`not_found_handling: single-page-application`, so direct navigation to any
client-side route returns `index.html` with HTTP `200`. A minimal
`frontend/worker.js` entry forwards unmatched requests to the `ASSETS` binding so
deploys always replace any pre-existing Worker script and apply the same SPA
fallback behavior. `frontend/public/_headers` sets the catch-all HTML/SPA
fallback to `Cache-Control: no-cache, must-revalidate` first, then overrides
`/assets/*` with `! Cache-Control` followed by
`Cache-Control: public, max-age=31536000, immutable`. Cloudflare joins headers
from matching rules, so the detach directive is required for hashed assets to
receive only the immutable cache policy; the narrow asset rule is ordered after
the catch-all rule. No preview deployments or preview origins are configured.

### Post-deploy verification

After provider deployment, the workflow runs
`node scripts/deploy/smoke-check.js --component <component>` with only protected
public URLs:

- **Frontend:** root and `/tasks` deep link return `200` HTML; HTML/fallback
  cache headers include `no-cache` or `must-revalidate`; a referenced hashed
  `/assets/*` asset returns `200` with `public`, `max-age >= 31536000`, and
  `immutable`; the configured `VITE_API_BASE_URL` appears in built JavaScript.
- **Backend:** `/api/health` returns `200`, JSON, exact body, and `no-store`;
  the configured frontend origin receives the exact `Access-Control-Allow-Origin`
  plus `Vary: Origin`; a disallowed/localhost origin receives no allow-origin
  header and retains `Vary: Origin`.

All checks are timeout-bounded and fail closed. Smoke steps never receive
provider credentials.

### Failure behavior and rollback

- Provider credential or verification failures stop before approval, build, or
  provider mutation.
- Build failure stops before provider mutation.
- Render health-check failure prevents promotion; the previous deployment stays
  live.
- On post-deploy smoke failure after a new version was published, the workflow
  attempts provider restoration using the previously captured Cloudflare
  deployment/version or Render active deploy ID, then always fails the job.
- If automatic restoration is unavailable or fails, use the documented manual
  rollback: restore the previous Cloudflare Worker version in Cloudflare, or
  redeploy the previous live Render deploy via the Render dashboard/API.
- Primary rollback (also works independently for each component): dispatch
  `Deploy` on `main` with `component` and an older published tag whose commit is
  still an ancestor of `main`. Verification, approval, and exact-tag-commit build
  repeat; tags and releases are never modified.

### Idempotent redeploy and retention

Re-running the workflow for the same published tag, or dispatching the same
component/tag on `main`, repeats the same verification, approval, exact-commit
build, and smoke gates and serves the same artifact/behavior with no tag or
release mutation. Concurrency groups `deploy-frontend-production` and
`deploy-backend-production` use `cancel-in-progress: false`, serializing runs per
component without cancelling an in-progress promotion. Published releases and
component tags are retained immutably indefinitely; rollback never depends on
expiring CI artifacts, and provider deployment/version history remains available
per provider retention.

## Repository changes vs. owner-only settings

The repository contains the release and deploy workflows, `wrangler.jsonc`,
`_headers`, `render.yaml`, verification/smoke/render-deploy tooling and offline
tests, environment validation/examples, hooks, and documentation. It **does
not** and cannot configure GitHub protection, environments, secrets, provider
accounts, DNS, or policies. The following are **owner-only external settings**.
Nothing here is automated, and the repository makes no claim that it is.

## Owner-only settings

Configure these in GitHub and the provider dashboards by a repository owner:

- **GitHub App and permissions:** create and install an App with Contents, Pull
  Requests, and Issues read/write access, and allow it to create component tags.
- **Repository secrets:** store `RELEASE_PLEASE_APP_ID` and
  `RELEASE_PLEASE_APP_PRIVATE_KEY`. The release workflow fails closed when either
  is missing.
- **Branch protection and required checks on `develop` and `main`:** require
  `build`, `Validate PR title`, and `Release bootstrap check`. `Validate PR title`
  enforces on `develop` and reports success with a notice on other bases;
  `Release bootstrap check` applies to pull requests targeting both branches.
  On `main`, also require `Validate PR Source Branch`, which applies to pull
  requests targeting `main` and reports success with a notice on `develop` and
  other bases. The reviewer count is an owner choice.
- **Tag rulesets:** protect `frontend-v*` and `backend-v*` from updates and
  deletion, while allowing creation by the release App.
- **`main` merge policy:** allow merge commits and forbid auto-merge.
- **Actions policy:** keep the default `GITHUB_TOKEN` read-only and permit only
  the actions in use (`actions/checkout`, `actions/setup-node`,
  `actions/create-github-app-token`, `googleapis/release-please-action`), plus
  the pinned Wrangler CLI used by `Deploy`.
- **Source-branch validation required check:** repository files provide the
  automated read-only `Validate PR Source Branch` workflow and offline tests,
  enforcing that pull requests targeting `main` come only from `develop` or the
  two exact Release Please head branches. Selecting `Validate PR Source Branch`
  as a required check on `main`, configuring branch protection/rulesets, and
  selecting reviewers remain owner-only GitHub settings. Existing checks
  `build`, `Validate PR title`, and `Release bootstrap check` keep their names
  and behavior; no duplicate source-branch check is configured by repository
  files.
- **Protected deployment environments:** create `production-frontend` and
  `production-backend` in GitHub with required human reviewers and deployment
  restricted to `main`. Never enable auto-approval or bypass. Store the
  `production-frontend` secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
  and variables `VITE_API_BASE_URL`, `PRODUCTION_FRONTEND_ORIGIN`; store the
  `production-backend` secret `RENDER_API_KEY` and variables
  `RENDER_SERVICE_ID`, `PRODUCTION_BACKEND_URL`, `PRODUCTION_FRONTEND_ORIGIN`.
  Record the real HTTPS production origins before first deployment (use the
  documented placeholders until then).
- **Cloudflare frontend setup:** owner-managed Cloudflare account, Worker name
  (`walday` in `wrangler.jsonc`), custom domain/DNS,
  least-privilege API token scoped to that account and Worker deployment, and
  no preview deployments.
- **Render backend setup:** create the Blueprint Web Service from `render.yaml`
  with owner-chosen plan/region/workspace/service name; keep provider
  auto-deploy off; set the single exact HTTPS `CORS_ALLOWED_ORIGINS` value
  (`sync: false` in the Blueprint), `NODE_ENV=production`, `TRUST_PROXY=true`,
  Node.js 24, and health check `/api/health`; keep secret values in Render
  environment configuration and never commit them.
