import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const workflowPath = '.github/workflows/pr-source-branch.yml';
const workflow = readFileSync(resolve(root, workflowPath), 'utf8');

function extractRunScript(workflowText) {
  const lines = workflowText.split('\n');
  const runIndex = lines.findIndex((line) => /^\s+run:\s*\|\s*$/.test(line));
  assert.notEqual(runIndex, -1, 'Expected an inline run script');

  const runIndent = lines[runIndex].match(/^(\s*)/)[1].length;
  const scriptLines = [];
  for (let index = runIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '') {
      scriptLines.push('');
      continue;
    }
    const indent = line.match(/^(\s*)/)[1].length;
    if (indent <= runIndent) {
      break;
    }
    scriptLines.push(line.slice(runIndent + 2));
  }
  return scriptLines.join('\n');
}

const script = extractRunScript(workflow);

function runValidation(headRef, baseRef, extraEnv = {}) {
  const env = {
    ...process.env,
    HEAD_REF: headRef,
    BASE_REF: baseRef,
    ...extraEnv,
  };
  try {
    const stdout = execFileSync('bash', ['-c', script], {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: error.status ?? 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

test('main accepts only develop and the two exact Release Please head branches', () => {
  for (const head of [
    'develop',
    'release-please--branches--main--components--frontend',
    'release-please--branches--main--components--backend',
  ]) {
    const result = runValidation(head, 'main');
    assert.equal(result.status, 0, `${head} -> main should pass`);
    assert.doesNotMatch(result.stdout + result.stderr, /::error::/);
  }
});

test('main rejects disallowed head branches with an error naming source and target', () => {
  const invalidHeads = [
    'feature/012-task-reminders',
    '',
    'Develop',
    'develop ',
    ' develop',
    'release-please--branches--main--components--frontend-extra',
    'release-please--branches--main--components--frontend--x',
    'xrelease-please--branches--main--components--frontend',
    'release-please--branches--main--components--frontend/',
    'release-please--branches--main--components--Frontend',
    'fork/develop',
  ];

  for (const head of invalidHeads) {
    const result = runValidation(head, 'main');
    assert.notEqual(result.status, 0, `${JSON.stringify(head)} -> main should fail`);
    const output = result.stdout + result.stderr;
    assert.match(output, /::error::/);
    assert.ok(output.includes(`source '${head}'`), `error should name source ${head}`);
    assert.ok(output.includes("target 'main'"), 'error should name target main');
  }
});

test('develop passes any head with a notice that the restriction applies to main', () => {
  for (const head of [
    'feature/012-task-reminders',
    'Develop',
    'release-please--branches--main--components--frontend-extra',
    '',
  ]) {
    const result = runValidation(head, 'develop');
    assert.equal(result.status, 0);
    const output = result.stdout + result.stderr;
    assert.match(output, /::notice::/);
    assert.match(output, /\bmain\b/);
    assert.doesNotMatch(output, /::error::/);
  }
});

test('other and empty bases pass with an explicit notice mentioning main', () => {
  for (const base of ['release/x', 'some-other-base', '']) {
    const result = runValidation('feature/012-task-reminders', base);
    assert.equal(result.status, 0);
    const output = result.stdout + result.stderr;
    assert.match(output, /::notice::/);
    assert.match(output, /\bmain\b/);
    assert.doesNotMatch(output, /::error::/);
  }
});

test('untrusted branch values are literal data, escaped, and never executed or leaked', () => {
  const head = "feature/$(printf 123)-`printf 456`-$((1+1))-%done-ghp_TOKENLIKE";
  const expected =
    'feature/$(printf 123)-`printf 456`-$((1+1))-%25done-ghp_TOKENLIKE';
  const result = runValidation(head, 'main', {
    GITHUB_TOKEN: 'super-secret-token-value',
  });
  assert.notEqual(result.status, 0);
  const output = result.stdout + result.stderr;
  assert.ok(output.includes(`source '${expected}'`), 'branch value must be literal and escaped');
  assert.ok(!output.includes('super-secret-token-value'), 'output must not leak secrets');
  assert.doesNotMatch(output, /secrets\./);
});

test('CR and LF are escaped in workflow command output', () => {
  const head = 'feature/a\rb\nc%';
  const result = runValidation(head, 'main');
  assert.notEqual(result.status, 0);
  const output = result.stdout + result.stderr;
  assert.ok(output.includes("source 'feature/a%0Db%0Ac%25'"));
  assert.ok(!output.includes('\r'));
  assert.equal(output.split('\n').filter(Boolean).length, 1);
});

test('workflow has the required identity, trigger, permissions, and single read-only job', () => {
  const topLevel = workflow.split(/^jobs:\s*$/m)[0];
  assert.match(topLevel, /^name: Validate PR Source Branch$/m);
  assert.match(
    topLevel,
    /^on:\n  pull_request:\n    types: \[opened, reopened, edited, synchronize\]$/m,
  );
  assert.doesNotMatch(
    topLevel,
    /^\s*(push|release|workflow_dispatch|schedule|tags):/m,
    'only pull_request trigger is allowed',
  );
  assert.match(topLevel, /^permissions:\n  contents: read$/m);

  const jobsText = workflow.slice(workflow.search(/^jobs:\s*$/m));
  const jobKeys = [...jobsText.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map(
    (match) => match[1],
  );
  assert.deepEqual(jobKeys, ['validate-pr-source-branch']);
  assert.equal((workflow.match(/^\s*name: Validate PR Source Branch$/gm) || []).length, 2);
  assert.match(jobsText, /^    name: Validate PR Source Branch$/m);
  assert.match(jobsText, /^    runs-on: ubuntu-latest$/m);
});

test('workflow is read-only, checkout-free, network-free, and env-only', () => {
  assert.doesNotMatch(workflow, /\buses:/);
  assert.doesNotMatch(workflow, /actions\/checkout|setup-node|create-github-app-token/i);
  assert.doesNotMatch(
    workflow,
    /(contents|pull-requests|issues|id-token|packages|actions|checks|deployments):\s*write\b/,
  );
  assert.doesNotMatch(workflow, /secrets\.|GITHUB_TOKEN|APP_ID|APP_PRIVATE_KEY/i);
  assert.doesNotMatch(workflow, /\b(curl|wget|wrangler|npm|node)\b/);
  assert.doesNotMatch(workflow, /\bgh\s+pr\s+(merge|approve|edit|comment|label|close)\b/);

  assert.match(
    workflow,
    /^          HEAD_REF: \$\{\{ github\.head_ref \}\}$/m,
    'head_ref must be passed through env',
  );
  assert.match(
    workflow,
    /^          BASE_REF: \$\{\{ github\.base_ref \}\}$/m,
    'base_ref must be passed through env',
  );
  assert.doesNotMatch(script, /\$\{\{/);

  const jobsText = workflow.slice(workflow.search(/^jobs:\s*$/m));
  const stepMarkers = jobsText.match(/^\s+- name:/gm) || [];
  assert.equal(stepMarkers.length, 1, 'only one inline decision step is allowed');
});

test('workflow does not define existing or duplicate check names', () => {
  const jobsText = workflow.slice(workflow.search(/^jobs:\s*$/m));
  assert.doesNotMatch(jobsText, /Validate PR title|Release bootstrap check/);
  assert.doesNotMatch(jobsText, /^    name: build$/m);
  const names = workflow.match(/^\s*name:\s*(.+)$/gm) || [];
  const checkNames = names.map((line) => line.split(':').slice(1).join(':').trim());
  assert.equal(
    checkNames.filter((name) => name === 'Validate PR Source Branch').length,
    2,
    'workflow name and single job name only',
  );
});
