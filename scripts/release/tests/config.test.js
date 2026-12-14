import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { PACKAGES } from '../constants.js';
import { validateConfig } from '../config.js';

const shipped = JSON.parse(
  readFileSync(new URL('../../../release-please-config.json', import.meta.url), 'utf8'),
);

/** @returns {any} A deep copy of the shipped configuration. */
const clone = () => structuredClone(shipped);

test('the shipped configuration is valid', () => {
  const report = validateConfig(shipped);
  assert.equal(report.valid, true, JSON.stringify(report.violations));
  assert.deepEqual(report.violations, []);
});

test('C-01 rejects a third package', () => {
  const config = clone();
  config.packages.website = { 'release-type': 'node' };
  assert.equal(validateConfig(config).valid, false);
});

test('C-05 rejects the repository root as a package', () => {
  const config = clone();
  config.packages['.'] = { 'release-type': 'node' };
  const report = validateConfig(config);
  assert.equal(report.valid, false);
  assert.ok(report.violations.some((violation) => violation.code === 'C-05'));
});

test('C-01 rejects a workspace group', () => {
  const config = clone();
  config.workspaces = ['frontend', 'backend'];
  assert.equal(validateConfig(config).valid, false);
});

test('C-01 rejects linked-version groups', () => {
  const config = clone();
  config['linked-versions'] = [{ groupName: 'walday', components: ['frontend', 'backend'] }];
  assert.equal(validateConfig(config).valid, false);
});

test('C-02 rejects separate-pull-requests other than true', () => {
  const config = clone();
  config['separate-pull-requests'] = false;
  const report = validateConfig(config);
  assert.equal(report.valid, false);
  assert.ok(report.violations.some((violation) => violation.code === 'C-02'));
});

test('C-03 rejects include-component-in-tag other than true', () => {
  const config = clone();
  config['include-component-in-tag'] = false;
  assert.equal(validateConfig(config).valid, false);
});

test('C-03 rejects a tag separator other than "-"', () => {
  const config = clone();
  config['tag-separator'] = '/';
  assert.equal(validateConfig(config).valid, false);
});

test('C-04 rejects an unlisted changelog type that would render', () => {
  const config = clone();
  config['changelog-sections'].push({ type: 'revert', section: 'Reverts' });
  const report = validateConfig(config);
  assert.equal(report.valid, false);
  assert.ok(report.violations.some((violation) => violation.code === 'C-04'));
});

test('C-04 rejects a hidden type that renders', () => {
  const config = clone();
  const docs = config['changelog-sections'].find((section) => section.type === 'docs');
  docs.hidden = false;
  assert.equal(validateConfig(config).valid, false);
});

test('C-04 rejects a visible type that is hidden', () => {
  const config = clone();
  const feat = config['changelog-sections'].find((section) => section.type === 'feat');
  feat.hidden = true;
  assert.equal(validateConfig(config).valid, false);
});

test('C-06 rejects a malformed release-as pin', () => {
  const config = clone();
  config.packages.frontend['release-as'] = '1.0';
  const report = validateConfig(config);
  assert.equal(report.valid, false);
  assert.ok(report.violations.some((violation) => violation.code === 'C-06'));
});

test('C-01 rejects a non-node release type', () => {
  const config = clone();
  config.packages.backend['release-type'] = 'simple';
  assert.equal(validateConfig(config).valid, false);
});

test('a configuration without bootstrap pins is valid', () => {
  const config = clone();
  delete config.packages.frontend['release-as'];
  delete config.packages.backend['release-as'];
  assert.equal(validateConfig(config).valid, true);
});

test('separate-pull-requests yields one Release Pull Request per package', () => {
  assert.equal(shipped['separate-pull-requests'], true);
  assert.equal(PACKAGES.length, 2);
  for (const component of PACKAGES) {
    assert.ok(Object.prototype.hasOwnProperty.call(shipped.packages, component));
  }
});

test('non-object input is rejected', () => {
  assert.equal(validateConfig(null).valid, false);
  assert.equal(validateConfig([]).valid, false);
});
