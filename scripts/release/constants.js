/**
 * Shared release constants.
 *
 * Every release tool and check imports these values so package names, tag
 * prefixes, check names, and exit codes are defined exactly once
 * (Constitution Principle XI).
 */

/** The only release packages, in canonical order. */
export const PACKAGES = ['frontend', 'backend'];

/** Component tag prefix for each package (`frontend-v1.0.0`, ...). */
export const TAG_PREFIXES = {
  frontend: 'frontend-v',
  backend: 'backend-v',
};

/** Strict release version: MAJOR.MINOR.PATCH with no prerelease or build metadata. */
export const STRICT_SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;

/** Repository-root manifest file, referenced by the action and the CLI. */
export const MANIFEST_FILE = '.release-please-manifest.json';

/**
 * Files a release may modify for a package, relative to the repository root.
 * The per-package manifest entry is tracked separately via {@link MANIFEST_FILE}.
 */
export const PACKAGE_ARTIFACTS = {
  frontend: [
    'frontend/package.json',
    'frontend/package-lock.json',
    'frontend/CHANGELOG.md',
  ],
  backend: [
    'backend/package.json',
    'backend/package-lock.json',
    'backend/CHANGELOG.md',
  ],
};

/** Stable names of required status checks. Existing `build` must be preserved. */
export const CHECK_NAMES = {
  build: 'build',
  prTitle: 'Validate PR title',
  bootstrap: 'Release bootstrap check',
};

/** Stable exit codes shared by the release CLIs. */
export const EXIT_CODES = {
  PASS: 0,
  FAIL: 1,
  ERROR: 2,
};

/**
 * Build the strict component-tag matcher for one package.
 *
 * @param {string} component Package name (`frontend` or `backend`).
 * @returns {RegExp} Matcher accepting exactly `^<component>-v<semver>$`.
 */
export function buildComponentTagMatcher(component) {
  const prefix = TAG_PREFIXES[component];
  if (!prefix) {
    throw new Error(`Unknown release component: ${component}`);
  }
  return new RegExp(`^${prefix}\\d+\\.\\d+\\.\\d+$`);
}
