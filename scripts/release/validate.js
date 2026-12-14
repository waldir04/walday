/**
 * CLI: validate the release configuration and manifest.
 *
 * Reads both repository-root files, reports every violated invariant to
 * stderr, and exits `0` only on full compliance. No network access, no writes.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { EXIT_CODES, MANIFEST_FILE } from './constants.js';
import { validateConfig } from './config.js';
import { validateManifest } from './manifest.js';

export const CONFIG_FILE = 'release-please-config.json';

/**
 * @param {string} path
 * @param {typeof readFileSync} readFile
 * @returns {unknown}
 */
function readJson(path, readFile) {
  return JSON.parse(readFile(path, 'utf8'));
}

/**
 * Run validation for a repository root.
 *
 * @param {{
 *   root?: string,
 *   readFile?: typeof readFileSync,
 *   log?: Pick<Console, 'log' | 'error'>,
 * }} [options]
 * @returns {number} Exit code: 0 pass, 1 violation, 2 read/parse error.
 */
export function validateRepository(options = {}) {
  const {
    root = process.cwd(),
    readFile = readFileSync,
    log = console,
  } = options;

  let config;
  try {
    config = readJson(resolve(root, CONFIG_FILE), readFile);
  } catch (error) {
    log.error(`[error] Unable to read ${CONFIG_FILE}: ${errorMessage(error)}`);
    return EXIT_CODES.ERROR;
  }

  let manifest;
  try {
    manifest = readJson(resolve(root, MANIFEST_FILE), readFile);
  } catch (error) {
    log.error(`[error] Unable to read ${MANIFEST_FILE}: ${errorMessage(error)}`);
    return EXIT_CODES.ERROR;
  }

  const violations = [
    ...validateConfig(config).violations,
    ...validateManifest(manifest, config).violations,
  ];

  if (violations.length > 0) {
    for (const violation of violations) {
      log.error(`[${violation.code}] ${violation.message}`);
    }
    return EXIT_CODES.FAIL;
  }

  log.log('Release configuration and manifest are valid.');
  return EXIT_CODES.PASS;
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(validateRepository());
}
