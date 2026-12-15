/**
 * Post-deploy smoke checks for both components.
 *
 * Pure rule evaluators are exported for offline tests; a thin CLI performs
 * bounded HTTP requests using scripts/deploy/lib.js and never reads or logs
 * provider credentials.
 */

import { pathToFileURL } from 'node:url';
import {
  DEPLOY_TIMEOUTS,
  EXIT_CODES,
  FRONTEND_DEEP_LINK_PATH,
  HEALTH_PATH,
  MIN_ASSET_CACHE_AGE_SECONDS,
  PUBLIC_ENV_NAMES,
} from './constants.js';
import {
  DeploymentError,
  fetchWithTimeout,
  parseCliArgs,
  reportStructuredError,
  requireCliArg,
} from './lib.js';

/**
 * @typedef {{
 *   status: number,
 *   headers?: Record<string, string> | Headers,
 *   body?: string,
 * }} HttpObservation
 * @typedef {{ name: string, pass: boolean, detail?: string }} SmokeCheck
 * @typedef {{ pass: boolean, checks: SmokeCheck[] }} SmokeResult
 */

/**
 * Read a header case-insensitively from an observation.
 *
 * @param {HttpObservation | undefined | null} observation
 * @param {string} name
 * @returns {string | null}
 */
export function getHeader(observation, name) {
  const headers = observation?.headers;
  if (!headers) return null;
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  const lowerName = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerName) return value;
  }
  return null;
}

/**
 * Parse a Cache-Control header into lowercase directives.
 *
 * @param {string | null} value
 * @returns {Set<string>}
 */
export function parseCacheControl(value) {
  /** @type {Set<string>} */
  const directives = new Set();
  if (typeof value !== 'string') return directives;
  for (const part of value.split(',')) {
    const directive = part.trim().toLowerCase();
    if (directive.length > 0) directives.add(directive);
  }
  return directives;
}

/**
 * Extract a max-age value from parsed Cache-Control directives.
 *
 * @param {Set<string>} directives
 * @returns {number | null}
 */
export function getMaxAgeSeconds(directives) {
  for (const directive of directives) {
    const match = /^max-age=(\d+)$/.exec(directive);
    if (match) return Number.parseInt(match[1], 10);
  }
  return null;
}

/**
 * @param {string | null} value
 * @param {string} token
 */
function includesToken(value, token) {
  if (typeof value !== 'string') return false;
  return value
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .includes(token.toLowerCase());
}

/**
 * Extract referenced hashed `/assets/*` URLs from HTML.
 *
 * @param {string | undefined} html
 * @returns {string[]}
 */
export function extractAssetPaths(html) {
  if (typeof html !== 'string') return [];
  const matches = html.match(/\/assets\/[A-Za-z0-9._~-]+\.[A-Za-z0-9]+/g) ?? [];
  return [...new Set(matches)];
}

/**
 * @param {SmokeCheck[]} checks
 * @param {string} name
 * @param {boolean} pass
 * @param {string} [detail]
 */
function addCheck(checks, name, pass, detail) {
  /** @type {SmokeCheck} */
  const check = { name, pass };
  if (!pass && detail) check.detail = detail;
  checks.push(check);
}

/**
 * Evaluate frontend smoke rules.
 *
 * @param {{
 *   expectedApiBaseUrl: string,
 *   root: HttpObservation,
 *   deepLink: HttpObservation,
 *   assets: Array<{ path: string, response: HttpObservation }>,
 * }} facts
 * @returns {SmokeResult}
 */
export function evaluateFrontendSmoke(facts) {
  /** @type {SmokeCheck[]} */
  const checks = [];
  const root = facts.root;
  const deepLink = facts.deepLink;
  const assets = Array.isArray(facts.assets) ? facts.assets : [];

  const rootContentType = getHeader(root, 'content-type') ?? '';
  addCheck(
    checks,
    'frontend-root-html',
    root?.status === 200 && rootContentType.toLowerCase().includes('text/html'),
    `Expected HTML 200, got ${root?.status ?? 'none'} (${rootContentType || 'no content-type'}).`,
  );

  const deepContentType = getHeader(deepLink, 'content-type') ?? '';
  addCheck(
    checks,
    'frontend-deep-link-html',
    deepLink?.status === 200 &&
      deepContentType.toLowerCase().includes('text/html'),
    `Expected deep-link HTML 200, got ${deepLink?.status ?? 'none'} (${deepContentType || 'no content-type'}).`,
  );

  const rootCache = parseCacheControl(getHeader(root, 'cache-control'));
  addCheck(
    checks,
    'frontend-root-html-cache',
    rootCache.has('no-cache') || rootCache.has('must-revalidate'),
    'Root HTML must be served with no-cache or must-revalidate.',
  );

  const deepCache = parseCacheControl(getHeader(deepLink, 'cache-control'));
  addCheck(
    checks,
    'frontend-deep-link-html-cache',
    deepCache.has('no-cache') || deepCache.has('must-revalidate'),
    'Deep-link HTML must be served with no-cache or must-revalidate.',
  );

  const references = extractAssetPaths(root?.body);
  addCheck(
    checks,
    'frontend-asset-references',
    references.length > 0,
    'HTML must reference at least one hashed /assets/* file.',
  );

  const assetsByPath = new Map(assets.map((asset) => [asset.path, asset.response]));
  const missingPaths = references.filter((path) => !assetsByPath.has(path));
  addCheck(
    checks,
    'frontend-asset-availability',
    references.length > 0 &&
      missingPaths.length === 0 &&
      references.every((path) => assetsByPath.get(path)?.status === 200),
    missingPaths.length > 0
      ? `Missing asset observations: ${missingPaths.join(', ')}.`
      : 'Every referenced hashed asset must return HTTP 200.',
  );

  const assetCachePass = references.every((path) => {
    const response = assetsByPath.get(path);
    if (!response) return false;
    const directives = parseCacheControl(getHeader(response, 'cache-control'));
    const maxAge = getMaxAgeSeconds(directives);
    return (
      maxAge !== null &&
      maxAge >= MIN_ASSET_CACHE_AGE_SECONDS &&
      directives.has('public') &&
      directives.has('immutable') &&
      !directives.has('no-cache') &&
      !directives.has('no-store') &&
      !directives.has('must-revalidate')
    );
  });
  addCheck(
    checks,
    'frontend-asset-cache',
    references.length > 0 && assetCachePass,
    'Hashed assets require public, max-age >= 31536000, immutable without no-cache/no-store/must-revalidate.',
  );

  const expectedApi = facts.expectedApiBaseUrl;
  let validExpectedApi = false;
  try {
    const url = new URL(expectedApi);
    validExpectedApi = url.protocol === 'https:' && url.origin === expectedApi;
  } catch {
    validExpectedApi = false;
  }
  addCheck(
    checks,
    'frontend-public-api-base-url-configured',
    validExpectedApi,
    'VITE_API_BASE_URL must be an absolute HTTPS origin.',
  );

  const jsAssets = assets.filter((asset) => asset.path.endsWith('.js'));
  const apiFound =
    typeof expectedApi === 'string' &&
    expectedApi.length > 0 &&
    jsAssets.some(
      (asset) =>
        asset.response?.status === 200 &&
        typeof asset.response.body === 'string' &&
        asset.response.body.includes(expectedApi),
    );
  addCheck(
    checks,
    'frontend-public-api-base-url',
    apiFound,
    'Built JavaScript must contain the configured VITE_API_BASE_URL.',
  );

  return { pass: checks.every((check) => check.pass), checks };
}

/**
 * Evaluate backend smoke rules.
 *
 * @param {{
 *   allowedOrigin: string,
 *   health: HttpObservation,
 *   allowedCors: HttpObservation,
 *   disallowedCors: HttpObservation,
 * }} facts
 * @returns {SmokeResult}
 */
export function evaluateBackendSmoke(facts) {
  /** @type {SmokeCheck[]} */
  const checks = [];
  const health = facts.health;
  const contentType = getHeader(health, 'content-type') ?? '';

  addCheck(
    checks,
    'backend-health-status',
    health?.status === 200,
    `Expected health status 200, got ${health?.status ?? 'none'}.`,
  );
  addCheck(
    checks,
    'backend-health-content-type',
    contentType.toLowerCase().includes('application/json'),
    'Health response must be application/json.',
  );

  let bodyMatches = false;
  try {
    const parsed = JSON.parse(health?.body ?? '');
    bodyMatches =
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      Object.keys(parsed).length === 1 &&
      parsed.status === 'ok';
  } catch {
    bodyMatches = false;
  }
  addCheck(
    checks,
    'backend-health-body',
    bodyMatches,
    'Health body must be exactly {"status":"ok"}.',
  );

  const healthCache = parseCacheControl(getHeader(health, 'cache-control'));
  addCheck(
    checks,
    'backend-health-cache-control',
    healthCache.has('no-store'),
    'Health response must set Cache-Control: no-store.',
  );

  const allowedOrigin = facts.allowedOrigin;
  const allowedOriginValid =
    typeof allowedOrigin === 'string' &&
    allowedOrigin.length > 0 &&
    allowedOrigin !== '*' &&
    (() => {
      try {
        const url = new URL(allowedOrigin);
        return url.protocol === 'https:' && url.origin === allowedOrigin;
      } catch {
        return false;
      }
    })();

  const allowedCorsHeaders = facts.allowedCors;
  addCheck(
    checks,
    'backend-cors-allowed',
    allowedOriginValid &&
      getHeader(allowedCorsHeaders, 'access-control-allow-origin') ===
        allowedOrigin &&
      includesToken(getHeader(allowedCorsHeaders, 'vary'), 'origin'),
    'Allowed origin must get exact Access-Control-Allow-Origin and Vary: Origin.',
  );

  const disallowedCorsHeaders = facts.disallowedCors;
  addCheck(
    checks,
    'backend-cors-disallowed',
    getHeader(disallowedCorsHeaders, 'access-control-allow-origin') === null &&
      includesToken(getHeader(disallowedCorsHeaders, 'vary'), 'origin'),
    'Disallowed origin must receive no Access-Control-Allow-Origin and keep Vary: Origin.',
  );

  return { pass: checks.every((check) => check.pass), checks };
}

/**
 * Convert a fetch Response into an observation consumed by the evaluators.
 *
 * @param {Response} response
 * @param {string} [body]
 * @returns {HttpObservation}
 */
function toObservation(response, body = '') {
  /** @type {Record<string, string>} */
  const headers = {};
  response.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return { status: response.status, headers, body };
}

/** @param {string} baseUrl @param {string} path */
function joinUrl(baseUrl, path) {
  return new URL(path, `${baseUrl.replace(/\/+$/, '')}/`).toString();
}

/** @param {string} url */
function configuredError(url, name) {
  return new DeploymentError(
    `${name} must be configured as an absolute HTTPS URL.`,
    { code: 'CONFIG_MISSING', exitCode: EXIT_CODES.ERROR },
  );
}

/** @param {unknown} value @returns {value is string} */
function isHttpsOrigin(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch {
    return false;
  }
}

/**
 * Run the smoke-check CLI. Exported for potential injection; main guard invokes it.
 *
 * @param {string[]} argv
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   stdout?: { write: (text: string) => void },
 *   stderr?: { write: (text: string) => void },
 * }} [dependencies]
 * @returns {Promise<number>}
 */
export async function runSmokeCheckCli(argv, dependencies = {}) {
  const args = parseCliArgs(argv);
  const component = requireCliArg(args, 'component');
  if (component !== 'frontend' && component !== 'backend') {
    throw new DeploymentError('Component must be frontend or backend.', {
      code: 'INVALID_ARGUMENT',
    });
  }

  const env = dependencies.env ?? process.env;
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const timeoutMs = dependencies.timeoutMs ?? DEPLOY_TIMEOUTS.httpMs;
  const stdout = dependencies.stdout ?? process.stdout;
  const stderr = dependencies.stderr ?? process.stderr;

  /** @type {SmokeResult} */
  let result;

  if (component === 'frontend') {
    const origin =
      typeof args.url === 'string'
        ? args.url
        : env[PUBLIC_ENV_NAMES.frontendOrigin];
    const apiBaseUrl =
      typeof args['api-base-url'] === 'string'
        ? args['api-base-url']
        : env[PUBLIC_ENV_NAMES.apiBaseUrl];
    if (!isHttpsOrigin(origin)) {
      throw configuredError(origin, PUBLIC_ENV_NAMES.frontendOrigin);
    }
    if (!isHttpsOrigin(apiBaseUrl)) {
      throw configuredError(apiBaseUrl, PUBLIC_ENV_NAMES.apiBaseUrl);
    }

    const rootResponse = await fetchWithTimeout(
      joinUrl(origin, '/'),
      { headers: { Accept: 'text/html' } },
      { fetchImpl, timeoutMs },
    );
    const rootBody = await rootResponse.text();
    const root = toObservation(rootResponse, rootBody);

    const deepLinkResponse = await fetchWithTimeout(
      joinUrl(origin, FRONTEND_DEEP_LINK_PATH),
      { headers: { Accept: 'text/html' } },
      { fetchImpl, timeoutMs },
    );
    const deepLinkBody = await deepLinkResponse.text();
    const deepLink = toObservation(deepLinkResponse, deepLinkBody);

    const references = extractAssetPaths(rootBody);
    /** @type {Array<{ path: string, response: HttpObservation }>} */
    const assets = [];
    for (const path of references) {
      const assetResponse = await fetchWithTimeout(
        joinUrl(origin, path),
        { headers: { Accept: '*/*' } },
        { fetchImpl, timeoutMs },
      );
      const assetBody = await assetResponse.text();
      assets.push({ path, response: toObservation(assetResponse, assetBody) });
    }

    result = evaluateFrontendSmoke({
      expectedApiBaseUrl: apiBaseUrl,
      root,
      deepLink,
      assets,
    });
  } else {
    const backendUrl =
      typeof args.url === 'string'
        ? args.url
        : env[PUBLIC_ENV_NAMES.backendUrl];
    const allowedOrigin =
      typeof args.origin === 'string'
        ? args.origin
        : env[PUBLIC_ENV_NAMES.frontendOrigin];
    if (!isHttpsOrigin(backendUrl)) {
      throw configuredError(backendUrl, PUBLIC_ENV_NAMES.backendUrl);
    }
    if (!isHttpsOrigin(allowedOrigin)) {
      throw configuredError(allowedOrigin, PUBLIC_ENV_NAMES.frontendOrigin);
    }

    const healthUrl = joinUrl(backendUrl, HEALTH_PATH);
    const healthResponse = await fetchWithTimeout(
      healthUrl,
      { headers: { Accept: 'application/json' } },
      { fetchImpl, timeoutMs },
    );
    const health = toObservation(healthResponse, await healthResponse.text());

    const allowedResponse = await fetchWithTimeout(
      healthUrl,
      { headers: { Accept: 'application/json', Origin: allowedOrigin } },
      { fetchImpl, timeoutMs },
    );
    const allowedCors = toObservation(
      allowedResponse,
      await allowedResponse.text(),
    );

    const disallowedOrigin = 'http://localhost:5173';
    const disallowedResponse = await fetchWithTimeout(
      healthUrl,
      { headers: { Accept: 'application/json', Origin: disallowedOrigin } },
      { fetchImpl, timeoutMs },
    );
    const disallowedCors = toObservation(
      disallowedResponse,
      await disallowedResponse.text(),
    );

    result = evaluateBackendSmoke({
      allowedOrigin,
      health,
      allowedCors,
      disallowedCors,
    });
  }

  for (const check of result.checks) {
    const line = `${check.pass ? 'PASS' : 'FAIL'} ${check.name}${check.detail ? `: ${check.detail}` : ''}\n`;
    (check.pass ? stdout : stderr).write(line);
  }

  return result.pass ? EXIT_CODES.PASS : EXIT_CODES.FAIL;
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runSmokeCheckCli(process.argv.slice(2))
    .then((exitCode) => process.exit(exitCode))
    .catch((error) => {
      process.exit(reportStructuredError(error));
    });
}
