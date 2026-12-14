/**
 * Offline fixtures for deployment tooling tests.
 *
 * Factories are pure and write nothing; they never perform network calls.
 */

/**
 * @param {Record<string, unknown>} [overrides]
 * @returns {{ packageJsonVersion: string, packageLockVersion: string, packageLockRootVersion: string }}
 */
export function createPackageVersions(version = '1.0.0', overrides = {}) {
  return {
    packageJsonVersion: version,
    packageLockVersion: version,
    packageLockRootVersion: version,
    ...overrides,
  };
}

/**
 * @param {{
 *   tag?: string,
 *   exists?: boolean,
 *   draft?: boolean,
 *   prerelease?: boolean,
 *   published?: boolean,
 * }} [options]
 */
export function createReleaseRecord(options = {}) {
  const tag = options.tag ?? 'frontend-v1.0.0';
  return {
    exists: options.exists ?? true,
    tag_name: options.tag_name ?? tag,
    draft: options.draft ?? false,
    prerelease: options.prerelease ?? false,
    published: options.published ?? true,
  };
}

/**
 * @param {{ component?: string, version?: string }} [options]
 */
export function createComponentRelease(options = {}) {
  const component = options.component ?? 'frontend';
  const version = options.version ?? '1.0.0';
  return createReleaseRecord({ tag: `${component}-v${version}` });
}

/**
 * Build verification facts matching the release-verification contract.
 *
 * @param {{
 *   component?: 'frontend' | 'backend',
 *   version?: string,
 *   tag?: string,
 *   commit?: string,
 *   overrides?: Record<string, unknown>,
 * }} [options]
 * @returns {Record<string, unknown>}
 */
export function createVerificationFacts(options = {}) {
  const component = options.component ?? 'frontend';
  const version = options.version ?? '1.0.0';
  const tag = options.tag ?? `${component}-v${version}`;
  const commit = options.commit ?? 'a'.repeat(40);

  const base = {
    event: 'release',
    component,
    tag,
    ref: `refs/tags/${tag}`,
    dispatch: null,
    repository: { isShallow: false, originMainAvailable: true },
    tagResolution: {
      exists: true,
      matchCount: 1,
      refObjectType: 'tag',
      commitSha: commit,
    },
    ancestry: { isAncestorOfMain: true },
    release: {
      exists: true,
      tag_name: tag,
      draft: false,
      prerelease: false,
      published: true,
    },
    package: createPackageVersions(version),
    readErrors: [],
  };

  return mergeFacts(base, options.overrides ?? {});
}

/**
 * @param {Record<string, unknown>} base
 * @param {Record<string, unknown>} overrides
 */
function mergeFacts(base, overrides) {
  /** @type {Record<string, unknown>} */
  const result = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    const current = result[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      current &&
      typeof current === 'object' &&
      !Array.isArray(current)
    ) {
      result[key] = { ...current, ...value };
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Synthetic HTTP response observation for pure smoke-check tests.
 *
 * @param {{
 *   status?: number,
 *   headers?: Record<string, string>,
 *   body?: string | Record<string, unknown> | unknown[],
 * }} [options]
 */
export function createHttpResponse(options = {}) {
  const rawHeaders = options.headers ?? {};
  /** @type {Record<string, string>} */
  const headers = {};
  for (const [name, value] of Object.entries(rawHeaders)) {
    headers[name.toLowerCase()] = value;
  }
  const body =
    typeof options.body === 'string'
      ? options.body
      : JSON.stringify(options.body ?? '');
  return {
    status: options.status ?? 200,
    headers,
    body,
  };
}

/**
 * Build a complete frontend smoke-check input fixture.
 *
 * @param {Record<string, unknown>} [overrides]
 */
export function createFrontendSmokeFacts(overrides = {}) {
  const apiBaseUrl = overrides.expectedApiBaseUrl ?? 'https://api.example.com';
  const html = '<!doctype html><html><head><script src="/assets/index-abc123.js"></script></head><body><div id="root"></div></body></html>';
  const base = {
    expectedApiBaseUrl: apiBaseUrl,
    root: createHttpResponse({
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, must-revalidate',
      },
      body: html,
    }),
    deepLink: createHttpResponse({
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, must-revalidate',
      },
      body: html,
    }),
    assets: [
      {
        path: '/assets/index-abc123.js',
        response: createHttpResponse({
          headers: {
            'Content-Type': 'application/javascript',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
          body: `const apiBaseUrl = "${apiBaseUrl}";`,
        }),
      },
    ],
  };
  return mergeNested(base, overrides);
}

/**
 * Build a complete backend smoke-check input fixture.
 *
 * @param {Record<string, unknown>} [overrides]
 */
export function createBackendSmokeFacts(overrides = {}) {
  const allowedOrigin = overrides.allowedOrigin ?? 'https://app.example.com';
  const base = {
    allowedOrigin,
    health: createHttpResponse({
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      body: { status: 'ok' },
    }),
    allowedCors: createHttpResponse({
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': allowedOrigin,
        Vary: 'Origin',
      },
      body: { status: 'ok' },
    }),
    disallowedCors: createHttpResponse({
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        Vary: 'Origin',
      },
      body: { status: 'ok' },
    }),
  };
  return mergeNested(base, overrides);
}

/**
 * @param {Record<string, unknown>} base
 * @param {Record<string, unknown>} overrides
 */
function mergeNested(base, overrides) {
  /** @type {Record<string, unknown>} */
  const result = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (key === 'expectedApiBaseUrl' || key === 'allowedOrigin') continue;
    result[key] = value;
  }
  return result;
}
