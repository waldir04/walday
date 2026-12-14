# Phase 1 Data Model — Release Management with Release Please

This feature has no database. The "data model" is the set of repository configuration files, derived artifacts, and check results that the release tooling reads and produces. All release tooling operates on these structures read-only, except the documented dry run which writes nothing and the release action which writes only the files listed in `contracts/release-packaged-files.md`.

## Entity: Release Configuration

Represents `release-please-config.json` at the repository root.

| Field | Type | Rules |
|---|---|---|
| `packages` | object keyed by package path | MUST contain exactly `frontend` and `backend`; MUST NOT contain `.` or the repository root. FR-001. |
| `separate-pull-requests` | boolean | MUST be `true`. FR-004. |
| `include-component-in-tag` | boolean | MUST be `true`. FR-003. |
| `tag-separator` | string | MUST be `"-"`. FR-003. |
| `changelog-sections` | array | Visible: `feat`, `fix`, `perf`. Hidden: `docs`, `style`, `test`, `build`, `ci`, `chore`, `refactor`. No other type, including `revert`, may render. FR-006. |
| `packages.frontend.release-type` | string | MUST be `"node"`. |
| `packages.backend.release-type` | string | MUST be `"node"`. |
| `packages.*.release-as` | string, optional | During bootstrap MUST be `"1.0.0"` for each package; removed by staged cleanup after that package's first release. FR-016/FR-018. |

**Validation** (FR-021): parseable JSON; exactly the two supported package keys; no root package; no workspace or linked-versions group; each `release-as`, when present, is strict `MAJOR.MINOR.PATCH`.

**State transitions**: `bootstrap` (both pins present) → `frontend-cleaned` (frontend pin removed after first frontend release) → `backend-cleaned` (backend pin removed after first backend release) → `steady-state` (no pins). A pin removal is one reviewed change per package; combined cleanup is allowed only when no Release Pull Request remains open.

## Entity: Release Manifest

Represents `.release-please-manifest.json`.

| Field | Type | Rules |
|---|---|---|
| `frontend` | string | Strict `MAJOR.MINOR.PATCH`. `0.0.0` before the first release; updated only by the release action. FR-016. |
| `backend` | string | Strict `MAJOR.MINOR.PATCH`. `0.0.0` before the first release; updated only by the release action. FR-016. |

**Validation**: parseable JSON; keys MUST exactly match the configured package set (no missing entry, no extra entry); values MUST be valid semantic versions. Missing, unreadable, or mismatched manifest fails the bootstrap check closed (FR-021).

## Entity: Release Package

One independently versioned application.

| Field | Type | Rules |
|---|---|---|
| `name` | `"frontend"` \| `"backend"` | Fixed literal union in tooling constants. |
| `path` | `"frontend/"` \| `"backend/"` | Matches the configuration package key. |
| `tagPrefix` | `` `${name}-v` `` | Derived; MUST NOT be configured ad hoc elsewhere. |
| `version` | semver string | Read from the manifest entry; `0.0.0` at bootstrap. |
| `pin` | semver string \| null | Effective `release-as`, if present. |

**Derived artifact ownership** per package: `package.json`, `package-lock.json`, `CHANGELOG.md`, and one manifest entry. Releasing one package MUST NOT touch the other package's artifacts (FR-002, FR-003, SC-006).

## Entity: Component Tag

An immutable git tag created only by merging that package's Release Pull Request.

| Field | Type | Rules |
|---|---|---|
| `component` | `"frontend"` \| `"backend"` | Parsed from the prefix before `-v`. |
| `version` | semver string | Parsed after `-v`; strict `MAJOR.MINOR.PATCH`, no prerelease or build metadata for releases (FR-005). |
| `name` | string | Exactly `frontend-vMAJOR.MINOR.PATCH` or `backend-vMAJOR.MINOR.PATCH` (FR-003). |

**Parsing rule**: a tag satisfies a package only when it matches `^<component>-v<semver>$`. Unexpected prefix, missing component, or invalid semver does not satisfy the match and is reported (Edge Cases). Tags are immutable: never moved, deleted, recreated, or force-pushed (FR-014).

## Entity: Bootstrap Pin

The per-package `release-as: 1.0.0` value.

| Field | Type | Rules |
|---|---|---|
| `component` | `"frontend"` \| `"backend"` | Owning package. |
| `value` | semver string | `1.0.0`. |
| `effective` | boolean | True when the value is present in the evaluated revision's config. |
| `removedAfterRelease` | boolean | True once the reviewed cleanup removed it for that package. |

**Lifecycle**: present only until that package's first release is complete and its cleanup is merged (FR-016, FR-018, FR-035).

## Entity: Bootstrap Check Result

The pass/fail outcome produced by `scripts/release/bootstrap-check.js` for an evaluated pull-request revision.

| Field | Type | Rules |
|---|---|---|
| `status` | `"pass"` \| `"fail"` | Fail when any package has an effective pin and a matching component tag; pass otherwise (FR-019). |
| `revision` | string | The evaluated PR head SHA. |
| `packages[]` | array | One entry per configured package. |
| `packages[].component` | string | Package name. |
| `packages[].pin` | string \| null | Remaining `release-as`, if any. |
| `packages[].matchingTags` | string[] | Component tags found for the evaluated revision. |
| `errors[]` | string[] | Structural or read failures; any error forces `fail` (fail closed). |

**Rules**: the check evaluates the PR head revision's config, manifest, and full tag list, so a cleanup PR passes even when the tag exists (FR-020). A failure names package, pin, and existing tag and creates no tag or release (FR-022). Output MUST NOT include secrets.

## Entity: Conventional Message

A commit subject or pull-request title evaluated by the single commitlint grammar.

| Field | Type | Rules |
|---|---|---|
| `type` | literal from config-conventional | Must be an allowed type for history; changelog visibility is separate (FR-006). |
| `scope` | string, optional | Parenthesized. |
| `breaking` | boolean | Signaled by `!` in the header or a `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer (FR-027). |
| `subject` | string | Non-empty. |
| `footer` | string, optional | Carried by full commit bodies; the title channel carries a footer only where representable. |
| `channel` | `"commit"` \| `"pull-request-title"` | Determines whether body footers can survive. |

**Rules**: one root `commitlint.config.js` is the only grammar (FR-024). For squash-merged topic pull requests, `!` in the title is the reliable breaking marker (FR-028). The shared corpus test asserts identical acceptance between the local and CI channels for every message each channel can carry (FR-029, SC-009).

## Entity: Required Check

A status check required by owner-only branch protection.

| Field | Type | Rules |
|---|---|---|
| `name` | `"build"` \| `"Validate PR title"` \| `"Release bootstrap check"` | Stable names; existing `build` preserved (FR-049). |
| `appliesTo` | `"develop"` \| `"develop+main"` | Title check enforces on `develop`, notices elsewhere; bootstrap check applies to both (FR-026, FR-019). |
| `events` | string[] | PR `opened`, `reopened`, `edited`, `synchronized`. |
| `configuredBy` | `"owner"` | External setting, not automated (FR-033, FR-044). |

## Entity: Owner-Only Setting

External GitHub configuration documented, never automated.

| Field | Type | Rules |
|---|---|---|
| `name` | string | GitHub App and write permissions; the two App secrets; branch protection and required checks; component-tag rulesets; `main` merge policy without auto-merge; read-only default token Actions policy. |
| `ownerManaged` | `true` | Documentation MUST NOT claim automation (FR-043, FR-044). |

## Relationships

```text
Release Configuration 1 ── * Release Package  (exactly 2)
Release Manifest      1 ── * Release Package  (keys must match config)
Release Package       1 ── * Component Tag    (prefix-scoped)
Release Package       0..1 Bootstrap Pin      (during bootstrap/cleanup)
Bootstrap Check Result * ── 1 evaluated revision
Conventional Message  * ── 1 commitlint configuration
Required Check        * ── 1 owner-only setting
```
