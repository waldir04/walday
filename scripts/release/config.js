/**
 * Structural validation for `release-please-config.json`.
 *
 * The validator is pure: it takes a parsed JSON value and returns structured
 * violations. It performs no reads, writes, or network access.
 *
 * @typedef {{ code: string, message: string }} Violation
 * @typedef {{ valid: boolean, violations: Violation[] }} ValidationResult
 */

import { PACKAGES, STRICT_SEMVER_PATTERN } from './constants.js';

const ROOT_PACKAGE_KEYS = new Set(['.', './', '', '/', '..']);

const VISIBLE_SECTIONS = new Map([
  ['feat', 'Features'],
  ['fix', 'Bug Fixes'],
  ['perf', 'Performance Improvements'],
]);

const HIDDEN_SECTIONS = new Set([
  'docs',
  'style',
  'test',
  'build',
  'ci',
  'chore',
  'refactor',
]);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate a parsed release configuration against invariants C-01–C-06.
 *
 * @param {unknown} json Parsed `release-please-config.json` value.
 * @returns {ValidationResult}
 */
export function validateConfig(json) {
  /** @type {Violation[]} */
  const violations = [];
  /** @param {string} code @param {string} message */
  const add = (code, message) => violations.push({ code, message });
  const result = () => ({ valid: violations.length === 0, violations });

  if (!isPlainObject(json)) {
    add('C-01', 'Release configuration must be a JSON object.');
    return result();
  }

  if (Object.prototype.hasOwnProperty.call(json, 'workspaces')) {
    add('C-01', 'Workspace configuration is not supported; frontend and backend are independent packages.');
  }
  if (Object.prototype.hasOwnProperty.call(json, 'linked-versions')) {
    add('C-01', 'Linked-version groups are not supported; packages version independently.');
  }

  const packages = json.packages;
  if (!isPlainObject(packages)) {
    add('C-01', '`packages` must be an object containing exactly `frontend` and `backend`.');
  } else {
    for (const key of Object.keys(packages)) {
      if (ROOT_PACKAGE_KEYS.has(key)) {
        add('C-05', `Repository root must not be a release package (found "${key}").`);
      } else if (!PACKAGES.includes(key)) {
        add('C-01', `Unsupported package "${key}"; only frontend and backend are allowed.`);
      }
    }

    for (const component of PACKAGES) {
      if (!Object.prototype.hasOwnProperty.call(packages, component)) {
        add('C-01', `Missing required package "${component}".`);
      }
    }

    for (const component of PACKAGES) {
      const entry = packages[component];
      if (entry === undefined) continue;
      if (!isPlainObject(entry)) {
        add('C-01', `Package "${component}" must be a JSON object.`);
        continue;
      }
      if (entry['release-type'] !== 'node') {
        add('C-01', `Package "${component}" must use release-type "node".`);
      }
      if (Object.prototype.hasOwnProperty.call(entry, 'release-as')) {
        const pin = entry['release-as'];
        if (typeof pin !== 'string' || !STRICT_SEMVER_PATTERN.test(pin)) {
          add(
            'C-06',
            `Package "${component}" release-as must be strict MAJOR.MINOR.PATCH (found ${JSON.stringify(pin)}).`,
          );
        }
      }
    }
  }

  if (json['separate-pull-requests'] !== true) {
    add('C-02', '`separate-pull-requests` must be true so each package gets its own Release Pull Request.');
  }
  if (json['include-component-in-tag'] !== true) {
    add('C-03', '`include-component-in-tag` must be true.');
  }
  if (json['tag-separator'] !== '-') {
    add('C-03', '`tag-separator` must be "-".');
  }

  validateChangelogSections(json['changelog-sections'], add);

  return result();
}

/**
 * Enforce C-04: only feat, fix, and perf render; the named types stay hidden;
 * every other type, including revert, is rejected so it cannot render.
 *
 * @param {unknown} sections
 * @param {(code: string, message: string) => void} add
 */
function validateChangelogSections(sections, add) {
  if (!Array.isArray(sections)) {
    add('C-04', '`changelog-sections` must be an array declaring the visible and hidden commit types.');
    return;
  }

  /** @type {Map<string, Record<string, unknown>>} */
  const byType = new Map();
  for (const section of sections) {
    if (!isPlainObject(section) || typeof section.type !== 'string') {
      add('C-04', 'Each changelog section must be an object with a string `type`.');
      continue;
    }
    byType.set(section.type, section);
  }

  for (const [type, label] of VISIBLE_SECTIONS) {
    const section = byType.get(type);
    if (!section) {
      add('C-04', `Visible changelog type "${type}" must be declared.`);
      continue;
    }
    if (section.hidden === true) {
      add('C-04', `Changelog type "${type}" must remain visible.`);
    }
    if (section.section !== label) {
      add('C-04', `Changelog type "${type}" must render under the "${label}" section.`);
    }
  }

  for (const type of HIDDEN_SECTIONS) {
    const section = byType.get(type);
    if (!section) {
      add('C-04', `Hidden changelog type "${type}" must be declared and hidden.`);
      continue;
    }
    if (section.hidden !== true) {
      add('C-04', `Changelog type "${type}" must be hidden.`);
    }
  }

  for (const type of byType.keys()) {
    if (!VISIBLE_SECTIONS.has(type) && !HIDDEN_SECTIONS.has(type)) {
      add('C-04', `Changelog type "${type}" is not permitted and must not render.`);
    }
  }
}
