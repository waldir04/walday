# Quickstart — Validate Release Management

Runnable scenarios that prove the feature end-to-end. Details of each structure live in [data-model.md](./data-model.md) and [contracts/](./contracts/); this guide is for verification only.

## Prerequisites

- Node.js 24 (`cat .nvmrc`) and npm 11.
- Repository dependencies installed: `npm ci && npm ci --prefix frontend && npm ci --prefix backend`.
- For the dry run only: a read-capable GitHub token in `GITHUB_TOKEN` or `RELEASE_PLEASE_TOKEN`. Never commit or echo it.
- No tags or releases are created by any step below.

## 1. Configuration and manifest validation

```sh
npm run test:release
```

Expected: all `node:test` suites pass, including config/manifest validation, tag parsing, and bootstrap logic. No network calls and no repository writes.

## 2. Bootstrap guard — unit level

```sh
node --test scripts/release/tests/bootstrap-check.test.js
```

Expected cases pass:

| Revision state | Expected |
|---|---|
| Pin `1.0.0` + `frontend-v1.0.0` tag exists | exit `1`, names package, pin, tag |
| Pin removed, tag exists (cleanup PR head) | exit `0` |
| Pin `1.0.0`, no matching tag | exit `0` |
| Malformed config, missing manifest, mismatched keys | exit `2` (fail closed) |
| Tag list unavailable / shallow history | exit `2` (fail closed) |

## 3. Dry run on `develop`

```sh
GITHUB_TOKEN=<read-token> npm run release:dry-run
```

Expected: proposes `frontend-v1.0.0` and `backend-v1.0.0` with component tags and writes nothing. Confirm no new branch, pull request, tag, or release:

```sh
git ls-remote --heads origin 'release-please*'   # no new refs
git tag --list 'frontend-v*' 'backend-v*'        # empty before first release
```

## 4. Grammar parity

```sh
npm run test:release
```

Expected: the shared corpus accepts/rejects identically across the local and title channels, including `feat(api)!: ...`, `BREAKING CHANGE:` and `BREAKING-CHANGE:` footers, and invalid titles.

Manual spot check of the same configuration used by the hook and CI:

```sh
printf '%s\n' 'feat(test): valid' | npx commitlint --config commitlint.config.js      # success
printf '%s\n' 'bad title'         | npx commitlint --config commitlint.config.js      # failure
```

## 5. First-release and staged cleanup (owner-run, controlled branches)

1. Push a releasable frontend change through `develop` into `main`; confirm a separate frontend Release Pull Request appears with version `1.0.0`.
2. Merge it as a human after required checks pass; confirm exactly one `frontend-v1.0.0` tag and one published non-prerelease release, and that `backend/**` is untouched.
3. In a reviewed change, remove only the frontend `release-as`; confirm the bootstrap check passes on that PR head.
4. Merge, then repeat for the backend Release Pull Request; remove the backend `release-as` afterward; confirm both checks pass and the root stays `0.0.0` with no root changelog, tag, or release.

## 6. Required-check wiring (owner-only)

Confirm on GitHub that `build`, `Validate PR title`, and `Release bootstrap check` are required on the documented branches, tag rulesets protect component tags, and the App has the documented permissions. These are external settings and are verified in `docs/release-management.md`, not by repository automation.

## Failure signals

- Any release run on `develop` triggering Release Please: workflow trigger regression (contract W-04).
- A duplicate tag or a 1.0.0 proposal while a matching tag exists: bootstrap guard regression (contract B-01).
- Local and CI accepting different messages: grammar drift (contract T-05).
- Any `backend/**` diff from a frontend release, or root version change: packaging violation (contracts P-01/P-03).
