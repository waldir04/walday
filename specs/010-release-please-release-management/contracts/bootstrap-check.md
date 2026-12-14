# Contract — Release Bootstrap Check (`scripts/release/bootstrap-check.js`)

Read-only required check that evaluates a pull-request head revision.

## Invocation

```text
node scripts/release/bootstrap-check.js \
  --config release-please-config.json \
  --manifest .release-please-manifest.json \
  --revision <head-sha>
```

| Flag | Required | Meaning |
|---|---|---|
| `--config` | yes | Path to the evaluated revision's release config. |
| `--manifest` | yes | Path to the evaluated revision's manifest. |
| `--revision` | yes | PR head SHA; used for reporting and as the tag source (`git tag --list`). |

## Exit codes

| Code | Meaning |
|---|---|
| `0` | PASS — no package has an effective pin together with a matching component tag. |
| `1` | FAIL — at least one package has an effective pin and a matching tag. |
| `2` | ERROR — fail closed (unreadable/malformed config or manifest, key mismatch, unknown package, invalid semver, or tag list unavailable). |

Any non-zero exit MUST fail the required check. The check never creates a tag or release and never writes to the repository.

## Output (stdout, single JSON object)

```json
{
  "status": "pass",
  "revision": "<sha>",
  "packages": [
    { "component": "frontend", "pin": null, "matchingTags": ["frontend-v1.0.0"] },
    { "component": "backend", "pin": "1.0.0", "matchingTags": [] }
  ],
  "errors": []
}
```

- `status`: `"pass" | "fail"`.
- `packages[].pin`: remaining effective `release-as`, or `null`.
- `packages[].matchingTags`: tags matching `^<component>-v<semver>$` for the evaluated revision.
- `errors`: structural or read failures; any entry forces `status: "fail"` and exit `2`.
- Human-readable summary to stderr names each failing package, its pin, and the existing tag (FR-022).

## Evaluation rules

| ID | Rule |
|---|---|
| B-01 | FAIL when `pin != null` and `matchingTags.length > 0`. PASS when `pin == null`. PASS when `pin != null` and no matching tag exists. |
| B-02 | Evaluate the PR head revision's config, manifest, and full tag list; a cleanup PR that removes the pin passes even though the tag exists. |
| B-03 | Validate config and manifest structure before evaluating pins; structural errors are fail-closed. |
| B-04 | A shallow checkout or missing tag history is a read failure, not "no tags"; fail closed. |
| B-05 | Idempotent and side-effect free; safe to run on every revision. |
| B-06 | No secrets in stdout or stderr. |

## Shared package constants

`frontend` → `frontend-v`, `backend` → `backend-v`; defined once in `scripts/release/constants.js` and imported by the check and its tests.
