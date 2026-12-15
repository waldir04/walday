# Contract: Branch Naming Policy and Spec Kit Configuration

## Canonical Format

`<prefix>/<kebab-case-description>`

- Allowed prefixes:
  - `feature/` — canonical (alias `feat/`)
  - `bugfix/` — canonical (alias `fix/`)
  - `hotfix/`
  - `chore/`
  - `docs/`
  - `refactor/`
  - `test/`
  - `release/`
- Canonical spellings `feature/` and `bugfix/` are recommended; `feat/` and `fix/` are accepted aliases.
- Description slug rules:
  - lowercase letters `a-z`, digits `0-9`, and hyphens only;
  - canonical pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$`;
  - no spaces, underscores, uppercase letters, double slashes, trailing slashes, leading/trailing hyphens, or consecutive hyphens.
- Valid examples (including issue references):
  - `feature/012-task-reminders`
  - `bugfix/045-fix-agenda-timezone`
  - `docs/013-update-release-runbook`

## Reserved Branches (Exempt, Never Renamed)

- `main`
- `develop`
- `release-please--branches--main--components--frontend`
- `release-please--branches--main--components--backend`

## Legacy Exemption

- Branches created before this policy are legacy and remain valid; no automation renames or deletes them.
- Some existing branches may not match the convention (e.g., `013-branch-governance`); they are not retroactively enforced.

## Conventional Commits Independence

- Branch prefixes never replace Conventional Commits.
- Commit messages and pull request titles remain governed by `commitlint.config.js` and the `Validate PR title` check.

## Release Process Boundary

- `hotfix/` and `release/` are branch-name namespaces for new human work only.
- They do not introduce a hotfix branch workflow, release branch, prerelease channel, or change to release/deployment automation.
- Releases remain created only by merging Release Please Pull Requests on `main`; `develop`/`main` merge and back-merge policy remains unchanged.

## Spec Kit Branch Template

- File: `.specify/extensions/git/git-config.yml` (tracked repository configuration).
- Required value: `branch_template: "feature/{number}-{slug}"`.
- Supported tokens: `{author}`, `{app}`, `{number}`, `{slug}`.
- Template constraints enforced by the git extension: must include `{number}`; `{slug}` must not appear before `{number}`; final path segment must start with `{number}-`.
- Rationale: statically selects the canonical `feature/` prefix while keeping valid Spec Kit feature branch shape, e.g. `feature/013-branch-governance`.
- Limitation (must be documented): the template cannot choose a prefix dynamically by change type; contributors creating other change types choose their documented prefix manually (the extension's `GIT_BRANCH_NAME` override or normal Git workflow), and the template remains aligned with the canonical `feature/` default.

## Documentation Consistency

The same policy elements (prefixes, aliases, format restrictions, three examples, four reserved branches, legacy exemption, Conventional Commit clarification, Spec Kit template limitation, and source-branch rule) must appear consistently in:

- `.specify/extensions/git/git-config.yml`
- `docs/release-management.md` (canonical policy section + owner-only settings)
- `docs/ci.md` (workflow, required checks, troubleshooting, test step)
- `AGENTS.md`
- `README.md` (only where stale/relevant)
