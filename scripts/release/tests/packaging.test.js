import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MANIFEST_FILE,
  PACKAGE_ARTIFACTS,
  PACKAGES,
  TAG_PREFIXES,
} from '../constants.js';

test('frontend release artifacts are exactly its version files, lockfile, and changelog', () => {
  assert.deepEqual(PACKAGE_ARTIFACTS.frontend, [
    'frontend/package.json',
    'frontend/package-lock.json',
    'frontend/CHANGELOG.md',
  ]);
  assert.equal(MANIFEST_FILE, '.release-please-manifest.json');
});

test('a frontend release never includes backend paths', () => {
  const frontendScope = [...PACKAGE_ARTIFACTS.frontend, `${MANIFEST_FILE}#frontend`];
  for (const path of frontendScope) {
    if (path === `${MANIFEST_FILE}#frontend`) continue;
    assert.equal(path.startsWith('backend/'), false, path);
  }
  assert.equal(frontendScope.some((path) => path.startsWith('backend/')), false);
  assert.equal(TAG_PREFIXES.frontend, 'frontend-v');
});

test('backend release artifacts are exactly its version files, lockfile, and changelog', () => {
  assert.deepEqual(PACKAGE_ARTIFACTS.backend, [
    'backend/package.json',
    'backend/package-lock.json',
    'backend/CHANGELOG.md',
  ]);
  assert.equal(TAG_PREFIXES.backend, 'backend-v');
});

test('a backend release never includes frontend paths', () => {
  const backendScope = [...PACKAGE_ARTIFACTS.backend, `${MANIFEST_FILE}#backend`];
  assert.equal(backendScope.some((path) => path.startsWith('frontend/')), false);
});

test('every package owns disjoint artifacts', () => {
  for (const component of PACKAGES) {
    for (const artifact of PACKAGE_ARTIFACTS[component]) {
      assert.equal(artifact.startsWith(`${component}/`), true, artifact);
    }
  }
  const all = PACKAGES.flatMap((component) => PACKAGE_ARTIFACTS[component]);
  assert.equal(new Set(all).size, all.length);
});
