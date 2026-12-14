# Contract — Release Configuration and Manifest

## Files

- `release-please-config.json` (repository root)
- `.release-please-manifest.json` (repository root)

## Required configuration shape

```json
{
  "$schema": "https://raw.githubusercontent.com/googleapis/release-please/main/schemas/config.json",
  "separate-pull-requests": true,
  "include-component-in-tag": true,
  "tag-separator": "-",
  "changelog-sections": [
    { "type": "feat", "section": "Features" },
    { "type": "fix", "section": "Bug Fixes" },
    { "type": "perf", "section": "Performance Improvements" },
    { "type": "docs", "hidden": true },
    { "type": "style", "hidden": true },
    { "type": "test", "hidden": true },
    { "type": "build", "hidden": true },
    { "type": "ci", "hidden": true },
    { "type": "chore", "hidden": true },
    { "type": "refactor", "hidden": true }
  ],
  "packages": {
    "frontend": { "release-type": "node", "release-as": "1.0.0" },
    "backend": { "release-type": "node", "release-as": "1.0.0" }
  }
}
```

## Invariants

| ID | Invariant |
|---|---|
| C-01 | Exactly two package keys: `frontend`, `backend`. No `.`/root, workspace, or linked-versions entry. |
| C-02 | `separate-pull-requests` is `true`; each package gets its own Release Pull Request. |
| C-03 | Component tags are `frontend-vMAJOR.MINOR.PATCH` and `backend-vMAJOR.MINOR.PATCH`. |
| C-04 | Changelog renders only `feat`, `fix`, `perf`; the listed hidden types and every unlisted type (including `revert`) never render. |
| C-05 | Root stays private at `0.0.0`; no root changelog, tag, or release. |
| C-06 | Each `release-as` is a strict `MAJOR.MINOR.PATCH`; removal is staged per package after that package's first release. |

## Manifest shape

```json
{ "frontend": "0.0.0", "backend": "0.0.0" }
```

Manifest keys MUST equal the configured package set; values MUST be strict semantic versions. Mismatch is a validation failure.

## Validation command

`node scripts/release/validate.js` (invoked by `npm run test:release`) exits `0` only when both files match this contract, and prints each violated invariant to stderr otherwise. It performs no network access and writes nothing.
