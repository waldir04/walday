import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  buildDeployRequest,
  buildListDeploysRequest,
  buildRollbackRequest,
  evaluateDeployStatus,
  selectActiveDeploy,
} from '../render-deploy.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
/** @param {string} path */
function read(path) {
  return readFileSync(resolve(root, path), 'utf8');
}

/** @param {string} jsonc */
function stripJsonComments(jsonc) {
  return jsonc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\/.*$/gm, '');
}

/**
 * Extract one top-level job block from a workflow YAML text.
 *
 * @param {string} workflow
 * @param {string} jobName
 */
function jobBlock(workflow, jobName) {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line === `  ${jobName}:`);
  assert.notEqual(start, -1, `Missing job ${jobName}`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

test('frontend wrangler config publishes dist with SPA fallback and no secrets', () => {
  const wrangler = JSON.parse(stripJsonComments(read('frontend/wrangler.jsonc')));
  assert.equal(wrangler.name, 'walday');
  assert.equal(wrangler.main, './worker.js');
  assert.equal(wrangler.assets.directory, './dist');
  assert.equal(wrangler.assets.binding, 'ASSETS');
  assert.equal(wrangler.assets.not_found_handling, 'single-page-application');
  const raw = stripJsonComments(read('frontend/wrangler.jsonc'));
  assert.doesNotMatch(raw, /api[_-]?token|account[_-]?id\s*:\s*["'][0-9a-f]{16,}/i);
  assert.doesNotMatch(raw, /preview/i);
  const worker = read('frontend/worker.js');
  assert.match(worker, /env\.ASSETS\.fetch\(request\)/);
});

test('frontend headers apply immutable one-year caching to assets and no-cache to HTML', () => {
  const headers = read('frontend/public/_headers');
  const assetsIndex = headers.indexOf('/assets/*');
  const catchAllIndex = headers.search(/^\/\*$/m);
  assert.notEqual(assetsIndex, -1);
  assert.notEqual(catchAllIndex, -1);
  assert.ok(
    catchAllIndex < assetsIndex,
    '/* rule must precede the narrower /assets/* override',
  );
  assert.match(
    headers,
    /^\/\*$[\s\S]*?Cache-Control:\s*no-cache,\s*must-revalidate/m,
  );
  assert.match(
    headers,
    /\/assets\/\*[\s\S]*! Cache-Control[\s\S]*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/,
  );
});

test('frontend env example documents public production HTTPS contract', () => {
  const example = read('frontend/.env.example');
  assert.match(example, /VITE_API_BASE_URL/);
  assert.match(example, /HTTPS/i);
  assert.match(example, /production/i);
  assert.match(example, /Only public, non-sensitive values/i);
  assert.doesNotMatch(example, /CLOUDFLARE_API_TOKEN|RENDER_API_KEY/);
});

test('deploy workflow frontend jobs are frontend-only and never touch Render', () => {
  const workflow = read('.github/workflows/deploy.yml');
  assert.match(workflow, /^name: Deploy$/m);
  const frontend = jobBlock(workflow, 'deploy-frontend');
  assert.match(frontend, /environment:\s*\n\s*name: production-frontend/);
  assert.match(frontend, /npm ci --prefix frontend/);
  assert.match(frontend, /npm run build --prefix frontend/);
  assert.match(frontend, /node scripts\/deploy\/smoke-check\.js --component frontend/);
  assert.doesNotMatch(frontend, /RENDER_|render\.yaml|--prefix backend|--component backend/i);
  assert.doesNotMatch(read('.github/workflows/deploy.yml'), /pull_request:|schedule:|push:/);
});

test('render blueprint declares one non-secret backend web service with health gating', () => {
  const render = read('render.yaml');
  assert.match(render, /^services:\s*$/m);
  assert.match(render, /type:\s*web/);
  assert.match(render, /rootDir:\s*backend/);
  assert.match(render, /runtime:\s*node/);
  assert.match(
    render,
    /buildCommand:\s*npm ci --include=dev && npm run build && npm prune --omit=dev/,
  );
  assert.match(render, /startCommand:\s*npm start/);
  assert.match(render, /healthCheckPath:\s*\/api\/health/);
  assert.match(render, /autoDeploy:\s*false/);
  assert.match(render, /key:\s*NODE_VERSION[\s\S]*?value:\s*"?24"?/);
  assert.match(render, /key:\s*NODE_ENV[\s\S]*?value:\s*production/);
  assert.match(render, /key:\s*TRUST_PROXY[\s\S]*?value:\s*"?true"?/);
  assert.match(render, /key:\s*CORS_ALLOWED_ORIGINS[\s\S]*?sync:\s*false/);
  assert.equal((render.match(/type:\s*web/g) ?? []).length, 1);
  assert.doesNotMatch(
    render,
    /CLOUDFLARE|RENDER_API_KEY|sk_live|private[_-]?key|password\s*:/i,
  );
});

test('backend env example documents NODE_ENV and production rules for every variable', () => {
  const example = read('backend/.env.example');
  for (const name of [
    'NODE_ENV',
    'PORT',
    'CORS_ALLOWED_ORIGINS',
    'TRUST_PROXY',
    'OPEN_METEO_FORECAST_BASE_URL',
    'OPEN_METEO_GEOCODING_BASE_URL',
    'REQUEST_TIMEOUT_MS',
    'WEATHER_CACHE_TTL_MS',
    'LOCATION_CACHE_TTL_MS',
    'NEGATIVE_CACHE_TTL_MS',
    'RATE_LIMIT_WINDOW_MS',
    'LOCATION_RATE_LIMIT',
    'WEATHER_RATE_LIMIT',
  ]) {
    assert.match(example, new RegExp(`^${name}=`, 'm'), `missing ${name}`);
  }
  assert.match(example, /production/i);
  assert.match(example, /HTTPS/);
  assert.match(example, /localhost/);
  assert.match(example, /preview/i);
  assert.match(example, /wildcard/i);
  assert.doesNotMatch(example, /sk_live|RENDER_API_KEY|CLOUDFLARE_API_TOKEN/i);
});

test('render deploy builders target exact commit and rollback without deploy hooks', () => {
  const deploy = buildDeployRequest({
    serviceId: 'srv-123',
    commitId: 'abc123def456',
    apiBaseUrl: 'https://api.render.com/v1',
  });
  assert.equal(
    deploy.url,
    'https://api.render.com/v1/services/srv-123/deploys',
  );
  assert.equal(deploy.method, 'POST');
  assert.deepEqual(JSON.parse(deploy.body), { commitId: 'abc123def456' });
  assert.doesNotMatch(deploy.body, /branch|hook/i);

  const list = buildListDeploysRequest({
    serviceId: 'srv-123',
    apiBaseUrl: 'https://api.render.com/v1',
  });
  assert.equal(list.method, 'GET');
  assert.match(list.url, /\/services\/srv-123\/deploys\?limit=/);

  const rollback = buildRollbackRequest({
    serviceId: 'srv-123',
    deployId: 'dep-previous',
    apiBaseUrl: 'https://api.render.com/v1',
  });
  assert.equal(rollback.method, 'POST');
  assert.match(rollback.url, /\/services\/srv-123\/rollback$/);
  assert.deepEqual(JSON.parse(rollback.body), { deployId: 'dep-previous' });

  const source = read('scripts/deploy/render-deploy.js');
  assert.doesNotMatch(source, /deployHook|deploy_hook|deploy-hook|\/deploy_hooks/i);
  assert.match(source, /commitId/);
});

test('render deploy status and active deploy helpers select live and fail closed states', () => {
  assert.equal(evaluateDeployStatus('live'), 'live');
  assert.equal(evaluateDeployStatus('build_failed'), 'failed');
  assert.equal(evaluateDeployStatus('update_failed'), 'failed');
  assert.equal(evaluateDeployStatus('canceled'), 'failed');
  assert.equal(evaluateDeployStatus('build_in_progress'), 'pending');
  assert.deepEqual(
    selectActiveDeploy([
      { deploy: { id: 'dep-old', status: 'deactivated' } },
      { deploy: { id: 'dep-live', status: 'live' } },
    ]),
    { id: 'dep-live', status: 'live' },
  );
  assert.equal(selectActiveDeploy([{ status: 'build_failed' }]), null);
});

test('deploy workflow backend jobs are backend-only and never touch frontend/Cloudflare', () => {
  const workflow = read('.github/workflows/deploy.yml');
  const backend = jobBlock(workflow, 'deploy-backend');
  assert.match(backend, /environment:\s*\n\s*name: production-backend/);
  assert.match(backend, /npm ci --prefix backend/);
  assert.match(backend, /npm run build --prefix backend/);
  assert.match(backend, /node scripts\/deploy\/render-deploy\.js deploy --commit/);
  assert.match(backend, /node scripts\/deploy\/smoke-check\.js --component backend/);
  assert.doesNotMatch(
    backend,
    /CLOUDFLARE|wrangler|VITE_API_BASE_URL|--prefix frontend|--component frontend/i,
  );
});

test('deploy workflow triggers, permissions, routing, and concurrency obey the contract', () => {
  const workflow = read('.github/workflows/deploy.yml');
  const onBlock = workflow.slice(
    workflow.indexOf('on:'),
    workflow.indexOf('permissions:'),
  );
  assert.match(onBlock, /release:\s*\n\s*types:\s*\[published\]/);
  assert.match(onBlock, /workflow_dispatch:/);
  assert.match(onBlock, /type:\s*choice/);
  assert.match(onBlock, /-\s*frontend/);
  assert.match(onBlock, /-\s*backend/);
  assert.match(onBlock, /tag:/);
  assert.match(onBlock, /required:\s*true/);
  assert.doesNotMatch(onBlock, /^\s*(push|pull_request|schedule|tags):/m);
  assert.doesNotMatch(workflow, /github\.event_name == '(push|pull_request|schedule)'/);

  const topPermissions = workflow.slice(
    workflow.indexOf('permissions:'),
    workflow.indexOf('jobs:'),
  );
  assert.match(topPermissions, /contents:\s*read/);
  assert.doesNotMatch(topPermissions, /write/);
  assert.doesNotMatch(
    workflow,
    /contents:\s*write|pull-requests:\s*write|packages:\s*write|id-token:\s*write|issues:\s*write|releases:\s*write/i,
  );

  const verifyFrontend = jobBlock(workflow, 'verify-frontend');
  const verifyBackend = jobBlock(workflow, 'verify-backend');
  const deployFrontend = jobBlock(workflow, 'deploy-frontend');
  const deployBackend = jobBlock(workflow, 'deploy-backend');

  assert.match(
    verifyFrontend,
    /github\.event_name == 'release' && startsWith\(github\.event\.release\.tag_name, 'frontend-v'\)/,
  );
  assert.match(
    verifyFrontend,
    /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && inputs\.component == 'frontend'/,
  );
  assert.match(
    verifyBackend,
    /github\.event_name == 'release' && startsWith\(github\.event\.release\.tag_name, 'backend-v'\)/,
  );
  assert.match(
    verifyBackend,
    /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && inputs\.component == 'backend'/,
  );

  for (const verify of [verifyFrontend, verifyBackend]) {
    assert.match(verify, /permissions:\s*\n\s*contents:\s*read/);
    assert.match(verify, /ref:\s*main/);
    assert.match(verify, /fetch-depth:\s*0/);
    assert.match(verify, /fetch-tags:\s*true/);
    assert.match(verify, /--event release/);
    assert.match(verify, /--event workflow_dispatch/);
    assert.match(verify, /--ref "\$EVENT_REF"/);
    assert.match(verify, /--dispatch-component "\$DISPATCH_COMPONENT"/);
    assert.match(verify, /--github-output "\$GITHUB_OUTPUT"/);
    assert.match(verify, /commit:\s*\$\{\{\s*steps\.verify\.outputs\.commit\s*\}\}/);
    assert.match(verify, /tag:\s*\$\{\{\s*steps\.verify\.outputs\.tag\s*\}\}/);
    assert.match(verify, /version:\s*\$\{\{\s*steps\.verify\.outputs\.version\s*\}\}/);
  }

  assert.match(deployFrontend, /needs:\s*verify-frontend/);
  assert.match(deployBackend, /needs:\s*verify-backend/);
  assert.match(
    deployFrontend,
    /ref:\s*\$\{\{\s*needs\.verify-frontend\.outputs\.commit\s*\}\}/,
  );
  assert.match(
    deployBackend,
    /ref:\s*\$\{\{\s*needs\.verify-backend\.outputs\.commit\s*\}\}/,
  );
  assert.doesNotMatch(deployFrontend, /^\s*ref:\s*main$/m);
  assert.doesNotMatch(deployBackend, /^\s*ref:\s*main$/m);

  assert.match(
    deployFrontend,
    /concurrency:\s*\n\s*group:\s*deploy-frontend-production\s*\n\s*cancel-in-progress:\s*false/,
  );
  assert.match(
    deployBackend,
    /concurrency:\s*\n\s*group:\s*deploy-backend-production\s*\n\s*cancel-in-progress:\s*false/,
  );
  assert.doesNotMatch(workflow, /cancel-in-progress:\s*true/);

  assert.doesNotMatch(
    workflow,
    /git tag|git push|gh release|release-please|\bDELETE\s+\/|\bPATCH\s+\//i,
  );
});

test('deploy workflow isolates credentials, approvals, and secret-free build/smoke steps', () => {
  const workflow = read('.github/workflows/deploy.yml');
  const deployFrontend = jobBlock(workflow, 'deploy-frontend');
  const deployBackend = jobBlock(workflow, 'deploy-backend');

  assert.match(
    deployFrontend,
    /environment:\s*\n\s*name:\s*production-frontend/,
  );
  assert.match(
    deployBackend,
    /environment:\s*\n\s*name:\s*production-backend/,
  );

  assert.doesNotMatch(deployFrontend, /RENDER_|render-deploy|render\.yaml/i);
  assert.doesNotMatch(
    deployBackend,
    /CLOUDFLARE|wrangler|VITE_API_BASE_URL/i,
  );

  // No job-level env blocks: provider credentials stay step-scoped.
  assert.doesNotMatch(deployFrontend, /^    env:\s*$/m);
  assert.doesNotMatch(deployBackend, /^    env:\s*$/m);

  const frontendBuild = deployFrontend.slice(
    deployFrontend.indexOf('- name: Build frontend'),
    deployFrontend.indexOf('- name: Capture current Cloudflare deployment'),
  );
  assert.match(frontendBuild, /VITE_API_BASE_URL/);
  assert.doesNotMatch(frontendBuild, /CLOUDFLARE|RENDER_|secrets\./);

  const frontendSmoke = deployFrontend.slice(
    deployFrontend.indexOf('- name: Run frontend smoke checks'),
    deployFrontend.indexOf('- name: Restore previous Cloudflare version'),
  );
  assert.doesNotMatch(frontendSmoke, /CLOUDFLARE|RENDER_|secrets\./);

  const backendBuild = deployBackend.slice(
    deployBackend.indexOf('- name: Build backend'),
    deployBackend.indexOf('- name: Deploy verified commit to Render'),
  );
  assert.doesNotMatch(backendBuild, /CLOUDFLARE|RENDER_|secrets\./);

  const backendSmoke = deployBackend.slice(
    deployBackend.indexOf('- name: Run backend smoke checks'),
    deployBackend.indexOf('- name: Restore previous Render deployment'),
  );
  assert.doesNotMatch(backendSmoke, /RENDER_|CLOUDFLARE|secrets\./);

  assert.match(
    deployFrontend,
    /if \[ -z "\$CLOUDFLARE_API_TOKEN" \] \|\| \[ -z "\$CLOUDFLARE_ACCOUNT_ID" \]/,
  );
  assert.match(
    deployBackend,
    /if \[ -z "\$RENDER_API_KEY" \] \|\| \[ -z "\$RENDER_SERVICE_ID" \]/,
  );
  assert.equal((deployFrontend.match(/exit 1/g) ?? []).length >= 1, true);
  assert.equal((deployBackend.match(/exit 1/g) ?? []).length >= 1, true);

  assert.doesNotMatch(workflow, /set -x|echo "\$(CLOUDFLARE|RENDER)|continue-on-error:\s*true/i);
  assert.doesNotMatch(workflow, /auto[-_ ]?approve|bypass/i);
  assert.doesNotMatch(
    workflow,
    /outputs:[\s\S]{0,300}(CLOUDFLARE|RENDER_API_KEY)/,
  );
});

test('deploy workflow supports idempotent redeploy and provider restoration on smoke failure', () => {
  const workflow = read('.github/workflows/deploy.yml');
  const deployFrontend = jobBlock(workflow, 'deploy-frontend');
  const deployBackend = jobBlock(workflow, 'deploy-backend');
  const verifyRelease = read('scripts/deploy/verify-release.js');

  assert.match(verifyRelease, /github-output/);
  assert.doesNotMatch(verifyRelease, /git tag\s+-[dfm]|git push|gh release/);

  assert.match(
    deployFrontend,
    /Capture current Cloudflare deployment[\s\S]*previous_version/,
  );
  assert.match(deployFrontend, /versions[\s\S]*version_id/);
  assert.match(
    deployFrontend,
    /if:\s*failure\(\) && steps\.smoke\.outcome == 'failure' && steps\.capture\.outputs\.previous_version != ''/,
  );
  assert.match(deployFrontend, /wrangler@4\.42\.0 rollback/);
  assert.match(deployFrontend, /Report manual frontend rollback fallback/);

  assert.match(
    deployBackend,
    /render-deploy\.js deploy[\s\S]*previous_deploy_id/,
  );
  assert.match(
    deployBackend,
    /if:\s*failure\(\) && steps\.smoke\.outcome == 'failure' && steps\.render\.outputs\.previous_deploy_id != ''/,
  );
  assert.match(deployBackend, /render-deploy\.js rollback --deploy-id/);
  assert.match(deployBackend, /Report manual backend rollback fallback/);

  assert.match(deployFrontend, /environment:\s*\n\s*name:\s*production-frontend/);
  assert.match(deployBackend, /environment:\s*\n\s*name:\s*production-backend/);
});
