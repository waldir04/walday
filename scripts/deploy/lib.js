/**
 * Dependency-free helpers shared by deployment CLIs.
 *
 * Keeps argument parsing, bounded HTTP requests, secret redaction, and
 * structured error reporting in one place so every deployment script behaves
 * consistently and never logs credential values.
 */

import { DEPLOY_TIMEOUTS, EXIT_CODES } from './constants.js';

/**
 * Parse `--flag value`, `--flag=value`, and boolean `--flag` CLI arguments.
 *
 * @param {string[]} argv Raw arguments (without `node` and script path).
 * @returns {Record<string, string | boolean>} Parsed argument map.
 */
export function parseCliArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const parsed = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (typeof token !== 'string' || !token.startsWith('--')) {
      throw new DeploymentError(`Unexpected argument: ${token}`, {
        code: 'INVALID_ARGUMENT',
      });
    }

    const body = token.slice(2);
    if (body.length === 0) {
      throw new DeploymentError('Empty argument name.', {
        code: 'INVALID_ARGUMENT',
      });
    }

    const equalsIndex = body.indexOf('=');
    if (equalsIndex >= 0) {
      parsed[body.slice(0, equalsIndex)] = body.slice(equalsIndex + 1);
      continue;
    }

    const next = argv[index + 1];
    if (typeof next === 'string' && !next.startsWith('--')) {
      parsed[body] = next;
      index += 1;
    } else {
      parsed[body] = true;
    }
  }

  return parsed;
}

/**
 * Return a required string CLI argument or throw a structured error.
 *
 * @param {Record<string, string | boolean>} args Parsed CLI arguments.
 * @param {string} name Argument name without leading dashes.
 * @returns {string} The argument value.
 */
export function requireCliArg(args, name) {
  const value = args[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new DeploymentError(`Missing required argument --${name}.`, {
      code: 'INVALID_ARGUMENT',
    });
  }
  return value;
}

/**
 * Fetch with a bounded timeout using native fetch and AbortController.
 *
 * @param {string} url Request URL.
 * @param {RequestInit} [init] Fetch options.
 * @param {{
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 * }} [options] Timeout and injectable fetch implementation.
 * @returns {Promise<Response>} Fetch response.
 */
export async function fetchWithTimeout(url, init = {}, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEPLOY_TIMEOUTS.httpMs;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new DeploymentError('Fetch implementation is unavailable.', {
      code: 'FETCH_UNAVAILABLE',
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (error) {
    const aborted = controller.signal.aborted;
    throw new DeploymentError(
      aborted
        ? `Request timed out after ${timeoutMs} ms.`
        : 'Request failed.',
      {
        code: aborted ? 'REQUEST_TIMEOUT' : 'REQUEST_FAILED',
        cause: error,
      },
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Redact secret values from strings, arrays, and objects.
 *
 * @param {unknown} value Value to sanitize.
 * @param {readonly unknown[]} secrets Secret values to mask.
 * @returns {unknown} A copy with secrets replaced by `[REDACTED]`.
 */
export function redactSecrets(value, secrets = []) {
  const list = secrets.filter(
    (secret) => typeof secret === 'string' && secret.length > 0,
  );
  if (list.length === 0) return value;

  /** @param {string} text */
  const redactString = (text) =>
    list.reduce(
      (accumulator, secret) => accumulator.split(secret).join('[REDACTED]'),
      text,
    );

  /** @param {unknown} current */
  const walk = (current) => {
    if (typeof current === 'string') return redactString(current);
    if (Array.isArray(current)) return current.map(walk);
    if (current && typeof current === 'object') {
      /** @type {Record<string, unknown>} */
      const result = {};
      for (const [key, entry] of Object.entries(current)) {
        result[key] = walk(entry);
      }
      return result;
    }
    return current;
  };

  return walk(value);
}

/** Structured deployment error with a stable code and exit code. */
export class DeploymentError extends Error {
  /**
   * @param {string} message Human-readable safe message.
   * @param {{ code?: string, exitCode?: number, cause?: unknown }} [options]
   */
  constructor(message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'DeploymentError';
    this.code = options.code ?? 'DEPLOYMENT_ERROR';
    this.exitCode = options.exitCode ?? EXIT_CODES.ERROR;
  }
}

/**
 * Convert any error into a redacted structured error record.
 *
 * @param {unknown} error Caught error.
 * @param {readonly unknown[]} [secrets] Secret values to redact.
 * @returns {{ code: string, message: string, exitCode: number }}
 */
export function formatStructuredError(error, secrets = []) {
  const code =
    error instanceof DeploymentError
      ? error.code
      : error && typeof error === 'object' && 'code' in error
        ? String(error.code)
        : 'DEPLOYMENT_ERROR';
  const exitCode =
    error instanceof DeploymentError ? error.exitCode : EXIT_CODES.ERROR;
  const rawMessage =
    error instanceof Error ? error.message : 'Unexpected deployment error.';
  const message = /** @type {string} */ (redactSecrets(rawMessage, secrets));
  return { code, message, exitCode };
}

/**
 * Print a structured, secret-safe error to a stream.
 *
 * @param {unknown} error Caught error.
 * @param {{ stream?: { write: (text: string) => void }, secrets?: readonly unknown[] }} [options]
 * @returns {number} Suggested process exit code.
 */
export function reportStructuredError(error, options = {}) {
  const stream = options.stream ?? process.stderr;
  const formatted = formatStructuredError(error, options.secrets ?? []);
  stream.write(`${JSON.stringify(formatted)}\n`);
  return formatted.exitCode;
}

/**
 * Return true when the value is a non-empty string.
 *
 * @param {unknown} value Candidate value.
 * @returns {value is string}
 */
export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Return missing variable names without exposing any values.
 *
 * @param {Record<string, string | undefined>} source Environment source.
 * @param {readonly string[]} names Required variable names.
 * @returns {string[]} Missing or empty variable names.
 */
export function findMissingEnv(source, names) {
  return names.filter((name) => !isNonEmptyString(source[name]));
}
