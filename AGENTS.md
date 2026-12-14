# Walday Project Instructions

## Product Context

Before creating or modifying any feature specification, implementation plan, task list, or application code, you MUST review the following project documents:

1. `.specify/memory/constitution.md` — authoritative source for engineering principles, architectural standards, and development rules.
2. `docs/product-overview.md` — authoritative source for product vision, MVP scope, general business rules, user expectations, and feature relationships.

## Specification Rules

- All feature specifications MUST align with the product scope and principles defined in these documents.
- Do not introduce functionality outside the MVP without explicitly identifying it as out of scope or requesting clarification.
- Do not contradict existing product decisions.
- If a feature requirement is ambiguous or conflicts with the Product Overview, identify the conflict and request clarification rather than making unsupported assumptions.
- Feature-specific requirements may refine general product requirements but MUST NOT silently contradict them.
- When a significant product decision changes, identify whether the Product Overview also needs to be updated.

These documents must be reviewed as part of the Spec Kit workflow, not treated as optional reference material.

## Commit, Branch, and Release Conventions

### Commits and pull-request titles

- Use Conventional Commits everywhere. The single grammar is the root `commitlint.config.js`
  (extends `@commitlint/config-conventional`); do not add a second rule set.
- A topic pull request is squash-merged into `develop`, so its **title becomes the commit subject**
  release automation reads. Give every pull request a Conventional Commit title.
- Express breaking changes with `!` in the title, for example `feat(api)!: drop legacy field`.
  A body-only `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer may not survive a squash; the header
  `!` is the reliable marker. Footnotes are still valid on local multi-line commits.
- Root-only commits (tooling, CI, docs) stay conventional but are not attributed to a release
  package because the root is not a package. Keep release-relevant commits package-scoped
  (`frontend/**` or `backend/**`) when independent attribution is intended.

### Pull-request descriptions

- Always structure a pull-request description with
  [`.github/pull_request_template.md`](.github/pull_request_template.md). Do not
  invent a different outline.
- Fill every applicable section (`Summary`, `Release impact`, `Changes`,
  `Implementation Details`, `Testing`, `Checklist`). Remove `Screenshots` only
  when the PR has no UI change, and state clearly when a section does not apply.
- Report only checks that were actually run; leave the rest unchecked and say
  why (for example, no application source changed).

### Branches and merges

- `develop` is the integration branch; `main` is the release branch.
- Topic branch → `develop`: squash merge.
- `develop` → `main`: merge commit (a human action; never auto-promote).
- Release Pull Request → `main`: merge commit, after required checks, merged by a human.
- Every human pull request to `main` must come from `develop`. The only automation-created
  exceptions are the two Release Please head branches
  `release-please--branches--main--components--frontend` and
  `release-please--branches--main--components--backend`.
- Never auto-merge a Release Pull Request, bypass required checks, or move/delete/recreate a
  component tag.
- After a release, back-merge `main` into `develop` to keep versions and changelogs aligned.

### Releases

- Run `npm run test:release`, `npm run release:validate`, and `npm run release:dry-run` (with a
  read-capable token) before the first release and when changing release tooling. The dry run writes
  nothing; verify with `git ls-remote` and `git tag --list`.
- The 1.0.0 bootstrap cleanup is staged per package: remove a package's `release-as` in a reviewed
  change after its first release and before re-evaluating the other package's Release Pull Request.
- The required checks are `build`, `Validate PR title` (develop-only, notice elsewhere), and
  `Release bootstrap check`. Their protection and GitHub App settings are owner-only external
  settings, not repository automation.
- Deployment is out of scope for release management. See [docs/release-management.md](docs/release-management.md)
  and [docs/ci.md](docs/ci.md).