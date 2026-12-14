/**
 * Render commit-targeted deployment helper.
 *
 * Pure URL/body builders are exported for offline tests. The CLI uses Render's
 * deployment API with the verified commit SHA, captures the active deploy for
 * post-smoke restoration, polls with bounded timeout, and never logs secrets.
 */

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  CREDENTIAL_ENV_NAMES,
  DEPLOY_TIMEOUTS,
  EXIT_CODES,
  RENDER_API_BASE_URL,
  RENDER_DEPLOY_STATUSES,
} from './constants.js';
import {
  DeploymentError,
  fetchWithTimeout,
  parseCliArgs,
  reportStructuredError,
  requireCliArg,
} from './lib.js';

/**
 * @param {string} apiBaseUrl
 * @param {string} path
 */
function apiUrl(apiBaseUrl, path) {
  return `${apiBaseUrl.replace(/\/+$/, '')}${path}`;
}

/** @param {string} serviceId */
function servicePath(serviceId) {
  return `/services/${encodeURIComponent(serviceId)}`;
}

const JSON_HEADERS = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

/**
 * Build a commit-targeted Render deploy request.
 *
 * @param {{ serviceId: string, commitId: string, apiBaseUrl?: string }} options
 */
export function buildDeployRequest({
  serviceId,
  commitId,
  apiBaseUrl = RENDER_API_BASE_URL,
}) {
  return {
    url: apiUrl(apiBaseUrl, `${servicePath(serviceId)}/deploys`),
    method: 'POST',
    headers: { ...JSON_HEADERS },
    body: JSON.stringify({ commitId }),
  };
}

/**
 * @param {{ serviceId: string, limit?: number, apiBaseUrl?: string }} options
 */
export function buildListDeploysRequest({
  serviceId,
  limit = 20,
  apiBaseUrl = RENDER_API_BASE_URL,
}) {
  return {
    url: apiUrl(
      apiBaseUrl,
      `${servicePath(serviceId)}/deploys?limit=${encodeURIComponent(String(limit))}`,
    ),
    method: 'GET',
    headers: { Accept: 'application/json' },
  };
}

/**
 * @param {{ serviceId: string, deployId: string, apiBaseUrl?: string }} options
 */
export function buildDeployStatusRequest({
  serviceId,
  deployId,
  apiBaseUrl = RENDER_API_BASE_URL,
}) {
  return {
    url: apiUrl(
      apiBaseUrl,
      `${servicePath(serviceId)}/deploys/${encodeURIComponent(deployId)}`,
    ),
    method: 'GET',
    headers: { Accept: 'application/json' },
  };
}

/**
 * @param {{ serviceId: string, deployId: string, apiBaseUrl?: string }} options
 */
export function buildRollbackRequest({
  serviceId,
  deployId,
  apiBaseUrl = RENDER_API_BASE_URL,
}) {
  return {
    url: apiUrl(apiBaseUrl, `${servicePath(serviceId)}/rollback`),
    method: 'POST',
    headers: { ...JSON_HEADERS },
    body: JSON.stringify({ deployId }),
  };
}

/**
 * Normalize Render list-deploy payload shapes into deploy records.
 *
 * @param {unknown} payload
 * @returns {Array<Record<string, unknown>>}
 */
export function extractDeploys(payload) {
  /** @type {unknown} */
  let list = payload;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const record = /** @type {Record<string, unknown>} */ (payload);
    list = record.deploys ?? record.data ?? record.items ?? [];
  }
  if (!Array.isArray(list)) return [];
  /** @type {Array<Record<string, unknown>>} */
  const deploys = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const record = /** @type {Record<string, unknown>} */ (item);
    const candidate =
      record.deploy && typeof record.deploy === 'object'
        ? /** @type {Record<string, unknown>} */ (record.deploy)
        : record;
    if (typeof candidate.id === 'string') {
      deploys.push(candidate);
    }
  }
  return deploys;
}

/**
 * Select the currently live deployment from a list payload.
 *
 * @param {unknown} payload
 * @returns {{ id: string, status?: string } | null}
 */
export function selectActiveDeploy(payload) {
  const deploys = extractDeploys(payload);
  const live = deploys.find((deploy) => deploy.status === RENDER_DEPLOY_STATUSES.live);
  if (!live || typeof live.id !== 'string') return null;
  return {
    id: live.id,
    status: typeof live.status === 'string' ? live.status : undefined,
  };
}

/**
 * Extract one deploy record from a Render response body.
 *
 * @param {unknown} payload
 * @returns {{ id: string, status: string } | null}
 */
export function parseDeployRecord(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const record = /** @type {Record<string, unknown>} */ (payload);
  const candidate =
    record.deploy && typeof record.deploy === 'object'
      ? /** @type {Record<string, unknown>} */ (record.deploy)
      : record;
  if (typeof candidate.id !== 'string') return null;
  return {
    id: candidate.id,
    status: typeof candidate.status === 'string' ? candidate.status : '',
  };
}

/**
 * Classify a Render deploy status for polling.
 *
 * @param {string} status
 * @returns {'live' | 'failed' | 'pending'}
 */
export function evaluateDeployStatus(status) {
  if (status === RENDER_DEPLOY_STATUSES.live) return 'live';
  if (RENDER_DEPLOY_STATUSES.failed.has(status)) return 'failed';
  return 'pending';
}

/** @param {string} apiKey */
function authorizationHeaders(apiKey) {
  return { Authorization: `Bearer ${apiKey}` };
}

/**
 * @param {ReturnType<typeof fetchWithTimeout>} responsePromise
 * @param {string} code
 */
async function expectOk(responsePromise, code) {
  const response = await responsePromise;
  if (!response.ok) {
    throw new DeploymentError(
      `Render API request failed with status ${response.status}.`,
      { code, exitCode: EXIT_CODES.ERROR },
    );
  }
  return response;
}

/** @param {Response} response */
async function readJson(response) {
  try {
    return await response.json();
  } catch {
    throw new DeploymentError('Render API returned unreadable JSON.', {
      code: 'RENDER_API_ERROR',
      exitCode: EXIT_CODES.ERROR,
    });
  }
}

/**
 * Run the Render deployment CLI.
 *
 * @param {string[]} argv
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   sleep?: (ms: number) => Promise<void>,
 *   timeoutMs?: number,
 *   pollIntervalMs?: number,
 *   pollTimeoutMs?: number,
 *   apiBaseUrl?: string,
 *   stdout?: { write: (text: string) => void },
 *   stderr?: { write: (text: string) => void },
 * }} [dependencies]
 * @returns {Promise<number>}
 */
export async function runRenderDeployCli(argv, dependencies = {}) {
  const [command, ...rest] = argv;
  if (command !== 'deploy' && command !== 'rollback') {
    throw new DeploymentError('Command must be deploy or rollback.', {
      code: 'INVALID_ARGUMENT',
    });
  }
  const args = parseCliArgs(rest);
  const env = dependencies.env ?? process.env;
  const apiKey = env[CREDENTIAL_ENV_NAMES.renderApiKey];
  const serviceId = env[CREDENTIAL_ENV_NAMES.renderServiceId];
  if (!apiKey || !serviceId) {
    throw new DeploymentError(
      'Render credentials are not configured (RENDER_API_KEY / RENDER_SERVICE_ID).',
      { code: 'CONFIG_MISSING', exitCode: EXIT_CODES.ERROR },
    );
  }

  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const timeoutMs = dependencies.timeoutMs ?? DEPLOY_TIMEOUTS.httpMs;
  const apiBaseUrl =
    dependencies.apiBaseUrl ??
    env.RENDER_API_BASE_URL ??
    RENDER_API_BASE_URL;
  const auth = authorizationHeaders(apiKey);

  /** @param {ReturnType<typeof buildDeployRequest>} request */
  const send = (request) =>
    fetchWithTimeout(
      request.url,
      {
        method: request.method,
        headers: { ...request.headers, ...auth },
        ...(request.body === undefined ? {} : { body: request.body }),
      },
      { fetchImpl, timeoutMs },
    );

  if (command === 'rollback') {
    const deployId = requireCliArg(args, 'deploy-id');
    const request = buildRollbackRequest({ serviceId, deployId, apiBaseUrl });
    await expectOk(send(request), 'RENDER_ROLLBACK_FAILED');
    return EXIT_CODES.PASS;
  }

  const commitId = requireCliArg(args, 'commit');
  const listRequest = buildListDeploysRequest({ serviceId, apiBaseUrl });
  const listResponse = await send(listRequest);
  if (!listResponse.ok) {
    throw new DeploymentError(
      `Render API request failed with status ${listResponse.status}.`,
      { code: 'RENDER_API_ERROR', exitCode: EXIT_CODES.ERROR },
    );
  }
  const activeDeploy = selectActiveDeploy(await readJson(listResponse));

  const deployRequest = buildDeployRequest({ serviceId, commitId, apiBaseUrl });
  const deployResponse = await send(deployRequest);
  if (!deployResponse.ok) {
    throw new DeploymentError(
      `Render API request failed with status ${deployResponse.status}.`,
      { code: 'RENDER_DEPLOY_FAILED', exitCode: EXIT_CODES.ERROR },
    );
  }
  const created = parseDeployRecord(await readJson(deployResponse));
  if (!created) {
    throw new DeploymentError('Render deploy response did not include an id.', {
      code: 'RENDER_API_ERROR',
      exitCode: EXIT_CODES.ERROR,
    });
  }

  const pollIntervalMs =
    dependencies.pollIntervalMs ?? DEPLOY_TIMEOUTS.pollIntervalMs;
  const pollTimeoutMs =
    dependencies.pollTimeoutMs ?? DEPLOY_TIMEOUTS.pollTimeoutMs;
  const sleep =
    dependencies.sleep ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + pollTimeoutMs;

  let current = created;
  while (true) {
    const state = evaluateDeployStatus(current.status);
    if (state === 'live') break;
    if (state === 'failed') {
      throw new DeploymentError(
        `Render deploy finished with status ${current.status}.`,
        { code: 'RENDER_DEPLOY_FAILED', exitCode: EXIT_CODES.ERROR },
      );
    }
    if (Date.now() >= deadline) {
      throw new DeploymentError('Render deploy polling timed out.', {
        code: 'RENDER_DEPLOY_TIMEOUT',
        exitCode: EXIT_CODES.ERROR,
      });
    }
    await sleep(pollIntervalMs);
    const statusRequest = buildDeployStatusRequest({
      serviceId,
      deployId: current.id,
      apiBaseUrl,
    });
    const statusResponse = await send(statusRequest);
    if (!statusResponse.ok) {
      throw new DeploymentError(
        `Render API request failed with status ${statusResponse.status}.`,
        { code: 'RENDER_API_ERROR', exitCode: EXIT_CODES.ERROR },
      );
    }
    const polled = parseDeployRecord(await readJson(statusResponse));
    if (!polled) {
      throw new DeploymentError('Render deploy status response was invalid.', {
        code: 'RENDER_API_ERROR',
        exitCode: EXIT_CODES.ERROR,
      });
    }
    current = polled;
  }

  const githubOutput = args['github-output'];
  if (typeof githubOutput === 'string' && githubOutput.length > 0) {
    const lines = [];
    if (activeDeploy) lines.push(`previous_deploy_id=${activeDeploy.id}`);
    lines.push(`deploy_id=${current.id}`);
    lines.push(`deploy_status=${current.status}`);
    appendFileSync(githubOutput, `${lines.join('\n')}\n`);
  }

  return EXIT_CODES.PASS;
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const secrets = [process.env[CREDENTIAL_ENV_NAMES.renderApiKey]];
  runRenderDeployCli(process.argv.slice(2))
    .then((exitCode) => process.exit(exitCode))
    .catch((error) => {
      process.exit(reportStructuredError(error, { secrets }));
    });
}
