/**
 * Structural validation for `.release-please-manifest.json`.
 *
 * Pure: takes parsed JSON values and returns structured violations.
 *
 * @typedef {{ code: string, message: string }} Violation
 * @typedef {{ valid: boolean, violations: Violation[] }} ValidationResult
 */

import { PACKAGES, STRICT_SEMVER_PATTERN } from './constants.js';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Resolve the configured package set, falling back to the canonical packages
 * when the supplied configuration cannot be read structurally.
 *
 * @param {unknown} config
 * @returns {string[]}
 */
function configuredPackages(config) {
  if (isPlainObject(config) && isPlainObject(config.packages)) {
    return Object.keys(config.packages);
  }
  return [...PACKAGES];
}

/**
 * Validate a parsed release manifest against the configured package set.
 *
 * @param {unknown} json Parsed `.release-please-manifest.json` value.
 * @param {unknown} config Parsed release configuration.
 * @returns {ValidationResult}
 */
export function validateManifest(json, config) {
  /** @type {Violation[]} */
  const violations = [];
  /** @param {string} code @param {string} message */
  const add = (code, message) => violations.push({ code, message });
  const result = () => ({ valid: violations.length === 0, violations });

  if (!isPlainObject(json)) {
    add('M-01', 'Release manifest must be a JSON object.');
    return result();
  }

  const expected = new Set(configuredPackages(config));

  for (const key of Object.keys(json)) {
    if (!expected.has(key)) {
      add('M-01', `Manifest entry "${key}" has no configured package.`);
    }
  }

  for (const component of expected) {
    if (!Object.prototype.hasOwnProperty.call(json, component)) {
      add('M-01', `Manifest is missing an entry for configured package "${component}".`);
      continue;
    }
    const version = json[component];
    if (typeof version !== 'string' || !STRICT_SEMVER_PATTERN.test(version)) {
      add('M-02', `Manifest version for "${component}" must be strict MAJOR.MINOR.PATCH (found ${JSON.stringify(version)}).`);
    }
  }

  return result();
}
