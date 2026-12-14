import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { validateManifest } from '../manifest.js';

const config = JSON.parse(
  readFileSync(new URL('../../../release-please-config.json', import.meta.url), 'utf8'),
);
const shipped = JSON.parse(
  readFileSync(new URL('../../../.release-please-manifest.json', import.meta.url), 'utf8'),
);

test('the shipped manifest is valid for the shipped configuration', () => {
  const report = validateManifest(shipped, config);
  assert.equal(report.valid, true, JSON.stringify(report.violations));
});

test('M-01 rejects a manifest missing a configured package', () => {
  const manifest = { frontend: '0.0.0' };
  const report = validateManifest(manifest, config);
  assert.equal(report.valid, false);
  assert.ok(report.violations.some((violation) => violation.code === 'M-01'));
});

test('M-01 rejects an extra manifest entry', () => {
  const manifest = { ...shipped, website: '0.0.0' };
  const report = validateManifest(manifest, config);
  assert.equal(report.valid, false);
  assert.ok(report.violations.some((violation) => violation.code === 'M-01'));
});

test('M-02 rejects a non-semver version value', () => {
  const manifest = { ...shipped, frontend: '1.0' };
  const report = validateManifest(manifest, config);
  assert.equal(report.valid, false);
  assert.ok(report.violations.some((violation) => violation.code === 'M-02'));
});

test('M-02 rejects a prerelease version value', () => {
  const manifest = { ...shipped, backend: '1.0.0-rc.1' };
  assert.equal(validateManifest(manifest, config).valid, false);
});

test('M-01 rejects a non-object manifest', () => {
  assert.equal(validateManifest(null, config).valid, false);
  assert.equal(validateManifest([], config).valid, false);
});
