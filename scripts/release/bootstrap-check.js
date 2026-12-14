/**
 * Read-only `Release bootstrap check`.
 *
 * Evaluates a pull-request head revision's configuration, manifest, and full
 * component tag list. It fails only when a package still has an effective
 * `release-as` pin while a matching component tag already exists:
 *
 *   0  PASS   no package pins a version whose tag exists
 *   1  FAIL   at least one package pins a version whose tag exists
 *   2  ERROR  structural or read failure (fail closed)
 *
 * The check never creates a tag or release and never writes to the repository.
 * Output contains no secrets.
 */

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { EXIT_CODES, PACKAGES } from './constants.js';
import { validateConfig } from './config.js';
import { validateManifest } from './manifest.js';
import { matchComponentTags } from './tags.js';

const FLAGS = {
  config: 'config',
  manifest: 'manifest',
  revision: 'revision',
};

/**
 * @typedef {{ component: string, pin: string | null, matchingTags: string[] }} PackageResult
 * @typedef {{
 *   status: 'pass' | 'fail',
 *   revision: string,
 *   packages: PackageResult[],
 *   errors: string[],
 * }} BootstrapResult
 * @typedef {{ exitCode: number, result: BootstrapResult, summary: string }} BootstrapOutcome
 */

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * @param {string} text
 * @returns {string[]}
 */
function splitLines(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Enumerate git tags for the checked-out revision. A shallow checkout or a
 * failed tag listing is a read failure, not "no tags", so it throws.
 *
 * @param {{ cwd?: string }} [options]
 * @returns {string[]}
 */
export function listGitTags(options = {}) {
  const { cwd = process.cwd() } = options;

  const shallow = spawnSync('git', ['rev-parse', '--is-shallow-repository'], {
    cwd,
    encoding: 'utf8',
  });
  if (shallow.error || shallow.status !== 0) {
    throw new Error('Unable to determine whether the repository has full tag history.');
  }
  if ((shallow.stdout ?? '').trim() === 'true') {
    throw new Error('Repository is a shallow checkout; full tag history is unavailable.');
  }

  const tags = spawnSync('git', ['tag', '--list'], { cwd, encoding: 'utf8' });
  if (tags.error || tags.status !== 0) {
    throw new Error('Unable to list git tags for the evaluated revision.');
  }

  return splitLines(tags.stdout ?? '');
}

/**
 * Build the outcome for a structural or read failure.
 *
 * @param {string} revision
 * @param {string[]} errors
 * @returns {BootstrapOutcome}
 */
function errorOutcome(revision, errors) {
  const result = { status: /** @type {const} */ ('fail'), revision, packages: [], errors };
  return { exitCode: EXIT_CODES.ERROR, result, summary: buildSummary(result) };
}

/**
 * Evaluate validated structures and tags.
 *
 * @param {{
 *   config: unknown,
 *   manifest: unknown,
 *   tags: string[],
 *   revision: string,
 * }} input
 * @returns {BootstrapOutcome}
 */
export function evaluateBootstrap({ config, manifest, tags, revision }) {
  const errors = [
    ...validateConfig(config).violations.map((violation) => `config ${violation.code}: ${violation.message}`),
    ...validateManifest(manifest, config).violations.map(
      (violation) => `manifest ${violation.code}: ${violation.message}`,
    ),
  ];

  if (errors.length > 0) {
    return errorOutcome(revision, errors);
  }

  const packages = PACKAGES.map((component) => {
    const entry = /** @type {Record<string, unknown>} */ (config.packages[component]);
    const pin = Object.prototype.hasOwnProperty.call(entry, 'release-as')
      ? String(entry['release-as'])
      : null;
    const { matchingTags } = matchComponentTags(tags, component);
    return { component, pin, matchingTags };
  });

  const failing = packages.filter((entry) => entry.pin !== null && entry.matchingTags.length > 0);
  const result = {
    status: /** @type {const} */ (failing.length > 0 ? 'fail' : 'pass'),
    revision,
    packages,
    errors: [],
  };

  return {
    exitCode: failing.length > 0 ? EXIT_CODES.FAIL : EXIT_CODES.PASS,
    result,
    summary: buildSummary(result),
  };
}

/**
 * Human-readable summary written to stderr.
 *
 * @param {BootstrapResult} result
 * @returns {string}
 */
export function buildSummary(result) {
  if (result.errors.length > 0) {
    return `Release bootstrap check error (fail closed): ${result.errors.join(' ')}`;
  }

  const failing = result.packages.filter(
    (entry) => entry.pin !== null && entry.matchingTags.length > 0,
  );

  if (failing.length === 0) {
    return `Release bootstrap check passed for revision ${result.revision}: no package pins a version whose component tag already exists.`;
  }

  return failing
    .map(
      (entry) =>
        `Release bootstrap check failed: ${entry.component} still pins ${entry.pin} while ${entry.matchingTags.join(', ')} exists. Remove the ${entry.component} release-as pin in the reviewed cleanup before merging.`,
    )
    .join('\n');
}

/**
 * Run the check from file paths with injectable IO for tests.
 *
 * @param {{
 *   configPath?: string,
 *   manifestPath?: string,
 *   revision?: string,
 *   readFile?: (path: string, encoding: 'utf8') => string,
 *   tagLister?: () => string[],
 * }} [options]
 * @returns {BootstrapOutcome}
 */
export function runBootstrapCheck(options = {}) {
  const {
    configPath,
    manifestPath,
    revision,
    readFile = readFileSync,
    tagLister = listGitTags,
  } = options;

  const missing = [];
  if (!configPath) missing.push('--config');
  if (!manifestPath) missing.push('--manifest');
  if (!revision) missing.push('--revision');
  if (missing.length > 0) {
    return errorOutcome(revision ?? '', [`Missing required argument(s): ${missing.join(', ')}.`]);
  }

  let config;
  try {
    config = JSON.parse(readFile(configPath, 'utf8'));
  } catch (error) {
    return errorOutcome(revision, [`Unable to read or parse ${configPath}: ${errorMessage(error)}`]);
  }

  let manifest;
  try {
    manifest = JSON.parse(readFile(manifestPath, 'utf8'));
  } catch (error) {
    return errorOutcome(revision, [
      `Unable to read or parse ${manifestPath}: ${errorMessage(error)}`,
    ]);
  }

  /** @type {string[]} */
  let tags;
  try {
    tags = tagLister();
  } catch (error) {
    return errorOutcome(revision, [`Unable to list tags: ${errorMessage(error)}`]);
  }

  return evaluateBootstrap({ config, manifest, tags, revision });
}

/**
 * Parse `--config`, `--manifest`, and `--revision` flags.
 *
 * @param {string[]} argv
 * @returns {{ config?: string, manifest?: string, revision?: string }}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const values = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    const equalsIndex = arg.indexOf('=');
    const name = equalsIndex === -1 ? arg : arg.slice(0, equalsIndex);

    if (!name.startsWith('--') || !Object.prototype.hasOwnProperty.call(FLAGS, name.slice(2))) {
      throw new Error(`Unknown argument: ${arg}`);
    }

    if (equalsIndex !== -1) {
      values[name.slice(2)] = arg.slice(equalsIndex + 1);
      continue;
    }

    const value = argv[index + 1];
    if (value === undefined) {
      throw new Error(`Missing value for ${arg}`);
    }
    values[name.slice(2)] = value;
    index += 1;
  }

  return values;
}

/**
 * CLI entry point.
 *
 * @param {string[]} argv
 * @param {Parameters<typeof runBootstrapCheck>[0]} [dependencies]
 * @returns {number}
 */
export function runCli(argv, dependencies = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    const outcome = errorOutcome('', [errorMessage(error)]);
    return report(outcome);
  }

  const outcome = runBootstrapCheck({
    configPath: args.config,
    manifestPath: args.manifest,
    revision: args.revision,
    ...dependencies,
  });

  return report(outcome);
}

/**
 * @param {BootstrapOutcome} outcome
 * @returns {number}
 */
function report(outcome) {
  process.stdout.write(`${JSON.stringify(outcome.result)}\n`);
  process.stderr.write(`${outcome.summary}\n`);
  return outcome.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(runCli(process.argv.slice(2)));
}
