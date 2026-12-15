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

### Branch naming

- Use `<prefix>/<kebab-case-description>` for new human-created branches.
- Allowed prefixes: `feature/` (alias `feat/`), `bugfix/` (alias `fix/`),
  `hotfix/`, `chore/`, `docs/`, `refactor/`, `test/`, and `release/`.
  `feature/` and `bugfix/` are the recommended canonical spellings; `feat/` and
  `fix/` are accepted aliases.
- Slugs use only lowercase letters, digits, and single hyphens matching
  `^[a-z0-9]+(?:-[a-z0-9]+)*$`; no spaces, underscores, uppercase letters,
  double slashes, trailing slashes, leading/trailing hyphens, or consecutive
  hyphens.
- Examples: `feature/012-task-reminders`, `bugfix/045-fix-agenda-timezone`,
  `docs/013-update-release-runbook`.
- Reserved branches `main`, `develop`,
  `release-please--branches--main--components--frontend`, and
  `release-please--branches--main--components--backend` are exempt. Branches
  created before this policy are legacy and remain valid; never rename or delete
  existing branches automatically.
- Branch prefixes do not replace Conventional Commits for commit messages or
  pull request titles.
- `hotfix/` and `release/` are branch-name namespaces for new human work only;
  they do not change release channels or release/deployment automation.
- Spec Kit's tracked template is `feature/{number}-{slug}` (supported tokens
  `{author}`, `{app}`, `{number}`, `{slug}`; it must include `{number}`, `{slug}`
  must not appear before `{number}`, and the final path segment must start with
  `{number}-`). Static templates cannot choose a prefix by change type;
  contributors creating other change types choose the documented prefix manually
  (or via `GIT_BRANCH_NAME`).

### Branches and merges

- `develop` is the integration branch; `main` is the release branch.
- Topic branch → `develop`: squash merge.
- `develop` → `main`: merge commit (a human action; never auto-promote).
- Release Pull Request → `main`: merge commit, after required checks, merged by a human.
- Every human pull request to `main` must come from `develop`. The only automation-created
  exceptions are the two Release Please head branches
  `release-please--branches--main--components--frontend` and
  `release-please--branches--main--components--backend`.
- The automated `Validate PR Source Branch` check enforces this rule on pull request events
  `opened`, `reopened`, `edited`, and `synchronize`. Pull requests targeting `main` from any other
  head (including empty, case, whitespace, prefix/suffix, or fork variants) fail closed with an error
  naming the invalid source and target relationship. Pull requests targeting `develop` succeed with
  a notice that the restriction applies to pull requests targeting `main`; other or empty bases
  succeed with an explicit notice. The workflow is read-only (`contents: read`), with no checkout,
  no network calls, no write permissions, no App token, no secrets, and no PR mutations. Enabling
  `Validate PR Source Branch` as a required check and configuring branch protection are owner-only
  GitHub settings, not repository automation.
- Never auto-merge a Release Pull Request, bypass required checks, or move/delete/recreate a
  component tag.
- After a release, back-merge `main` into `develop` to keep versions and changelogs aligned.

### Releases

- Run `npm run test:release`, `npm run release:validate`, and `npm run release:dry-run` (with a
  read-capable token) before the first release and when changing release tooling. The dry run writes
  nothing; verify with `git ls-remote` and `git tag --list`.
- The 1.0.0 bootstrap cleanup is staged per package: remove a package's `release-as` in a reviewed
  change after its first release and before re-evaluating the other package's Release Pull Request.
- The required checks are `build`, `Validate PR Source Branch` (applies to pull requests targeting
  `main`; success-with-notice on `develop`/other bases), `Validate PR title` (develop-only, notice
  elsewhere), and `Release bootstrap check`. Existing check names remain unchanged. Selecting them
  as required, branch protection, and GitHub App settings are owner-only external settings, not
  repository automation.

### Deployment

- Deployment is release-gated and separate from release creation. A published
  component release, or an explicit `main`-only `workflow_dispatch` with
  `component` and exact `tag`, runs `.github/workflows/deploy.yml`.
- Deployment verification is fail-closed before approval, build, or provider
  mutation: exact published non-draft non-prerelease release, immutable tag
  resolving to one commit ancestor of `main`, and matching package/lockfile
  versions at the tag commit. Never bypass verification or build a branch tip.
- Production deployment needs human approval in protected GitHub environments
  `production-frontend` / `production-backend`. Never add auto-approval, bypass
  required checks or reviewers, or deploy preview environments.
- Keep provider credentials isolated per component and step-scoped; never put
  secrets in `VITE_*`, build artifacts, logs, outputs, or committed files. Only
  public `VITE_API_BASE_URL` (valid absolute HTTPS in production) reaches the
  frontend build.
- Never move, edit, delete, recreate, or force-push component tags or releases
  for deployment or rollback. Roll back by dispatching an older published tag on
  `main`; provider restoration on smoke failure is an additional safety net.
- Preserve existing backend routes/contracts except the additive
  `GET /api/health`, production-strict CORS/config validation, SPA fallback and
  cache headers, and post-deploy smoke contracts. Keep `npm run test:deploy`
  offline and write-free.
- Repository files cannot configure owner-only settings (Cloudflare/Render
  accounts, plans, regions, domains/DNS, provider auto-deploy, protected
  environments/reviewers, environment secrets/variables, tag rulesets, Actions
  allowlist). Document them; do not claim they are automated.
- See [docs/release-management.md](docs/release-management.md),
  [docs/ci.md](docs/ci.md), and
  [docs/adr/0015-deployment-and-hosting.md](docs/adr/0015-deployment-and-hosting.md).