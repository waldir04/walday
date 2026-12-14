# Release Management

Walday ships two independently versioned applications from one repository:

- `frontend/` — the Vite and React single-page application.
- `backend/` — the Express JSON API on Node.js 24.

This document is the operator guide for the release process. It covers the
release units, lifecycle, dry run, first 1.0.0 releases, staged bootstrap
cleanup, routine releases, verification, failure behavior, and the owner-only
GitHub settings that live outside the repository. The decision record is
[ADR 0014](./adr/0014-release-management.md); the CI and required-check
reference is [CI](./ci.md).

## Scope

Release management is repository tooling and CI configuration only. It changes
no application code, routing, API contract, or runtime dependency.

**Deployment is explicitly out of scope.** This process creates published
release records and immutable tags. A published release authorizes nothing
beyond the release record itself. See
[Deferred deployment follow-up](#deferred-deployment-follow-up).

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
   `Release bootstrap check`), then **merge the Release Pull Request with a merge
   commit**.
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

## Repository changes vs. owner-only settings

The repository contains the workflow, configuration, hooks, tooling, tests, and
this documentation. It **does not** and cannot configure GitHub protection,
secrets, rulesets, or policies. The following are **owner-only external
settings**. Nothing here is automated, and the repository makes no claim that it
is.

## Owner-only settings

Configure these in GitHub by a repository owner:

- **GitHub App and permissions:** create and install an App with Contents, Pull
  Requests, and Issues read/write access, and allow it to create component tags.
- **Repository secrets:** store `RELEASE_PLEASE_APP_ID` and
  `RELEASE_PLEASE_APP_PRIVATE_KEY`. The release workflow fails closed when either
  is missing.
- **Branch protection and required checks on `develop` and `main`:** require
  `build`, `Validate PR title`, and `Release bootstrap check`. `Validate PR title`
  enforces on `develop` and reports success with a notice on other bases;
  `Release bootstrap check` applies to pull requests targeting both branches.
  The reviewer count is an owner choice.
- **Tag rulesets:** protect `frontend-v*` and `backend-v*` from updates and
  deletion, while allowing creation by the release App.
- **`main` merge policy:** allow merge commits and forbid auto-merge.
- **Actions policy:** keep the default `GITHUB_TOKEN` read-only and permit only
  the actions in use (`actions/checkout`, `actions/setup-node`,
  `actions/create-github-app-token`, `googleapis/release-please-action`).
- **Develop-only source rule:** document and enforce that every human pull
  request to `main` comes from `develop`, with the two Release Please head
  branches as the only exceptions. This feature does not add an automated
  source-branch validation workflow.

## Deferred deployment follow-up

Release-gated deployment is an explicit, **unapproved** follow-up — not part of
this process. A future specification must first resolve:

1. The hosting decision for frontend and backend.
2. A health-check contract (backend endpoint and expected response).
3. SPA fallback behavior for direct navigation to client-side routes.
4. The production CORS policy and exact allowed frontend origin.
5. Fail-closed release verification (published release, exact tag commit,
   ancestry, and package version) before any build or deployment.

Until that follow-up is approved, a published Walday release authorizes nothing
beyond the release record itself.
