# ADR 0014: Release Management with Release Please

- **Status**: Accepted
- **Date**: 2026-12-14
- **Related**: Constitution Principles X (Independent Deployment), XI (Constants), XII (Security), XV (Documentation), XVI (Quality Gates), XX (Dependency Discipline); specification 010 (`specs/010-release-please-release-management/spec.md`); release guide (`docs/release-management.md`); CI reference (`docs/ci.md`)

## Context

Walday is a two-application repository without workspaces. `frontend/` is a Vite
and React SPA and `backend/` is an Express JSON API on Node.js 24; each owns its
`package.json` and `package-lock.json`. The root `package.json` is private at
`0.0.0` and only delegates scripts.

Before this decision there were no release tags, no GitHub Releases, no
commitlint configuration, no `commit-msg` hook, no pull-request title check, and
no release documentation. CI was one `build` job. Hosting and deployment are
deferred by both the constitution and the product overview, and the backend is
independently deployable.

Release automation derives versions and changelogs from commit history. The two
applications must be releasable independently, the first version must be a
deliberate `1.0.0`, and a human must authorize every release. The repository
root must never become a release unit.

## Decision

### Two independent packages, root excluded

- Release Please runs in manifest mode with exactly two path-keyed packages,
  `frontend` and `backend`, each `release-type: "node"`.
- `separate-pull-requests: true` produces one Release Pull Request per package
  even when both have releasable changes.
- The repository root is not a package anywhere. It stays private at `0.0.0`
  with no root version bump, changelog, tag, or release. No workspace or
  linked-version group is introduced.

### Component tags and published releases

- `include-component-in-tag: true` with `tag-separator: "-"` yields
  `frontend-vMAJOR.MINOR.PATCH` and `backend-vMAJOR.MINOR.PATCH`.
- Releases are published, non-draft, and non-prerelease. There is no prerelease
  channel, draft stage, hotfix branch, or release branch.
- Tags and releases are immutable: never moved, deleted, recreated, or
  force-pushed.
- Changelog visibility is explicit: `feat`, `fix`, and `perf` render; `docs`,
  `style`, `test`, `build`, `ci`, `chore`, and `refactor` are hidden; every other
  type, including `revert`, cannot render.

### Human merge authorization and GitHub App authentication

- A human merge of each Release Pull Request is the only authorization for that
  package's tag and release. Auto-merge is never configured, and no actor may
  bypass required checks.
- The single release workflow runs only on `main` pushes and `main` dispatches
  and authenticates with a GitHub App installation token minted from
  `RELEASE_PLEASE_APP_ID` and `RELEASE_PLEASE_APP_PRIVATE_KEY`
  (`actions/create-github-app-token@v1`). It fails closed when either secret is
  missing and never falls back to the workflow token.
- The workflow declares read-only default permissions, uses a non-cancelling
  concurrency group, and performs no build, verification, or deployment.

### Single commit grammar

- A root `commitlint.config.js` extending `@commitlint/config-conventional` is
  the only grammar. It drives the local `commit-msg` hook, the pull-request
  title check, and the shared test corpus.
- Topic pull requests are squash-merged, so the title becomes the commit subject
  release automation reads. Breaking changes must use `!` in the title; body-only
  footers may not survive the squash. `BREAKING CHANGE:` and
  `BREAKING-CHANGE:` footers remain valid wherever the channel carries a body.

### Bootstrap and staged cleanup

- Both manifest entries start at `0.0.0`, and each package carries its own
  `release-as: 1.0.0` pin. The documented dry run proposes both 1.0.0 releases and
  writes nothing.
- A required, read-only `Release bootstrap check` evaluates the pull-request head
  revision's configuration, manifest, and full tag list. It fails only when a
  package still has an effective pin and a matching component tag exists, and
  fails closed on structural or read failures, including a shallow checkout.
- Cleanup is staged per package: after a package's first release, a reviewed
  change removes that package's `release-as` before the other Release Pull
  Request is merged or re-evaluated. A combined cleanup is allowed only when no
  Release Pull Request remains open.

### Branch and merge policy

- Topic branch → `develop` uses squash; `develop` → `main` uses a merge commit;
  Release Pull Request → `main` uses a merge commit. `main` allows merge commits.
- Every human pull request to `main` originates from `develop`. The two exact
  Release Please head branches
  (`release-please--branches--main--components--frontend` and
  `...--components--backend`) are the only automation-created exceptions.
- The develop-only source rule, branch protection, required checks, and tag
  rulesets are owner-only external settings. No automated source-branch
  validation workflow is added.
- After each release, back-merging `main` into `develop` is recommended to align
  versions and changelogs; it is not a release gate.

### Documentation and deployment deferral

- `docs/release-management.md` is the operator guide, `docs/ci.md` the CI and
  required-check reference, a pull-request template records expectations, and
  `README.md` and `AGENTS.md` describe the process and conventions.
- Release-gated deployment is an explicit, unapproved follow-up. Its
  prerequisites are a hosting decision, a health-check contract, SPA fallback,
  the production CORS policy, and fail-closed release verification.

## Alternatives considered

- **A single package at the repository root**: rejected. It cannot express
  independent frontend and backend versions and violates the root-exclusion
  requirement.
- **A workspace or linked-versions group**: rejected. It couples the two release
  streams and contradicts independent release and deployment.
- **Merging the checks into the existing `ci.yml`**: rejected. It would either
  broaden the release workflow's triggers or alter existing job names; separate
  additive workflows preserve the `build` job and let each check run on the
  correct events.
- **`pull_request_target` for the bootstrap guard**: rejected. It adds privilege
  and risk; a `pull_request` workflow checking out the head SHA with full tag
  history is read-only and sufficient.
- **Evaluating the base branch instead of the pull-request head**: rejected. It
  would fail the cleanup pull request even though the pin is removed.
- **A hand-written regex or a second grammar for titles**: rejected. It drifts
  from the local hook; one commitlint configuration prevents divergence.
- **`GITHUB_TOKEN` or a personal access token for releases**: rejected. Workflow
  tokens cannot trigger future downstream workflows, and personal tokens are
  over-broad and hard to rotate.
- **`bump-minor-pre-major` instead of per-package `release-as`**: rejected. It
  does not force a deliberate `1.0.0`.
- **Documenting protection as code**: rejected. No infrastructure-as-code stack
  is approved; external settings stay explicitly owner-managed and separate from
  repository automation.
- **Deploying on release now**: rejected as out of scope. Hosting, health checks,
  SPA fallback, CORS, and verification are unresolved and belong to a later
  specification.

## Consequences

- Frontend and backend version, changelog, tag, and release independently; a
  release of one produces zero changes to the other.
- The first published version is deliberately `1.0.0`, and the bootstrap guard
  prevents a duplicate 1.0.0 proposal once a tag exists.
- One commit grammar removes local/CI drift; the `!` title marker is the reliable
  breaking signal through squash merges.
- Release tooling is dependency-free Node.js ESM under `scripts/release/` with
  `node:test` suites, adding no runtime dependency to either application.
- The repository cannot and does not automate branch protection, secrets,
  rulesets, or policies; owners must configure them, and the documentation says
  so explicitly.
- A published release authorizes nothing beyond the release record until
  deployment is separately specified and approved.
