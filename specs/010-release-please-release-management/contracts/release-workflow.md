# Contract — Release Workflow (`.github/workflows/release-please.yml`)

The single workflow that runs Release Please.

## Trigger

```yaml
on:
  push:
    branches: [main]
  workflow_dispatch:
```

- `push` MUST be limited to `main`.
- `workflow_dispatch` MUST be guarded so a dispatch against any ref other than `refs/heads/main` exits without proposing a release.
- MUST NOT trigger on `develop`, topic branches, tags, schedules, pull requests, or release events.

## Permissions and authentication

```yaml
permissions:
  contents: read
```

- The workflow token is read-only and MUST NOT be used for release creation.
- Authentication uses a GitHub App installation token minted by `actions/create-github-app-token@v1` from `RELEASE_PLEASE_APP_ID` and `RELEASE_PLEASE_APP_PRIVATE_KEY`; the token is passed to `googleapis/release-please-action@v4` as `token`.
- A preflight step MUST fail the job when either secret is empty (fail closed). Credentials MUST NOT be echoed.

## Concurrency

```yaml
concurrency:
  group: release-please-main
  cancel-in-progress: false
```

Non-cancelling: a subsequent run queues rather than cancelling an in-progress release (FR-013). Re-running is safe and idempotent.

## Target

`target-branch: main`, repository-root `config-file`/`manifest-file`. The workflow performs no build, verification, smoke test, deployment, or hosting change (FR-011, FR-015).

## Invariants

| ID | Invariant |
|---|---|
| W-01 | Exactly one workflow runs Release Please. |
| W-02 | No release is created without a human merge of the Release Pull Request; no auto-merge. |
| W-03 | Releases are published, non-draft, non-prerelease. |
| W-04 | The workflow cannot run on `develop` by push or dispatch. |
| W-05 | Missing/invalid App credentials fail the job; no fallback to the workflow token. |
| W-06 | No secret, token, or private key appears in logs. |
