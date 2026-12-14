# Contract: Fail-Closed Release Verification

Entry point: `node scripts/deploy/verify-release.js` (module `scripts/deploy/verify-release.js`). Dependency-free ESM; pure core exported for offline tests; no writes, no network calls in tests, no tag/release mutation.

## Inputs (CLI arguments / collected facts)

- `--component frontend|backend`
- `--tag <candidate component tag>`
- `--event release|workflow_dispatch`
- `--ref <event ref>` (for dispatch must be `refs/heads/main`)
- `--dispatch-component <value>` (required for dispatch)
- Repository checkout facts (collected via Git plumbing):
  - shallow status (`git rev-parse --is-shallow-repository`)
  - `origin/main` availability
  - tag existence/uniqueness (`git for-each-ref refs/tags/<tag>` / `git rev-parse`), object type, peeled commit SHA
  - ancestry: tag commit is equal to or ancestor of `origin/main` (`git merge-base --is-ancestor <tagCommit> origin/main`)
  - package versions read from tag commit via `git show <tagCommit>:<path>`:
    - frontend: `frontend/package.json` `.version` and `frontend/package-lock.json` `.version` + `.packages[""].version`
    - backend: equivalent backend paths
- GitHub API facts (read-only `GITHUB_TOKEN`): release record for the tag/repository (presence, `tag_name`, `draft`, `prerelease`, published state). API failure/unavailability is a read error.
- Environment: repository slug (from GitHub Actions env) and token; no secrets are printed.

## Verification rules (all mandatory)

1. Event is `release` published or `workflow_dispatch` targeting `refs/heads/main`.
2. Manual dispatch requires component and tag inputs; component matches tag prefix; ref is `main`.
3. Tag matches `^<component>-v\d+\.\d+\.\d+$` (strict semver, no prerelease/build metadata) and belongs to the declared component.
4. Release exists for the tag and is published, non-draft, non-prerelease; release `tag_name` equals tag; API read succeeds.
5. Tag resolves uniquely to an immutable Git tag pointing to one commit; missing/ambiguous/moved tag or missing tag data fails closed.
6. Tag commit is reachable from `origin/main` (equal to or ancestor); `develop`/topic-only commits fail.
7. At that exact tag commit, package.json version and package-lock.json root/`packages[""]` version equal the tag version (both components checked for their own package).
8. Repository is not shallow; `origin/main`, tags, and all reads are available; otherwise fail closed.
9. No rule can default to pass on missing/unreadable data; unknown/malformed input fails.

## Output & exit codes

- Success: stdout JSON with `{ valid: true, component, tag, version, commit, failures: [] }`; exit code `0`.
- Verification failure (one or more rules above): stderr/human-readable failures with stable codes; exit code `1`; no build/provider call.
- Read/runtime/parse error: exit code `2`; treated as fail closed.
- Workflow consumes `component`, `tag`, `version`, `commit` from success output as job outputs; deploy jobs checkout `commit` exactly.

## Stable failure code groups (indicative)

`INVALID_EVENT`, `INVALID_REF`, `DISPATCH_INPUT_MISSING`, `DISPATCH_COMPONENT_MISMATCH`, `TAG_FORMAT_INVALID`, `TAG_COMPONENT_MISMATCH`, `RELEASE_MISSING`, `RELEASE_NOT_PUBLISHED`, `RELEASE_DRAFT`, `RELEASE_PRERELEASE`, `RELEASE_TAG_MISMATCH`, `RELEASE_API_ERROR`, `TAG_MISSING`, `TAG_AMBIGUOUS`, `TAG_RESOLUTION_ERROR`, `SHALLOW_REPOSITORY`, `ORIGIN_MAIN_MISSING`, `NOT_ANCESTOR_OF_MAIN`, `PACKAGE_VERSION_MISMATCH`, `LOCKFILE_VERSION_MISMATCH`, `PACKAGE_READ_ERROR`.

## Test requirements

Offline `node:test` cases cover at least: valid frontend and backend release; non-component tag; malformed semver/prerelease tag; draft/prerelease/missing release; tag/release mismatch; non-`main` ancestry; ancestor older release valid for rollback; shallow checkout; missing/ambiguous tag; package.json version mismatch; lockfile version mismatch; dispatch non-`main`; dispatch component/tag mismatch; dispatch valid published tag; API/read failures; unknown/malformed inputs. Tests inject facts and perform no network calls or repository writes.
