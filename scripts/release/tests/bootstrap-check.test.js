import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { runBootstrapCheck } from '../bootstrap-check.js';

const shippedConfig = JSON.parse(
  readFileSync(new URL('../../../release-please-config.json', import.meta.url), 'utf8'),
);

const MANIFEST = { frontend: '0.0.0', backend: '0.0.0' };

/**
 * @param {{ frontend?: string | null, backend?: string | null }} pins
 * @returns {any}
 */
function configWithPins({ frontend = '1.0.0', backend = '1.0.0' } = {}) {
  const config = structuredClone(shippedConfig);
  for (const [component, pin] of Object.entries({ frontend, backend })) {
    if (pin === null) {
      delete config.packages[component]['release-as'];
    } else {
      config.packages[component]['release-as'] = pin;
    }
  }
  return config;
}

/**
 * @param {{
 *   config?: unknown,
 *   configText?: string,
 *   manifest?: unknown,
 *   manifestText?: string,
 *   tags?: string[],
 *   tagError?: Error,
 *   revision?: string,
 * }} input
 */
function run(input) {
  const files = {
    'config.json': input.configText ?? JSON.stringify(input.config),
    'manifest.json': input.manifestText ?? JSON.stringify(input.manifest ?? MANIFEST),
  };

  return runBootstrapCheck({
    configPath: 'config.json',
    manifestPath: 'manifest.json',
    revision: input.revision ?? 'deadbeef',
    readFile: (path) => {
      if (Object.prototype.hasOwnProperty.call(files, path)) return files[path];
      throw new Error(`ENOENT: no such file or directory, open '${path}'`);
    },
    tagLister: () => {
      if (input.tagError) throw input.tagError;
      return input.tags ?? [];
    },
  });
}

test('a pin plus an existing component tag fails with exit 1', () => {
  const outcome = run({
    config: configWithPins({ frontend: '1.0.0', backend: null }),
    tags: ['frontend-v1.0.0'],
  });

  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.result.status, 'fail');
  const frontend = outcome.result.packages.find((entry) => entry.component === 'frontend');
  assert.equal(frontend?.pin, '1.0.0');
  assert.deepEqual(frontend?.matchingTags, ['frontend-v1.0.0']);
  assert.match(outcome.summary, /frontend/);
  assert.match(outcome.summary, /1\.0\.0/);
  assert.match(outcome.summary, /frontend-v1\.0\.0/);
});

test('removing the pin passes even when the tag exists (cleanup revision)', () => {
  const outcome = run({
    config: configWithPins({ frontend: null, backend: null }),
    tags: ['frontend-v1.0.0', 'backend-v1.0.0'],
  });

  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.result.status, 'pass');
});

test('a pin without a matching tag passes', () => {
  const outcome = run({
    config: configWithPins({ frontend: '1.0.0', backend: '1.0.0' }),
    tags: [],
  });

  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.result.status, 'pass');
});

test('both pinned packages with both tags fail and name each package', () => {
  const outcome = run({
    config: configWithPins({ frontend: '1.0.0', backend: '1.0.0' }),
    tags: ['frontend-v1.0.0', 'backend-v1.0.0'],
  });

  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.result.packages.length, 2);
  assert.match(outcome.summary, /frontend still pins 1\.0\.0/);
  assert.match(outcome.summary, /backend still pins 1\.0\.0/);
});

test('a malformed configuration is a fail-closed error (exit 2)', () => {
  const outcome = run({ configText: '{"packages":', tags: [] });
  assert.equal(outcome.exitCode, 2);
  assert.equal(outcome.result.status, 'fail');
  assert.ok(outcome.result.errors.length > 0);
});

test('a structurally invalid configuration is a fail-closed error (exit 2)', () => {
  const config = configWithPins();
  config.packages['.'] = { 'release-type': 'node' };
  const outcome = run({ config, tags: [] });
  assert.equal(outcome.exitCode, 2);
  assert.ok(outcome.result.errors.some((error) => error.includes('C-05')));
});

test('a missing manifest is a fail-closed error (exit 2)', () => {
  const outcome = runBootstrapCheck({
    configPath: 'config.json',
    manifestPath: 'missing.json',
    revision: 'deadbeef',
    readFile: (path) => {
      if (path === 'config.json') return JSON.stringify(configWithPins());
      throw new Error(`ENOENT: no such file or directory, open '${path}'`);
    },
    tagLister: () => [],
  });

  assert.equal(outcome.exitCode, 2);
  assert.ok(outcome.result.errors.some((error) => error.includes('missing.json')));
});

test('mismatched manifest keys are a fail-closed error (exit 2)', () => {
  const outcome = run({
    config: configWithPins(),
    manifest: { frontend: '0.0.0' },
    tags: [],
  });
  assert.equal(outcome.exitCode, 2);
  assert.ok(outcome.result.errors.some((error) => error.includes('backend')));
});

test('an unavailable tag list is a fail-closed error (exit 2)', () => {
  const outcome = run({
    config: configWithPins(),
    tagError: new Error('Unable to list git tags for the evaluated revision.'),
  });
  assert.equal(outcome.exitCode, 2);
  assert.ok(outcome.result.errors.some((error) => error.includes('Unable to list tags')));
});

test('a shallow checkout is a fail-closed error (exit 2)', () => {
  const outcome = run({
    config: configWithPins(),
    tagError: new Error('Repository is a shallow checkout; full tag history is unavailable.'),
  });
  assert.equal(outcome.exitCode, 2);
  assert.ok(outcome.result.errors.some((error) => error.includes('shallow')));
});

test('missing required arguments exit 2', () => {
  const outcome = runBootstrapCheck({
    configPath: 'config.json',
    tagLister: () => [],
  });
  assert.equal(outcome.exitCode, 2);
  assert.ok(outcome.result.errors.some((error) => error.includes('--manifest')));
  assert.ok(outcome.result.errors.some((error) => error.includes('--revision')));
});
