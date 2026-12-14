import test from 'node:test';
import assert from 'node:assert/strict';
import { FAILURE_CODES, verifyRelease } from '../verify-release.js';
import { createVerificationFacts } from './fixtures.js';

/** @param {{ failures: Array<{ code: string }> }} result */
function codes(result) {
  return result.failures.map((failure) => failure.code);
}

test('valid published frontend and backend releases pass', () => {
  const frontend = verifyRelease(createVerificationFacts());
  assert.deepEqual(frontend, {
    valid: true,
    component: 'frontend',
    tag: 'frontend-v1.0.0',
    version: '1.0.0',
    commit: 'a'.repeat(40),
    failures: [],
  });

  const backend = verifyRelease(
    createVerificationFacts({
      component: 'backend',
      version: '2.3.4',
      commit: 'b'.repeat(40),
    }),
  );
  assert.equal(backend.valid, true);
  assert.equal(backend.component, 'backend');
  assert.equal(backend.tag, 'backend-v2.3.4');
  assert.equal(backend.version, '2.3.4');
  assert.equal(backend.commit, 'b'.repeat(40));
});

test('non-component and malformed semver or prerelease tags fail closed', () => {
  for (const tag of [
    'v1.0.0',
    'frontend-v1.0',
    'frontend-v1.0.0-rc.1',
    'frontend-v1.0.0+build.1',
    'backend-v1',
    'release-1.0.0',
  ]) {
    const result = verifyRelease(createVerificationFacts({ tag }));
    assert.equal(result.valid, false, tag);
    assert.ok(codes(result).includes(FAILURE_CODES.TAG_FORMAT_INVALID), tag);
  }
});

test('component and tag prefix must agree', () => {
  const result = verifyRelease(
    createVerificationFacts({ component: 'frontend', tag: 'backend-v1.0.0' }),
  );
  assert.equal(result.valid, false);
  assert.ok(codes(result).includes(FAILURE_CODES.TAG_COMPONENT_MISMATCH));
});

test('missing, draft, prerelease, unpublished, and mismatched releases fail closed', () => {
  const missing = verifyRelease(
    createVerificationFacts({ overrides: { release: null } }),
  );
  assert.ok(codes(missing).includes(FAILURE_CODES.RELEASE_MISSING));

  const notFound = verifyRelease(
    createVerificationFacts({ overrides: { release: { exists: false } } }),
  );
  assert.ok(codes(notFound).includes(FAILURE_CODES.RELEASE_MISSING));

  const draft = verifyRelease(
    createVerificationFacts({ overrides: { release: { draft: true } } }),
  );
  assert.ok(codes(draft).includes(FAILURE_CODES.RELEASE_DRAFT));

  const prerelease = verifyRelease(
    createVerificationFacts({
      overrides: { release: { prerelease: true } },
    }),
  );
  assert.ok(codes(prerelease).includes(FAILURE_CODES.RELEASE_PRERELEASE));

  const unpublished = verifyRelease(
    createVerificationFacts({ overrides: { release: { published: false } } }),
  );
  assert.ok(codes(unpublished).includes(FAILURE_CODES.RELEASE_NOT_PUBLISHED));

  const mismatch = verifyRelease(
    createVerificationFacts({
      overrides: { release: { tag_name: 'frontend-v2.0.0' } },
    }),
  );
  assert.ok(codes(mismatch).includes(FAILURE_CODES.RELEASE_TAG_MISMATCH));
});

test('tag commit must be an ancestor of origin/main, while older ancestors remain valid for rollback', () => {
  const branchOnly = verifyRelease(
    createVerificationFacts({
      overrides: { ancestry: { isAncestorOfMain: false } },
    }),
  );
  assert.equal(branchOnly.valid, false);
  assert.ok(codes(branchOnly).includes(FAILURE_CODES.NOT_ANCESTOR_OF_MAIN));

  const olderRelease = verifyRelease(
    createVerificationFacts({
      version: '1.2.0',
      commit: '1'.repeat(40),
      overrides: { ancestry: { isAncestorOfMain: true } },
    }),
  );
  assert.equal(olderRelease.valid, true);
  assert.equal(olderRelease.version, '1.2.0');
});

test('shallow checkout and missing origin/main fail closed', () => {
  const shallow = verifyRelease(
    createVerificationFacts({
      overrides: { repository: { isShallow: true } },
    }),
  );
  assert.ok(codes(shallow).includes(FAILURE_CODES.SHALLOW_REPOSITORY));

  const noOriginMain = verifyRelease(
    createVerificationFacts({
      overrides: { repository: { originMainAvailable: false } },
    }),
  );
  assert.ok(codes(noOriginMain).includes(FAILURE_CODES.ORIGIN_MAIN_MISSING));
});

test('missing, ambiguous, or unreadable tag resolution fails closed', () => {
  const missing = verifyRelease(
    createVerificationFacts({
      overrides: {
        tagResolution: { exists: false, matchCount: 0, commitSha: undefined },
      },
    }),
  );
  assert.ok(codes(missing).includes(FAILURE_CODES.TAG_MISSING));

  const ambiguous = verifyRelease(
    createVerificationFacts({
      overrides: { tagResolution: { matchCount: 2 } },
    }),
  );
  assert.ok(codes(ambiguous).includes(FAILURE_CODES.TAG_AMBIGUOUS));

  const unreadable = verifyRelease(
    createVerificationFacts({ overrides: { tagResolution: null } }),
  );
  assert.ok(codes(unreadable).includes(FAILURE_CODES.TAG_RESOLUTION_ERROR));

  const badSha = verifyRelease(
    createVerificationFacts({
      overrides: { tagResolution: { commitSha: 'not-a-sha' } },
    }),
  );
  assert.ok(codes(badSha).includes(FAILURE_CODES.TAG_RESOLUTION_ERROR));
});

test('package.json and lockfile versions must match the tag version', () => {
  const packageMismatch = verifyRelease(
    createVerificationFacts({
      overrides: { package: { packageJsonVersion: '2.0.0' } },
    }),
  );
  assert.ok(
    codes(packageMismatch).includes(FAILURE_CODES.PACKAGE_VERSION_MISMATCH),
  );

  const lockMismatch = verifyRelease(
    createVerificationFacts({
      overrides: { package: { packageLockVersion: '2.0.0' } },
    }),
  );
  assert.ok(
    codes(lockMismatch).includes(FAILURE_CODES.LOCKFILE_VERSION_MISMATCH),
  );

  const lockRootMismatch = verifyRelease(
    createVerificationFacts({
      overrides: { package: { packageLockRootVersion: '2.0.0' } },
    }),
  );
  assert.ok(
    codes(lockRootMismatch).includes(FAILURE_CODES.LOCKFILE_VERSION_MISMATCH),
  );

  const unreadable = verifyRelease(
    createVerificationFacts({ overrides: { package: null } }),
  );
  assert.ok(codes(unreadable).includes(FAILURE_CODES.PACKAGE_READ_ERROR));
});

test('manual dispatch requires main ref, explicit inputs, and matching component/tag', () => {
  const validDispatch = verifyRelease(
    createVerificationFacts({
      overrides: {
        event: 'workflow_dispatch',
        ref: 'refs/heads/main',
        dispatch: { component: 'frontend', tag: 'frontend-v1.0.0' },
      },
    }),
  );
  assert.equal(validDispatch.valid, true);

  const nonMain = verifyRelease(
    createVerificationFacts({
      overrides: {
        event: 'workflow_dispatch',
        ref: 'refs/heads/develop',
        dispatch: { component: 'frontend', tag: 'frontend-v1.0.0' },
      },
    }),
  );
  assert.ok(codes(nonMain).includes(FAILURE_CODES.INVALID_REF));

  const missingInputs = verifyRelease(
    createVerificationFacts({
      overrides: {
        event: 'workflow_dispatch',
        ref: 'refs/heads/main',
        dispatch: { component: '', tag: '' },
      },
    }),
  );
  assert.ok(codes(missingInputs).includes(FAILURE_CODES.DISPATCH_INPUT_MISSING));

  const componentMismatch = verifyRelease(
    createVerificationFacts({
      overrides: {
        event: 'workflow_dispatch',
        ref: 'refs/heads/main',
        dispatch: { component: 'backend', tag: 'frontend-v1.0.0' },
      },
    }),
  );
  assert.ok(
    codes(componentMismatch).includes(FAILURE_CODES.DISPATCH_COMPONENT_MISMATCH),
  );

  const tagMismatch = verifyRelease(
    createVerificationFacts({
      overrides: {
        event: 'workflow_dispatch',
        ref: 'refs/heads/main',
        dispatch: { component: 'frontend', tag: 'frontend-v9.9.9' },
      },
    }),
  );
  assert.ok(codes(tagMismatch).includes(FAILURE_CODES.DISPATCH_TAG_MISMATCH));
});

test('API and read failures propagate stable failure codes', () => {
  const apiError = verifyRelease(
    createVerificationFacts({
      overrides: {
        release: null,
        readErrors: [
          { code: FAILURE_CODES.RELEASE_API_ERROR, message: 'API unavailable' },
        ],
      },
    }),
  );
  assert.equal(apiError.valid, false);
  assert.ok(codes(apiError).includes(FAILURE_CODES.RELEASE_API_ERROR));

  const packageReadError = verifyRelease(
    createVerificationFacts({
      overrides: {
        package: null,
        readErrors: [
          { code: FAILURE_CODES.PACKAGE_READ_ERROR, message: 'Unreadable' },
        ],
      },
    }),
  );
  assert.ok(codes(packageReadError).includes(FAILURE_CODES.PACKAGE_READ_ERROR));
});

test('unknown and malformed inputs fail closed', () => {
  for (const input of [null, undefined, {}, { event: 'push' }]) {
    const result = verifyRelease(input);
    assert.equal(result.valid, false);
    assert.ok(result.failures.length > 0);
  }

  const badEvent = verifyRelease(
    createVerificationFacts({ overrides: { event: 'push' } }),
  );
  assert.ok(codes(badEvent).includes(FAILURE_CODES.INVALID_EVENT));

  const badComponent = verifyRelease(
    createVerificationFacts({ overrides: { component: 'mobile' } }),
  );
  assert.ok(codes(badComponent).includes(FAILURE_CODES.INVALID_COMPONENT));

  const badReleaseRef = verifyRelease(
    createVerificationFacts({ overrides: { ref: 'refs/heads/main' } }),
  );
  assert.ok(codes(badReleaseRef).includes(FAILURE_CODES.INVALID_REF));
});
