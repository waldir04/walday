# Contract — PR Title Check (`Validate PR title`)

Required status check implemented by `.github/workflows/pr-title.yml`.

## Trigger

```yaml
on:
  pull_request:
    types: [opened, reopened, edited, synchronized]
```

Every title edit (`edited`) re-evaluates. No other workflow path validates titles.

## Behavior

| Condition | Outcome |
|---|---|
| `github.base_ref == "develop"` and title passes commitlint | Success. |
| `github.base_ref == "develop"` and title fails commitlint | Failure with the commitlint violation report. |
| Title is empty | Failure (explicit empty-title message). |
| `github.base_ref != "develop"` | Success with a notice that the check does not apply. |

## Grammar source

The check MUST execute the root `commitlint.config.js` through the commitlint CLI, the same configuration used by the local `commit-msg` hook and the shared corpus test:

```sh
printf '%s\n' "$PR_TITLE" | npx commitlint --config commitlint.config.js
```

No hand-written rules, duplicate regexes, or second configuration are permitted.

## Invariants

| ID | Invariant |
|---|---|
| T-01 | `!` in the header is accepted as a breaking marker. |
| T-02 | `BREAKING CHANGE:` and `BREAKING-CHANGE:` footers are accepted wherever the channel carries a footer. |
| T-03 | The check never edits, approves, or merges a pull request; it reports only. |
| T-04 | The check does not require write permissions or the App token. |
| T-05 | Acceptance matches the local commit-message hook for every corpus message the title channel can represent (SC-009). |
