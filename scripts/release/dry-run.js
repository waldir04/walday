/**
 * CLI: documented Release Please dry run against `develop`.
 *
 * Invokes the pinned `release-please` CLI with `release-pr --dry-run`, which
 * prints the proposed release pull requests without creating branches, pull
 * requests, tags, or releases. The read-capable token is read from the
 * environment and is never echoed.
 */

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { EXIT_CODES, MANIFEST_FILE } from './constants.js';

const RELEASE_PLEASE_CLI = 'release-please@17';
const CONFIG_FILE = 'release-please-config.json';
const TARGET_BRANCH = 'develop';

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Resolve `owner/repo` from `GITHUB_REPOSITORY` or the origin remote.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string | undefined}
 */
export function resolveRepoUrl(env = process.env) {
  if (env.GITHUB_REPOSITORY) return env.GITHUB_REPOSITORY;

  const remote = spawnSync('git', ['config', '--get', 'remote.origin.url'], { encoding: 'utf8' });
  if (remote.error || remote.status !== 0) return undefined;

  const url = (remote.stdout ?? '').trim();
  const match = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
  return match?.[1];
}

/**
 * Run the dry run.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {number} Exit code.
 */
export function runDryRun(env = process.env) {
  const token = env.RELEASE_PLEASE_TOKEN || env.GITHUB_TOKEN;
  if (!token) {
    process.stderr.write(
      'Missing a read-capable token. Set RELEASE_PLEASE_TOKEN or GITHUB_TOKEN; never commit or echo it.\n',
    );
    return EXIT_CODES.ERROR;
  }

  const repoUrl = resolveRepoUrl(env);
  if (!repoUrl) {
    process.stderr.write(
      'Unable to resolve the GitHub repository. Set GITHUB_REPOSITORY=owner/repo or configure the origin remote.\n',
    );
    return EXIT_CODES.ERROR;
  }

  const args = [
    '--yes',
    RELEASE_PLEASE_CLI,
    'release-pr',
    '--dry-run',
    '--repo-url',
    repoUrl,
    '--target-branch',
    TARGET_BRANCH,
    '--config-file',
    CONFIG_FILE,
    '--manifest-file',
    MANIFEST_FILE,
    '--token',
    token,
  ];

  const result = spawnSync('npx', args, { stdio: 'inherit', env });
  if (result.error) {
    process.stderr.write(`Unable to run the Release Please CLI: ${errorMessage(result.error)}\n`);
    return EXIT_CODES.ERROR;
  }
  if (result.status !== 0) {
    process.stderr.write('Release Please dry run failed; no refs were written.\n');
    return EXIT_CODES.ERROR;
  }

  process.stdout.write(
    'Dry run complete: no refs were written. Release Please ran with --dry-run, so no branch, pull request, tag, or release was created.\n',
  );
  return EXIT_CODES.PASS;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(runDryRun());
}
