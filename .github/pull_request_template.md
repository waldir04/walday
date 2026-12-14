## Summary

<!-- One or two sentences describing the change and why it is needed. -->

## Pull request title

Use a Conventional Commit title. Because this repository squash-merges topic
pull requests into `develop`, the title becomes the commit subject that release
automation reads.

- Format: `<type>(<scope>): <subject>` (scope optional), for example
  `feat(agenda): schedule a task from the day view`.
- Valid types include `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`,
  `ci`, `chore`, `style`, and `revert`.
- Breaking change: put `!` in the title, for example
  `feat(api)!: drop the legacy field`. A body-only `BREAKING CHANGE:` footer may
  not survive a squash merge.

## Target branch

- Topic pull requests target `develop` (squash merge).
- Only `develop` is promoted to `main` (merge commit). Do not open a human pull
  request to `main` from a topic branch.
- Release Pull Requests are automation-owned and use the merge-commit policy.

## Tests

<!-- List the commands you ran and their result, for example: -->

- [ ] `npm run lint`
- [ ] `npm run format:check`
- [ ] `npm run typecheck`
- [ ] `npm run test`
- [ ] `npm run test:release` (when touching release tooling or configuration)

Describe any manual verification.

## Release notes

- [ ] This change does not need a release on its own.
- [ ] This change affects `frontend` and should appear in its changelog.
- [ ] This change affects `backend` and should appear in its changelog.
- [ ] This change is a breaking change (the title carries `!`).

## Release Pull Request note

Automation-owned Release Pull Requests target `main`, update only one package's
`package.json`, `package-lock.json`, `CHANGELOG.md`, and manifest entry, and must
be human-merged after required checks pass. Do not auto-merge them. See
[docs/release-management.md](../docs/release-management.md).
