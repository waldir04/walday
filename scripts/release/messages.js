/**
 * Shared conventional-message corpus and lint adapter.
 *
 * Both the local commit-message hook and the pull-request title check execute
 * the root `commitlint.config.js`. This module lints the same corpus through
 * that configuration with `@commitlint/core`, so a divergence between the two
 * channels fails the release tests (FR-024, FR-027, FR-029, SC-009).
 *
 * @typedef {'commit' | 'pull-request-title'} Channel
 * @typedef {{ message: string, valid: boolean, channels: Channel[], note?: string }} CorpusEntry
 * @typedef {{ valid: boolean, errors: { name: string, message: string }[], channel: Channel }} LintResult
 */

import { fileURLToPath } from 'node:url';

import { lint, load } from '@commitlint/core';

/** Repository root, used to resolve the single commitlint configuration. */
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const CONFIG_FILE = 'commitlint.config.js';

/**
 * Every message each channel can carry. Multi-line messages with footers are
 * commit-only because a pull-request title is a single line.
 *
 * @type {CorpusEntry[]}
 */
export const CORPUS = [
  {
    message: 'feat: add task creation',
    valid: true,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'fix(api): handle empty location',
    valid: true,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'perf(ui): reduce rerenders',
    valid: true,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'docs: describe the release process',
    valid: true,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'chore: update dependencies',
    valid: true,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'revert: restore previous task ordering',
    valid: true,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'feat(api)!: drop legacy field',
    valid: true,
    channels: ['commit', 'pull-request-title'],
    note: 'breaking marker in the header',
  },
  {
    message: 'feat!: drop legacy field',
    valid: true,
    channels: ['commit', 'pull-request-title'],
    note: 'breaking marker without a scope',
  },
  {
    message: 'feat: drop legacy field\n\nBREAKING CHANGE: clients must migrate',
    valid: true,
    channels: ['commit'],
    note: 'spaced breaking footer spelling',
  },
  {
    message: 'feat: drop legacy field\n\nBREAKING-CHANGE: clients must migrate',
    valid: true,
    channels: ['commit'],
    note: 'hyphenated breaking footer spelling',
  },
  {
    message: 'bad title',
    valid: false,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'Feat: capitalized type',
    valid: false,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'feat add task',
    valid: false,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'feat:no space after colon',
    valid: false,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'wip: not an allowed type',
    valid: false,
    channels: ['commit', 'pull-request-title'],
  },
  {
    message: 'fix(api)!: ',
    valid: false,
    channels: ['commit', 'pull-request-title'],
    note: 'breaking marker with an empty subject',
  },
];

/**
 * Messages valid on every channel that carries them.
 * @type {string[]}
 */
export const VALID_MESSAGES = CORPUS.filter((entry) => entry.valid).map((entry) => entry.message);

/**
 * Messages invalid on every channel that carries them.
 * @type {string[]}
 */
export const INVALID_MESSAGES = CORPUS.filter((entry) => !entry.valid).map((entry) => entry.message);

/** @type {Promise<{ rules: Record<string, unknown>, parserOpts?: Record<string, unknown> }> | null} */
let configurationPromise = null;

/**
 * Lazily load the single root commitlint configuration.
 *
 * @returns {Promise<{ rules: Record<string, unknown>, parserOpts?: Record<string, unknown> }>}
 */
async function getConfiguration() {
  if (!configurationPromise) {
    configurationPromise = load({}, { cwd: repoRoot, file: CONFIG_FILE }).then((configuration) => ({
      rules: configuration.rules,
      parserOpts: configuration.parserPreset?.parserOpts,
    }));
  }
  return configurationPromise;
}

/**
 * Lint a message through the root commitlint configuration.
 *
 * @param {string} message Commit message or pull-request title.
 * @param {Channel} channel Carrier of the message.
 * @returns {Promise<LintResult>}
 */
export async function lintThroughConfig(message, channel) {
  if (channel !== 'commit' && channel !== 'pull-request-title') {
    throw new Error(`Unknown conventional-message channel: ${channel}`);
  }

  const configuration = await getConfiguration();
  const report = await lint(message, configuration.rules, {
    defaultIgnores: false,
    parserOpts: configuration.parserOpts,
  });

  return {
    valid: report.valid,
    errors: report.errors.map((error) => ({ name: error.name, message: error.message })),
    channel,
  };
}
