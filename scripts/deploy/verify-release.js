/**
 * Fail-closed release verification.
 *
 * The pure core evaluates injected facts for offline tests. The thin CLI
 * collects Git and GitHub release facts read-only and never mutates tags,
 * releases, branches, or repository files.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  COMPONENTS,
  GITHUB_API_BASE_URL,
  GITHUB_API_VERSION,
  PACKAGE_PATHS,
} from './constants.js';
import {
  DeploymentError,
  fetchWithTimeout,
  parseCliArgs,
  reportStructuredError,
  redactSecrets,
} from './lib.js';
import { parseComponentTag } from '../release/tags.js';

export const FAILURE_CODES = {
  INVALID_EVENT: 'INVALID_EVENT',
  INVALID_COMPONENT: 'INVALID_COMPONENT',
  INVALID_REF: 'INVALID_REF',
  DISPATCH_INPUT_MISSING: 'DISPATCH_INPUT_MISSING',
  DISPATCH_COMPONENT_MISMATCH: 'DISPATCH_COMPONENT_MISMATCH',
  DISPATCH_TAG_MISMATCH: 'DISPATCH_TAG_MISMATCH',
  TAG_FORMAT_INVALID: 'TAG_FORMAT_INVALID',
  TAG_COMPONENT_MISMATCH: 'TAG_COMPONENT_MISMATCH',
  TAG_MISSING: 'TAG_MISSING',
  TAG_AMBIGUOUS: 'TAG_AMBIGUOUS',
  TAG_RESOLUTION_ERROR: 'TAG_RESOLUTION_ERROR',
  SHALLOW_REPOSITORY: 'SHALLOW_REPOSITORY',
  ORIGIN_MAIN_MISSING: 'ORIGIN_MAIN_MISSING',
  NOT_ANCESTOR_OF_MAIN: 'NOT_ANCESTOR_OF_MAIN',
  RELEASE_MISSING: 'RELEASE_MISSING',
  RELEASE_NOT_PUBLISHED: 'RELEASE_NOT_PUBLISHED',
  RELEASE_DRAFT: 'RELEASE_DRAFT',
  RELEASE_PRERELEASE: 'RELEASE_PRERELEASE',
  RELEASE_TAG_MISMATCH: 'RELEASE_TAG_MISMATCH',
  RELEASE_API_ERROR: 'RELEASE_API_ERROR',
  PACKAGE_VERSION_MISMATCH: 'PACKAGE_VERSION_MISMATCH',
  LOCKFILE_VERSION_MISMATCH: 'LOCKFILE_VERSION_MISMATCH',
  PACKAGE_READ_ERROR: 'PACKAGE_READ_ERROR',
  READ_ERROR: 'READ_ERROR',
};

/**
 * @typedef {{ code: string, message: string }} VerificationFailure
 */

/** @param {unknown} value @returns {value is string} */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** @param {unknown} value @returns {Record<string, unknown> | null} */
function asRecord(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return /** @type {Record<string, unknown>} */ (value);
  }
  return null;
}

/**
 * Verify all mandatory release rules against injected facts.
 *
 * @param {Record<string, unknown>} rawFacts
 * @returns {{
 *   valid: boolean,
 *   component: string | null,
 *   tag?: string,
 *   version?: string,
 *   commit?: string,
 *   failures: VerificationFailure[],
 * }}
 */
export function verifyRelease(rawFacts) {
  const facts = asRecord(rawFacts) ?? {};
  /** @type {VerificationFailure[]} */
  const failures = [];
  /** @type {Set<string>} */
  const seen = new Set();

  /**
   * @param {string} code
   * @param {string} message
   */
  const addFailure = (code, message) => {
    const key = `${code}:${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    failures.push({ code, message });
  };

  const event = facts.event;
  const tag = facts.tag;
  const parsedTag = typeof tag === 'string' ? parseComponentTag(tag) : null;
  const rawComponent = facts.component;
  const explicitComponentProvided =
    typeof rawComponent === 'string' && rawComponent.length > 0;
  const explicitComponent =
    explicitComponentProvided && COMPONENTS.includes(rawComponent)
      ? rawComponent
      : null;
  const dispatchRecord = asRecord(facts.dispatch);
  const dispatchComponent =
    dispatchRecord &&
    typeof dispatchRecord.component === 'string' &&
    COMPONENTS.includes(dispatchRecord.component)
      ? dispatchRecord.component
      : null;
  const declaredComponent = explicitComponentProvided
    ? explicitComponent
    : (dispatchComponent ?? parsedTag?.component ?? null);

  if (explicitComponentProvided && !explicitComponent) {
    addFailure(
      FAILURE_CODES.INVALID_COMPONENT,
      'Component must be frontend or backend.',
    );
  } else if (!declaredComponent) {
    addFailure(
      FAILURE_CODES.INVALID_COMPONENT,
      'Component must be frontend or backend.',
    );
  }

  if (event !== 'release' && event !== 'workflow_dispatch') {
    addFailure(
      FAILURE_CODES.INVALID_EVENT,
      'Event must be release or workflow_dispatch.',
    );
  }

  if (event === 'workflow_dispatch') {
    if (facts.ref !== 'refs/heads/main') {
      addFailure(
        FAILURE_CODES.INVALID_REF,
        'Manual dispatch must target refs/heads/main.',
      );
    }
  } else if (event === 'release') {
    if (!isNonEmptyString(facts.ref)) {
      addFailure(
        FAILURE_CODES.INVALID_REF,
        'Release event ref is missing.',
      );
    } else if (
      isNonEmptyString(tag) &&
      facts.ref !== `refs/tags/${tag}`
    ) {
      addFailure(
        FAILURE_CODES.INVALID_REF,
        'Release event ref must match the release tag.',
      );
    }
  }

  if (event === 'workflow_dispatch') {
    const dispatch = asRecord(facts.dispatch) ?? {};
    if (
      !isNonEmptyString(dispatch.component) ||
      !isNonEmptyString(dispatch.tag)
    ) {
      addFailure(
        FAILURE_CODES.DISPATCH_INPUT_MISSING,
        'Manual dispatch requires component and tag inputs.',
      );
    } else {
      if (
        declaredComponent &&
        dispatch.component !== declaredComponent
      ) {
        addFailure(
          FAILURE_CODES.DISPATCH_COMPONENT_MISMATCH,
          'Dispatch component does not match the requested component.',
        );
      }
      if (isNonEmptyString(tag) && dispatch.tag !== tag) {
        addFailure(
          FAILURE_CODES.DISPATCH_TAG_MISMATCH,
          'Dispatch tag does not match the verified tag.',
        );
      }
    }
  }

  if (!parsedTag) {
    addFailure(
      FAILURE_CODES.TAG_FORMAT_INVALID,
      'Tag must match <component>-vMAJOR.MINOR.PATCH with strict semver.',
    );
  } else {
    if (declaredComponent && parsedTag.component !== declaredComponent) {
      addFailure(
        FAILURE_CODES.TAG_COMPONENT_MISMATCH,
        'Tag component does not match the declared component.',
      );
    }
    if (
      event === 'workflow_dispatch' &&
      isNonEmptyString(asRecord(facts.dispatch)?.component) &&
      parsedTag.component !== asRecord(facts.dispatch)?.component
    ) {
      addFailure(
        FAILURE_CODES.DISPATCH_COMPONENT_MISMATCH,
        'Dispatch component does not match the tag prefix.',
      );
    }
  }

  const repository = asRecord(facts.repository) ?? {};
  if (repository.isShallow !== false) {
    addFailure(
      FAILURE_CODES.SHALLOW_REPOSITORY,
      'Repository checkout must not be shallow.',
    );
  }
  if (repository.originMainAvailable !== true) {
    addFailure(
      FAILURE_CODES.ORIGIN_MAIN_MISSING,
      'origin/main must be available in the checkout.',
    );
  }

  const resolution = asRecord(facts.tagResolution);
  if (!resolution) {
    addFailure(
      FAILURE_CODES.TAG_RESOLUTION_ERROR,
      'Tag resolution data is missing.',
    );
  } else if (
    resolution.exists === false ||
    resolution.matchCount === 0
  ) {
    addFailure(FAILURE_CODES.TAG_MISSING, 'Release tag does not exist.');
  } else if (
    resolution.exists !== true ||
    typeof resolution.matchCount !== 'number'
  ) {
    addFailure(
      FAILURE_CODES.TAG_RESOLUTION_ERROR,
      'Tag resolution data is incomplete.',
    );
  } else if (resolution.matchCount > 1) {
    addFailure(
      FAILURE_CODES.TAG_AMBIGUOUS,
      'Release tag resolves to multiple tag objects.',
    );
  } else if (resolution.matchCount < 1) {
    addFailure(FAILURE_CODES.TAG_MISSING, 'Release tag does not exist.');
  } else {
    if (
      resolution.refObjectType !== undefined &&
      resolution.refObjectType !== null &&
      resolution.refObjectType !== 'tag' &&
      resolution.refObjectType !== 'commit'
    ) {
      addFailure(
        FAILURE_CODES.TAG_RESOLUTION_ERROR,
        'Release tag has an unsupported object type.',
      );
    }
    if (
      typeof resolution.commitSha !== 'string' ||
      !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(resolution.commitSha)
    ) {
      addFailure(
        FAILURE_CODES.TAG_RESOLUTION_ERROR,
        'Release tag must resolve to one commit SHA.',
      );
    }
  }

  const ancestry = asRecord(facts.ancestry);
  if (!ancestry || ancestry.isAncestorOfMain !== true) {
    addFailure(
      FAILURE_CODES.NOT_ANCESTOR_OF_MAIN,
      'Tag commit must be equal to or an ancestor of origin/main.',
    );
  }

  const release = asRecord(facts.release);
  if (!release || release.exists === false) {
    addFailure(
      FAILURE_CODES.RELEASE_MISSING,
      'Published release for the tag was not found.',
    );
  } else {
    if (release.tag_name !== tag) {
      addFailure(
        FAILURE_CODES.RELEASE_TAG_MISMATCH,
        'Release tag_name does not match the verified tag.',
      );
    }
    if (release.draft !== false) {
      if (release.draft === true) {
        addFailure(
          FAILURE_CODES.RELEASE_DRAFT,
          'Release must not be a draft.',
        );
      } else {
        addFailure(
          FAILURE_CODES.RELEASE_NOT_PUBLISHED,
          'Release draft state is missing.',
        );
      }
    }
    if (release.prerelease !== false) {
      if (release.prerelease === true) {
        addFailure(
          FAILURE_CODES.RELEASE_PRERELEASE,
          'Release must not be a prerelease.',
        );
      } else {
        addFailure(
          FAILURE_CODES.RELEASE_NOT_PUBLISHED,
          'Release prerelease state is missing.',
        );
      }
    }
    if (release.published !== true) {
      addFailure(
        FAILURE_CODES.RELEASE_NOT_PUBLISHED,
        'Release must be published.',
      );
    }
  }

  const pkg = asRecord(facts.package);
  if (!pkg) {
    addFailure(
      FAILURE_CODES.PACKAGE_READ_ERROR,
      'Package metadata is missing or unreadable.',
    );
  } else if (parsedTag) {
    if (pkg.packageJsonVersion !== parsedTag.version) {
      addFailure(
        FAILURE_CODES.PACKAGE_VERSION_MISMATCH,
        'package.json version does not match the tag version.',
      );
    }
    if (pkg.packageLockVersion !== parsedTag.version) {
      addFailure(
        FAILURE_CODES.LOCKFILE_VERSION_MISMATCH,
        'package-lock.json version does not match the tag version.',
      );
    }
    if (
      pkg.packageLockRootVersion !== undefined &&
      pkg.packageLockRootVersion !== parsedTag.version
    ) {
      addFailure(
        FAILURE_CODES.LOCKFILE_VERSION_MISMATCH,
        'package-lock.json packages[""].version does not match the tag version.',
      );
    }
  }

  const readErrors = Array.isArray(facts.readErrors)
    ? facts.readErrors
    : [];
  for (const entry of readErrors) {
    if (typeof entry === 'string') {
      addFailure(FAILURE_CODES.READ_ERROR, entry);
      continue;
    }
    const record = asRecord(entry);
    if (record) {
      const code = isNonEmptyString(record.code)
        ? record.code
        : FAILURE_CODES.READ_ERROR;
      const message = isNonEmptyString(record.message)
        ? record.message
        : 'Deployment read failed.';
      addFailure(code, message);
    } else {
      addFailure(FAILURE_CODES.READ_ERROR, 'Deployment data was unreadable.');
    }
  }

  if (failures.length === 0 && parsedTag && declaredComponent) {
    const commit = /** @type {Record<string, unknown>} */ (
      facts.tagResolution
    ).commitSha;
    return {
      valid: true,
      component: parsedTag.component,
      tag: parsedTag.name,
      version: parsedTag.version,
      commit: /** @type {string} */ (commit),
      failures: [],
    };
  }

  return {
    valid: false,
    component: declaredComponent ?? parsedTag?.component ?? null,
    failures,
  };
}

/**
 * Run Git plumbing read-only.
 *
 * @param {string[]} args
 * @param {string} cwd
 * @returns {{ ok: boolean, stdout: string, stderr: string }}
 */
function runGit(args, cwd) {
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout, stderr: '' };
  } catch (error) {
    const stderr =
      error && typeof error === 'object' && 'stderr' in error
        ? String(error.stderr ?? '')
        : '';
    return { ok: false, stdout: '', stderr };
  }
}

/**
 * Collect read-only repository and GitHub release facts for the CLI.
 *
 * @param {{
 *   component: string,
 *   tag: string,
 *   event: string,
 *   cwd: string,
 *   env: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   apiBaseUrl?: string,
 * }} options
 */
export async function collectVerificationFacts(options) {
  const { component, tag, event, cwd, env } = options;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const apiBaseUrl =
    options.apiBaseUrl ??
    env.GITHUB_API_BASE_URL ??
    GITHUB_API_BASE_URL;

  /** @type {Array<{ code: string, message: string }>} */
  const readErrors = [];

  const shallowResult = runGit(
    ['rev-parse', '--is-shallow-repository'],
    cwd,
  );
  let isShallow = true;
  if (shallowResult.ok) {
    isShallow = shallowResult.stdout.trim() !== 'false';
  } else {
    readErrors.push({
      code: 'GIT_READ_ERROR',
      message: 'Unable to determine whether the repository is shallow.',
    });
  }

  const originMain = runGit(
    ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}'],
    cwd,
  );
  const originMainAvailable =
    originMain.ok && originMain.stdout.trim().length > 0;

  let tagResolution = {
    exists: false,
    matchCount: 0,
  };
  let commitSha;
  if (isNonEmptyString(tag)) {
    const refsResult = runGit(
      [
        'for-each-ref',
        '--format=%(refname)\t%(objecttype)',
        `refs/tags/${tag}`,
      ],
      cwd,
    );
    if (!refsResult.ok) {
      readErrors.push({
        code: FAILURE_CODES.TAG_RESOLUTION_ERROR,
        message: 'Unable to read repository tags.',
      });
    } else {
      const exact = refsResult.stdout
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => {
          const [refname, objectType] = line.split('\t');
          return { refname, objectType };
        })
        .filter((entry) => entry.refname === `refs/tags/${tag}`);
      if (exact.length === 0) {
        tagResolution = { exists: false, matchCount: 0 };
      } else if (exact.length > 1) {
        tagResolution = {
          exists: true,
          matchCount: exact.length,
          refObjectType: exact[0]?.objectType,
        };
      } else {
        const peeled = runGit(
          ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`],
          cwd,
        );
        if (!peeled.ok || peeled.stdout.trim().length === 0) {
          tagResolution = {
            exists: true,
            matchCount: 1,
            refObjectType: exact[0]?.objectType,
          };
          readErrors.push({
            code: FAILURE_CODES.TAG_RESOLUTION_ERROR,
            message: 'Unable to peel the release tag to a commit.',
          });
        } else {
          commitSha = peeled.stdout.trim();
          tagResolution = {
            exists: true,
            matchCount: 1,
            refObjectType: exact[0]?.objectType,
            commitSha,
          };
        }
      }
    }
  }

  let isAncestorOfMain = false;
  if (commitSha && originMainAvailable) {
    const ancestry = runGit(
      ['merge-base', '--is-ancestor', commitSha, 'refs/remotes/origin/main'],
      cwd,
    );
    if (ancestry.ok) {
      isAncestorOfMain = true;
    } else if (!ancestry.ok && ancestry.stderr.length === 0) {
      isAncestorOfMain = false;
    } else {
      isAncestorOfMain = false;
    }
  }

  /** @type {Record<string, unknown> | null} */
  let packageFacts = null;
  if (
    isNonEmptyString(component) &&
    COMPONENTS.includes(component) &&
    commitSha
  ) {
    const packagePath = `${PACKAGE_PATHS[/** @type {'frontend'|'backend'} */ (component)]}/package.json`;
    const lockPath = `${PACKAGE_PATHS[/** @type {'frontend'|'backend'} */ (component)]}/package-lock.json`;
    try {
      const packageJsonRaw = execFileSync(
        'git',
        ['show', `${commitSha}:${packagePath}`],
        {
          cwd,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      const lockRaw = execFileSync(
        'git',
        ['show', `${commitSha}:${lockPath}`],
        {
          cwd,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      const packageJson = JSON.parse(packageJsonRaw);
      const packageLock = JSON.parse(lockRaw);
      packageFacts = {
        packageJsonVersion:
          typeof packageJson?.version === 'string'
            ? packageJson.version
            : undefined,
        packageLockVersion:
          typeof packageLock?.version === 'string'
            ? packageLock.version
            : undefined,
        packageLockRootVersion:
          typeof packageLock?.packages?.['']?.version === 'string'
            ? packageLock.packages[''].version
            : undefined,
      };
    } catch {
      readErrors.push({
        code: FAILURE_CODES.PACKAGE_READ_ERROR,
        message: 'Unable to read package versions from the tag commit.',
      });
    }
  }

  const repositorySlug = env.GITHUB_REPOSITORY;
  const token = env.GITHUB_TOKEN;
  /** @type {Record<string, unknown> | null} */
  let release = null;
  if (!isNonEmptyString(repositorySlug) || !isNonEmptyString(token)) {
    readErrors.push({
      code: FAILURE_CODES.RELEASE_API_ERROR,
      message: 'GitHub repository slug or read token is unavailable.',
    });
  } else if (isNonEmptyString(tag)) {
    const releaseUrl = `${apiBaseUrl.replace(/\/+$/, '')}/repos/${repositorySlug}/releases/tags/${encodeURIComponent(tag)}`;
    try {
      const response = await fetchWithTimeout(
        releaseUrl,
        {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'X-GitHub-Api-Version': GITHUB_API_VERSION,
            'User-Agent': 'walday-deploy',
          },
        },
        {
          fetchImpl,
          timeoutMs: options.timeoutMs ?? 10_000,
        },
      );
      if (response.status === 404) {
        release = { exists: false };
      } else if (!response.ok) {
        readErrors.push({
          code: FAILURE_CODES.RELEASE_API_ERROR,
          message: `GitHub release API returned status ${response.status}.`,
        });
      } else {
        const body = await response.json();
        release = {
          exists: true,
          tag_name:
            typeof body?.tag_name === 'string' ? body.tag_name : undefined,
          draft: typeof body?.draft === 'boolean' ? body.draft : undefined,
          prerelease:
            typeof body?.prerelease === 'boolean'
              ? body.prerelease
              : undefined,
          published:
            body?.draft === false && body?.prerelease === false,
          target_commitish:
            typeof body?.target_commitish === 'string'
              ? body.target_commitish
              : undefined,
        };
      }
    } catch {
      readErrors.push({
        code: FAILURE_CODES.RELEASE_API_ERROR,
        message: 'GitHub release API request failed.',
      });
    }
  }

  return {
    event,
    component,
    tag,
    ref: '',
    dispatch: null,
    repository: { isShallow, originMainAvailable },
    tagResolution,
    ancestry: { isAncestorOfMain },
    release,
    package: packageFacts,
    readErrors,
  };
}

/**
 * Run the verification CLI. Exported for injectable tests.
 *
 * @param {string[]} argv
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   cwd?: string,
 *   fetchImpl?: typeof fetch,
 *   stdout?: { write: (text: string) => void },
 *   stderr?: { write: (text: string) => void },
 * }} [dependencies]
 * @returns {Promise<number>}
 */
export async function runVerifyReleaseCli(argv, dependencies = {}) {
  const args = parseCliArgs(argv);
  const env = dependencies.env ?? process.env;
  const cwd = dependencies.cwd ?? process.cwd();
  const stdout = dependencies.stdout ?? process.stdout;
  const stderr = dependencies.stderr ?? process.stderr;

  const component =
    typeof args.component === 'string' ? args.component : '';
  const tag = typeof args.tag === 'string' ? args.tag : '';
  const event = typeof args.event === 'string' ? args.event : '';
  const ref = typeof args.ref === 'string' ? args.ref : '';
  const dispatch =
    event === 'workflow_dispatch'
      ? {
          component:
            typeof args['dispatch-component'] === 'string'
              ? args['dispatch-component']
              : undefined,
          tag,
        }
      : null;

  const collected = await collectVerificationFacts({
    component,
    tag,
    event,
    cwd,
    env,
    fetchImpl: dependencies.fetchImpl,
  });

  const result = verifyRelease({
    ...collected,
    ref,
    dispatch,
  });

  if (result.valid) {
    const output = {
      valid: true,
      component: result.component,
      tag: result.tag,
      version: result.version,
      commit: result.commit,
      failures: [],
    };
    stdout.write(`${JSON.stringify(output)}\n`);
    const githubOutput = args['github-output'];
    if (typeof githubOutput === 'string' && githubOutput.length > 0) {
      appendFileSync(
        githubOutput,
        `commit=${String(result.commit)}\ntag=${String(result.tag)}\nversion=${String(result.version)}\n`,
      );
    }
    return 0;
  }

  const hasReadErrors =
    Array.isArray(collected.readErrors) && collected.readErrors.length > 0;
  for (const failure of result.failures) {
    stderr.write(`${failure.code}: ${failure.message}\n`);
  }
  return hasReadErrors ? 2 : 1;
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const secrets = [process.env.GITHUB_TOKEN];
  runVerifyReleaseCli(process.argv.slice(2))
    .then((exitCode) => process.exit(exitCode))
    .catch((error) => {
      const safe = redactSecrets(error, secrets);
      const wrapped =
        safe instanceof DeploymentError
          ? safe
          : new DeploymentError('Release verification failed to run.');
      process.exit(reportStructuredError(wrapped, { secrets }));
    });
}
