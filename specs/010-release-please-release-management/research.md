# Phase 0 Research — Release Management with Release Please

All Technical Context unknowns are resolved. Each decision records rationale and rejected alternatives.

## R1. Release automation tool and version

**Decision**: Use `googleapis/release-please-action@v4` with manifest mode, pinned at the v4 major line, backed by the `release-please` CLI major supported by that action (v17) for the documented dry run.

**Rationale**: v4 is the current manifest-mode action with native support for multiple packages, separate pull requests, component tags, and per-package `release-as`. Manifest mode is required by FR-001. Pinning the action to `@v4` keeps major-line upgrades deliberate per Principle XX.

**Alternatives considered**: `google-github-actions/release-please-action@v3` (superseded, different input names); a hand-written tagging workflow (reimplements changelog/version derivation and risks divergence).

## R2. Configuration and manifest file names

**Decision**: `release-please-config.json` and `.release-please-manifest.json` at the repository root, referenced explicitly by both the action and the CLI.

**Rationale**: These are Release Please's canonical manifest-mode file names. FR-016 names `.release-please-manifest.json` explicitly; keeping the config at the root matches FR-011 ("repository-root configuration and manifest files").

**Alternatives considered**: Renaming to a custom file requires passing `config-file`/`manifest-file` everywhere and diverges from tooling defaults and documentation.

## R3. Package definition and independent release streams

**Decision**: Two packages keyed by path — `"frontend"` and `"backend"` — each `release-type: "node"`; `separate-pull-requests: true`; the root is not present in `packages` and stays `private` at `0.0.0`.

**Rationale**: Path-keyed packages make Release Please update `frontend/package.json`, `frontend/package-lock.json`, and `frontend/CHANGELOG.md` only. `separate-pull-requests: true` satisfies FR-004 for simultaneous releasable changes. Excluding the root satisfies FR-001 and FR-007.

**Alternatives considered**: A workspace or linked-versions group (forbidden by FR-001); a single package at the root (violates independent versions and root exclusion).

## R4. Component tag format

**Decision**: `include-component-in-tag: true` with `tag-separator: "-"`, yielding `frontend-v1.0.0` and `backend-v1.0.0`.

**Rationale**: Release Please joins `<component><separator>v<version>`. With the package key as component and `-` separator, the output matches FR-003 exactly, including parsed versions. Because both packages share `v` after the separator, the component prefix is the only discriminator, so tag matching must be prefix-based per package.

**Alternatives considered**: `tag-separator: "/"` or default `-` without `include-component-in-tag` (would produce `v1.0.0` and collide between packages).

## R5. Changelog visibility

**Decision**: Declare `changelog-sections` explicitly: visible `feat` → Features, `fix` → Bug Fixes, `perf` → Performance Improvements; `docs`, `style`, `test`, `build`, `ci`, `chore`, `refactor` set `hidden: true`; every other type, including `revert`, is omitted so it cannot appear.

**Rationale**: Release Please only renders declared types (or its defaults); an explicit list makes FR-006 exact and prevents default sections such as `deps`/`revert` from leaking. Hidden entries are declared for the named types so their commits still parse without appearing.

**Alternatives considered**: Relying on defaults (adds unwanted sections); a post-processing changelog filter (duplicated logic, fragile).

## R6. Bootstrap mechanics

**Decision**: `.release-please-manifest.json` records `{"frontend":"0.0.0","backend":"0.0.0"}`; each package config carries `"release-as": "1.0.0"`. Package `package.json` files and both lockfile root version fields stay `0.0.0` until the first release.

**Rationale**: Per-package `release-as` yields independent 1.0.0 proposals and survives independent release timing. Manifest `0.0.0` keeps the baseline honest. This matches FR-016 and the dry-run expectation in FR-017.

**Alternatives considered**: A single root `release-as` (cannot express two independent pins); `bump-minor-pre-major` (does not force 1.0.0).

## R7. Dry run

**Decision**: Add `scripts/release/dry-run.js`, exposed as root script `release:dry-run`, that invokes the pinned `release-please` CLI `release-pr --dry-run` against `develop` with a read-capable token passed via environment (never logged), then prints an explicit "no refs were written" summary by comparing before/after remote refs is unnecessary because `--dry-run` performs no pushes.

**Rationale**: A single documented command satisfies FR-017 and is reproducible locally. The CLI `--dry-run` prints the proposed release PR content without creating branches, PRs, tags, or releases.

**Alternatives considered**: Running the Action in dry-run mode (Action is main-only and server-side); a bespoke planner (duplicates Release Please versioning logic).

## R8. GitHub App authentication

**Decision**: Mint an installation token with `actions/create-github-app-token@v1` from `RELEASE_PLEASE_APP_ID` and `RELEASE_PLEASE_APP_PRIVATE_KEY`, pass it as the action `token`, and add a preflight step that fails the job when either secret is empty.

**Rationale**: FR-010 requires the App token and fail-closed behavior; the App token also lets releases trigger future downstream workflows. The preflight step makes the failure explicit rather than relying on a downstream error message.

**Alternatives considered**: `GITHUB_TOKEN` (cannot trigger downstream workflows; prohibited by FR-010); a personal access token (over-broad, harder to rotate).

## R9. Workflow split and triggers

**Decision**: Three additive workflows: `release-please.yml` (`push` to `main`, `workflow_dispatch` guarded to `main`, non-cancelling concurrency, `permissions: contents: read` at workflow level), `pr-title.yml` (`pull_request` types `opened, reopened, edited, synchronized`), and `release-bootstrap.yml` (same pull-request types, read-only, full-history checkout of the PR head SHA with tags).

**Rationale**: Separating the release workflow keeps its triggers exactly `main` (FR-009). Separate check workflows keep every pull-request revision evaluated (FR-019/FR-026) without modifying `ci.yml` job names (FR-049). Non-cancelling concurrency satisfies FR-013.

**Alternatives considered**: One omnibus workflow (trigger set would violate FR-009 or FR-049); `pull_request_target` for the guard (extra privilege and risk; `pull_request` with head-SHA checkout is sufficient and read-only).

## R10. Bootstrap check implementation

**Decision**: `scripts/release/bootstrap-check.js` reads the config and manifest from the evaluated revision, validates structure (exactly `frontend`/`backend`, no root package, matching manifest keys, strict semver), enumerates tags for the evaluated revision, and fails when a package has an effective `release-as` and any tag matching `^<component>-v<semver>$` exists. Unreadable files or an unavailable tag list exit non-zero (fail closed). Output names each package, pin, and matching tags.

**Rationale**: Satisfies FR-019 through FR-022. Because it evaluates the PR head revision, the cleanup pull request passes even though tags exist (FR-020). Strict prefix matching follows FR-003 and the R4 tag shape.

**Alternatives considered**: Reusing Release Please internals (not exposed for guard semantics); checking the base branch (would fail the cleanup PR, violating FR-020); read-only API tag listing (extra network dependency and rate-limit exposure).

## R11. Shared commit grammar

**Decision**: A single root `commitlint.config.js` extending `@commitlint/config-conventional` is the only grammar. The `commit-msg` hook runs `npx commitlint --edit`, the PR-title workflow pipes the title into `npx commitlint --config commitlint.config.js`, and the test suite lints a shared corpus through the same configuration using `@commitlint/core` with that config. Tests assert local and CI acceptance match for every corpus entry the title channel can represent.

**Rationale**: One config removes grammar drift (FR-024/FR-027/FR-029). `!` in headers and both `BREAKING CHANGE:`/`BREAKING-CHANGE:` footers are handled by the conventional parser preset included in config-conventional. The title check can carry a header and footer, while the commit channel can carry full bodies.

**Alternatives considered**: Hand-written regex validation (drifts, cannot express footers); two configs (violates the single-grammar requirement).

## R12. PR-title check behavior

**Decision**: `pr-title.yml` runs on the four PR events. When `github.base_ref != develop` it emits a success step with a notice; when the title is empty it fails; otherwise it lints and fails with the commitlint report. It never edits, approves, or merges.

**Rationale**: Satisfies FR-026, FR-027, FR-030 and re-evaluates title edits. Success-with-notice for other bases keeps the check eligible as a required check across both target branches without blocking `main` Release Pull Requests.

**Alternatives considered**: Only running on `develop` (a required check that never reports on `main` PRs blocks merges); failing on non-`develop` bases (would block Release Pull Requests).

## R13. Release tooling layout and testing

**Decision**: `scripts/release/` split by concern (`constants`, `config`, `manifest`, `tags`, `messages`, `bootstrap-check`, `dry-run`) with `scripts/release/tests/*.test.js` run by `node --test`. Root script `test:release` is added; the existing `build` job gains one additive step `npm run test:release`.

**Rationale**: FR-036/FR-037 require dependency-free Node built-ins and `node:test` with no network and no writes. Splitting by concern matches Principle I. One additive CI step preserves the `build` job name (FR-049) and fails the required check (FR-038).

**Alternatives considered**: Vitest for release tooling (adds a dependency and conflicts with FR-036); a separate CI job (allowed by spec, but an additive step keeps the existing required check authoritative).

## R14. Documentation and external settings

**Decision**: Create `docs/release-management.md`, `docs/ci.md`, ADR 0014, a pull-request template, and update `README.md` and `AGENTS.md`. Owner-only settings are a separate checklist (App and secrets, branch protection and required checks on `develop`/`main`, tag rulesets protecting component tags and allowing App creation, `main` merge-commit policy without auto-merge, read-only default token Actions policy).

**Rationale**: Satisfies FR-040 through FR-045. Separating repository changes from external settings prevents any claim that protection is automated (FR-044). ADR 0014 records rejected alternatives per Principle XV.

**Alternatives considered**: Documenting settings as code (out of scope; no IaC stack approved); adding automated source-branch validation (explicitly excluded by FR-033).
