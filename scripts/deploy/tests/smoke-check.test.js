import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBackendSmoke,
  evaluateFrontendSmoke,
  extractAssetPaths,
  getHeader,
  parseCacheControl,
} from '../smoke-check.js';
import {
  createBackendSmokeFacts,
  createFrontendSmokeFacts,
  createHttpResponse,
} from './fixtures.js';

/** @param {{ checks: Array<{ name: string, pass: boolean }> }} result */
function failedNames(result) {
  return result.checks.filter((check) => !check.pass).map((check) => check.name);
}

test('frontend smoke passes with HTML, deep-link, cache, asset hash, and public API URL', () => {
  const facts = createFrontendSmokeFacts();
  const result = evaluateFrontendSmoke(facts);
  assert.equal(result.pass, true, JSON.stringify(result.checks));
  assert.deepEqual(failedNames(result), []);
});

test('frontend smoke fails when root or deep-link is not HTML 200', () => {
  const rootFail = evaluateFrontendSmoke(
    createFrontendSmokeFacts({
      root: createHttpResponse({
        status: 404,
        headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-cache' },
        body: 'missing',
      }),
    }),
  );
  assert.equal(rootFail.pass, false);
  assert.ok(failedNames(rootFail).includes('frontend-root-html'));

  const deepFail = evaluateFrontendSmoke(
    createFrontendSmokeFacts({
      deepLink: createHttpResponse({
        status: 500,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' },
        body: '<html></html>',
      }),
    }),
  );
  assert.equal(deepFail.pass, false);
  assert.ok(failedNames(deepFail).includes('frontend-deep-link-html'));
});

test('frontend smoke fails when HTML caching allows stale content', () => {
  const result = evaluateFrontendSmoke(
    createFrontendSmokeFacts({
      root: createHttpResponse({
        headers: {
          'Content-Type': 'text/html',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
        body: '<script src="/assets/index-abc123.js"></script>',
      }),
    }),
  );
  assert.equal(result.pass, false);
  assert.ok(failedNames(result).includes('frontend-root-html-cache'));
});

test('frontend smoke fails when hashed asset has weak cache or missing file', () => {
  const weakCache = evaluateFrontendSmoke(
    createFrontendSmokeFacts({
      assets: [
        {
          path: '/assets/index-abc123.js',
          response: createHttpResponse({
            headers: {
              'Content-Type': 'application/javascript',
              'Cache-Control': 'no-cache',
            },
            body: 'https://api.example.com',
          }),
        },
      ],
    }),
  );
  assert.equal(weakCache.pass, false);
  assert.ok(failedNames(weakCache).includes('frontend-asset-cache'));

  const conflictingCache = evaluateFrontendSmoke(
    createFrontendSmokeFacts({
      assets: [
        {
          path: '/assets/index-abc123.js',
          response: createHttpResponse({
            headers: {
              'Content-Type': 'application/javascript',
              'Cache-Control':
                'public, max-age=31536000, immutable, no-cache, must-revalidate',
            },
            body: 'https://api.example.com',
          }),
        },
      ],
    }),
  );
  assert.equal(conflictingCache.pass, false);
  assert.ok(failedNames(conflictingCache).includes('frontend-asset-cache'));

  const missingAsset = evaluateFrontendSmoke(
    createFrontendSmokeFacts({ assets: [] }),
  );
  assert.equal(missingAsset.pass, false);
  assert.ok(failedNames(missingAsset).includes('frontend-asset-availability'));
  assert.ok(failedNames(missingAsset).includes('frontend-asset-cache'));
});

test('frontend smoke fails when configured public API URL is absent from JS', () => {
  const result = evaluateFrontendSmoke(
    createFrontendSmokeFacts({
      assets: [
        {
          path: '/assets/index-abc123.js',
          response: createHttpResponse({
            headers: {
              'Content-Type': 'application/javascript',
              'Cache-Control': 'public, max-age=31536000, immutable',
            },
            body: 'console.log("no api url");',
          }),
        },
      ],
    }),
  );
  assert.equal(result.pass, false);
  assert.ok(failedNames(result).includes('frontend-public-api-base-url'));

  const nonHttps = evaluateFrontendSmoke(
    createFrontendSmokeFacts({ expectedApiBaseUrl: 'http://api.example.com' }),
  );
  assert.equal(nonHttps.pass, false);
  assert.ok(
    failedNames(nonHttps).includes('frontend-public-api-base-url-configured'),
  );
});

test('frontend smoke requires at least one referenced hashed asset', () => {
  const result = evaluateFrontendSmoke(
    createFrontendSmokeFacts({
      root: createHttpResponse({
        headers: {
          'Content-Type': 'text/html',
          'Cache-Control': 'no-cache, must-revalidate',
        },
        body: '<html><body>no assets</body></html>',
      }),
      deepLink: createHttpResponse({
        headers: {
          'Content-Type': 'text/html',
          'Cache-Control': 'no-cache, must-revalidate',
        },
        body: '<html><body>no assets</body></html>',
      }),
      assets: [],
    }),
  );
  assert.equal(result.pass, false);
  assert.ok(failedNames(result).includes('frontend-asset-references'));
});

test('backend smoke passes health contract and CORS allow/deny', () => {
  const facts = createBackendSmokeFacts();
  const result = evaluateBackendSmoke(facts);
  assert.equal(result.pass, true, JSON.stringify(result.checks));
  assert.deepEqual(failedNames(result), []);
});

test('backend smoke fails on status, content type, body, and cache-control', () => {
  const statusFail = evaluateBackendSmoke(
    createBackendSmokeFacts({
      health: createHttpResponse({
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
        body: { status: 'ok' },
      }),
    }),
  );
  assert.ok(failedNames(statusFail).includes('backend-health-status'));

  const contentTypeFail = evaluateBackendSmoke(
    createBackendSmokeFacts({
      health: createHttpResponse({
        headers: {
          'Content-Type': 'text/plain',
          'Cache-Control': 'no-store',
        },
        body: '{"status":"ok"}',
      }),
    }),
  );
  assert.ok(failedNames(contentTypeFail).includes('backend-health-content-type'));

  const bodyFail = evaluateBackendSmoke(
    createBackendSmokeFacts({
      health: createHttpResponse({
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
        body: { status: 'degraded' },
      }),
    }),
  );
  assert.ok(failedNames(bodyFail).includes('backend-health-body'));

  const cacheFail = evaluateBackendSmoke(
    createBackendSmokeFacts({
      health: createHttpResponse({
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=60',
        },
        body: '{"status":"ok"}',
      }),
    }),
  );
  assert.ok(failedNames(cacheFail).includes('backend-health-cache-control'));
});

test('backend smoke fails on CORS allow-origin or missing Vary: Origin', () => {
  const allowedFail = evaluateBackendSmoke(
    createBackendSmokeFacts({
      allowedCors: createHttpResponse({
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': 'https://wrong.example.com',
          Vary: 'Origin',
        },
        body: { status: 'ok' },
      }),
    }),
  );
  assert.equal(allowedFail.pass, false);
  assert.ok(failedNames(allowedFail).includes('backend-cors-allowed'));

  const disallowedFail = evaluateBackendSmoke(
    createBackendSmokeFacts({
      disallowedCors: createHttpResponse({
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          Vary: 'Origin',
        },
        body: { status: 'ok' },
      }),
    }),
  );
  assert.equal(disallowedFail.pass, false);
  assert.ok(failedNames(disallowedFail).includes('backend-cors-disallowed'));

  const varyFail = evaluateBackendSmoke(
    createBackendSmokeFacts({
      disallowedCors: createHttpResponse({
        headers: { 'Content-Type': 'application/json' },
        body: { status: 'ok' },
      }),
    }),
  );
  assert.equal(varyFail.pass, false);
  assert.ok(failedNames(varyFail).includes('backend-cors-disallowed'));
});

test('header and asset parsing helpers are case-insensitive and deduplicated', () => {
  assert.equal(
    getHeader({ status: 200, headers: { 'Content-Type': 'text/html' } }, 'content-type'),
    'text/html',
  );
  assert.equal(
    parseCacheControl('Public, Max-Age=31536000, Immutable').has('immutable'),
    true,
  );
  assert.deepEqual(
    extractAssetPaths(
      '<script src="/assets/a-1.js"></script><link href="/assets/a-1.js"><link href="/assets/b-2.css">',
    ),
    ['/assets/a-1.js', '/assets/b-2.css'],
  );
});
