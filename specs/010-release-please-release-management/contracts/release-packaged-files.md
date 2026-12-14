# Contract — Files a Release May Modify

The release action runs on `main` and MUST modify only these paths for the released package. No application source, configuration outside this list, or other package's files may change.

| Package | Allowed artifacts |
|---|---|
| `frontend` | `frontend/package.json`, `frontend/package-lock.json`, `.release-please-manifest.json` (frontend entry), `frontend/CHANGELOG.md` |
| `backend` | `backend/package.json`, `backend/package-lock.json`, `.release-please-manifest.json` (backend entry), `backend/CHANGELOG.md` |

## Invariants

| ID | Invariant |
|---|---|
| P-01 | Releasing `frontend` produces zero changes to `backend/**` version, lockfile, changelog, tag, or release, and vice versa. |
| P-02 | `release-please-config.json` is not rewritten by a release. |
| P-03 | The root `package.json`, root lockfile, and root version `0.0.0` are never modified by a release. |
| P-04 | Exactly one component tag and one published, non-draft, non-prerelease release are created per merged Release Pull Request. |
| P-05 | Tags and releases are immutable: no update, deletion, recreation, force-push, or transition to draft/prerelease. |
| P-06 | No build artifact, deployment, hosting change, or production environment value is produced. |

## Verification

After a release, `git diff` against the pre-release `main` MUST contain only the released package's four artifacts. `git tag --list "<component>-v*"` MUST show exactly one new tag for that package and none for the other.
