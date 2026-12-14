import { test } from 'node:test';
import assert from 'node:assert/strict';

import { matchComponentTags, parseComponentTag } from '../tags.js';

test('parses frontend and backend component tags', () => {
  assert.deepEqual(parseComponentTag('frontend-v1.0.0'), {
    component: 'frontend',
    version: '1.0.0',
    name: 'frontend-v1.0.0',
  });
  assert.deepEqual(parseComponentTag('backend-v2.3.4'), {
    component: 'backend',
    version: '2.3.4',
    name: 'backend-v2.3.4',
  });
});

test('rejects a tag without a component prefix', () => {
  assert.equal(parseComponentTag('v1.0.0'), null);
});

test('rejects a tag missing the -v separator', () => {
  assert.equal(parseComponentTag('frontend-1.0.0'), null);
});

test('rejects a tag with an unexpected prefix', () => {
  assert.equal(parseComponentTag('release-v1.0.0'), null);
});

test('rejects invalid semantic versions', () => {
  assert.equal(parseComponentTag('frontend-v1.0'), null);
  assert.equal(parseComponentTag('frontend-v1.0.0.0'), null);
  assert.equal(parseComponentTag('frontend-v1.0.0-rc.1'), null);
});

test('rejects non-string tags', () => {
  assert.equal(parseComponentTag(null), null);
  assert.equal(parseComponentTag(42), null);
});

test('frontend matching accepts frontend-v1.0.0 and rejects the backend tag', () => {
  const result = matchComponentTags(['frontend-v1.0.0', 'backend-v1.0.0'], 'frontend');
  assert.deepEqual(result.matchingTags, ['frontend-v1.0.0']);
  assert.deepEqual(
    result.rejected.map((entry) => entry.tag),
    ['backend-v1.0.0'],
  );
});

test('backend matching accepts backend-v1.0.0 and rejects the frontend tag', () => {
  const result = matchComponentTags(['backend-v1.0.0', 'frontend-v1.0.0'], 'backend');
  assert.deepEqual(result.matchingTags, ['backend-v1.0.0']);
  assert.deepEqual(
    result.rejected.map((entry) => entry.tag),
    ['frontend-v1.0.0'],
  );
});

test('a component match requires the matching prefix', () => {
  const result = matchComponentTags(['frontend-v1.0.0'], 'backend');
  assert.deepEqual(result.matchingTags, []);
  assert.equal(result.rejected.length, 1);
});

test('both packages remain independent within one tag list', () => {
  const tags = ['frontend-v1.0.0', 'backend-v1.1.0', 'frontend-v1.0.1', 'not-a-release'];
  assert.deepEqual(matchComponentTags(tags, 'frontend').matchingTags, [
    'frontend-v1.0.0',
    'frontend-v1.0.1',
  ]);
  assert.deepEqual(matchComponentTags(tags, 'backend').matchingTags, ['backend-v1.1.0']);
});

test('rejected entries include malformed tags', () => {
  const result = matchComponentTags(['frontend-v1.0.0', 'frontend-v1.0', 7], 'frontend');
  assert.deepEqual(result.matchingTags, ['frontend-v1.0.0']);
  assert.equal(result.rejected.length, 2);
});
