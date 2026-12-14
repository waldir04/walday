/**
 * Shared deployment constants.
 *
 * Deployment tooling, workflow contract tests, and provider configuration refer
 * to these values so components, environments, paths, headers, and timeouts are
 * defined exactly once and contain no secrets (Constitution Principle XI).
 */

/** The deployable components, in canonical order. */
export const COMPONENTS = ['frontend', 'backend'];

/** Protected GitHub production environments per component. */
export const PROTECTED_ENVIRONMENTS = {
  frontend: 'production-frontend',
  backend: 'production-backend',
};

/** Non-cancelling GitHub Actions concurrency groups per component. */
export const CONCURRENCY_GROUPS = {
  frontend: 'deploy-frontend-production',
  backend: 'deploy-backend-production',
};

/** Package directories relative to the repository root. */
export const PACKAGE_PATHS = {
  frontend: 'frontend',
  backend: 'backend',
};

/** Additive backend liveness endpoint and its mount path. */
export const HEALTH_PATH = '/api/health';
export const API_MOUNT_PATH = '/api';

/** Public API paths, for documentation and smoke checks. */
export const API_BASE_PATHS = {
  mount: API_MOUNT_PATH,
  health: HEALTH_PATH,
  weather: '/api/weather',
  locations: '/api/weather/locations',
};

/** Required cache-control values for frontend delivery. */
export const CACHE_HEADER_VALUES = {
  assets: 'public, max-age=31536000, immutable',
  html: 'no-cache, must-revalidate',
};

/** Minimum acceptable cache lifetime for hashed assets, in seconds. */
export const MIN_ASSET_CACHE_AGE_SECONDS = 31536000;

/** Client route used for SPA deep-link smoke checks. */
export const FRONTEND_DEEP_LINK_PATH = '/tasks';

/** Public configuration variable names. */
export const PUBLIC_ENV_NAMES = {
  apiBaseUrl: 'VITE_API_BASE_URL',
  frontendOrigin: 'PRODUCTION_FRONTEND_ORIGIN',
  backendUrl: 'PRODUCTION_BACKEND_URL',
};

/** Provider credential variable names (values never committed). */
export const CREDENTIAL_ENV_NAMES = {
  cloudflareApiToken: 'CLOUDFLARE_API_TOKEN',
  cloudflareAccountId: 'CLOUDFLARE_ACCOUNT_ID',
  renderApiKey: 'RENDER_API_KEY',
  renderServiceId: 'RENDER_SERVICE_ID',
};

/** Bounded HTTP and polling timeouts in milliseconds. */
export const DEPLOY_TIMEOUTS = {
  httpMs: 10_000,
  pollIntervalMs: 10_000,
  pollTimeoutMs: 600_000,
};

/** Provider API base URLs. */
export const GITHUB_API_BASE_URL = 'https://api.github.com';
export const RENDER_API_BASE_URL = 'https://api.render.com/v1';

/** Public API version header used for read-only GitHub release lookups. */
export const GITHUB_API_VERSION = '2022-11-28';

/** Pinned Cloudflare Wrangler CLI version used by the deployment workflow. */
export const WRANGLER_VERSION = '4.42.0';

/** Render deploy statuses grouped for bounded polling decisions. */
export const RENDER_DEPLOY_STATUSES = {
  live: 'live',
  failed: new Set([
    'build_failed',
    'update_failed',
    'pre_deploy_failed',
    'canceled',
    'cancelled',
    'deactivated',
  ]),
};

/** Stable exit codes shared by deployment CLIs. */
export const EXIT_CODES = {
  PASS: 0,
  FAIL: 1,
  ERROR: 2,
};
