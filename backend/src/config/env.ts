import { z } from 'zod'

const NODE_ENV_VALUES = ['development', 'test', 'production'] as const

const numberFromEnv = (fallback: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback)

const urlFromEnv = (fallback: string) => z.url().default(fallback)

const booleanFromEnv = (fallback: boolean) =>
  z
    .enum(['true', 'false'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true')

const commonFields = {
  PORT: numberFromEnv(8787, 1, 65_535),
  OPEN_METEO_FORECAST_BASE_URL: urlFromEnv(
    'https://api.open-meteo.com/v1/forecast',
  ),
  OPEN_METEO_GEOCODING_BASE_URL: urlFromEnv(
    'https://geocoding-api.open-meteo.com/v1/search',
  ),
  REQUEST_TIMEOUT_MS: numberFromEnv(4000, 100, 60_000),
  WEATHER_CACHE_TTL_MS: numberFromEnv(600_000, 1000, 86_400_000),
  LOCATION_CACHE_TTL_MS: numberFromEnv(600_000, 1000, 86_400_000),
  NEGATIVE_CACHE_TTL_MS: numberFromEnv(30_000, 100, 3_600_000),
  RATE_LIMIT_WINDOW_MS: numberFromEnv(60_000, 1000, 3_600_000),
  LOCATION_RATE_LIMIT: numberFromEnv(30, 1, 100_000),
  WEATHER_RATE_LIMIT: numberFromEnv(60, 1, 100_000),
}

const developmentCorsOrigins = z
  .string()
  .default('http://localhost:5173')
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  )
  .pipe(z.array(z.url()).min(1))

/**
 * Return a variable-safe problem description for a production CORS origin.
 *
 * Messages never include the submitted value so configuration failures cannot
 * echo sensitive or owner-managed values.
 */
function getProductionOriginProblem(value: string): string | null {
  if (value.trim().length === 0) {
    return 'must be set to one exact HTTPS origin in production.'
  }
  if (value !== value.trim()) {
    return 'must not contain surrounding whitespace in production.'
  }
  if (value.includes('*')) {
    return 'must not be a wildcard origin in production.'
  }
  if (value.includes(',')) {
    return 'must contain exactly one origin in production.'
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'must be a well-formed absolute HTTPS origin in production.'
  }

  if (url.protocol !== 'https:') {
    return 'must use HTTPS in production.'
  }
  if (url.username.length > 0 || url.password.length > 0) {
    return 'must not include userinfo in production.'
  }
  if (url.origin !== value) {
    return 'must be an exact origin without path, query, hash, or trailing slash in production.'
  }

  const hostname = url.hostname.toLowerCase()
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  ) {
    return 'must not allow localhost or loopback origins in production.'
  }

  const labels = hostname.split('.')
  const isPreviewLabel = labels.some(
    (label) =>
      label === 'preview' ||
      label.startsWith('preview-') ||
      label.endsWith('-preview'),
  )
  if (
    isPreviewLabel ||
    hostname === 'pages.dev' ||
    hostname.endsWith('.pages.dev') ||
    hostname === 'workers.dev' ||
    hostname.endsWith('.workers.dev')
  ) {
    return 'must not allow preview origins in production.'
  }

  return null
}

const productionCorsOrigins = z
  .string()
  .superRefine((value, ctx) => {
    const problem = getProductionOriginProblem(value)
    if (problem) {
      ctx.addIssue({ code: 'custom', message: problem })
    }
  })
  .transform((value) => [value])

const productionTrustProxy = z
  .string()
  .superRefine((value, ctx) => {
    if (value !== 'true') {
      ctx.addIssue({ code: 'custom', message: 'must be true in production.' })
    }
  })
  .transform(() => true)

export const envSchema = z.object({
  NODE_ENV: z.enum(NODE_ENV_VALUES).default('development'),
  ...commonFields,
  CORS_ALLOWED_ORIGINS: developmentCorsOrigins,
  TRUST_PROXY: booleanFromEnv(false),
})

const productionEnvSchema = z.object({
  NODE_ENV: z.literal('production'),
  ...commonFields,
  CORS_ALLOWED_ORIGINS: productionCorsOrigins,
  TRUST_PROXY: productionTrustProxy,
})

export type AppConfig = z.infer<typeof envSchema>

export const BODY_LIMIT_BYTES = 16 * 1024
export const CACHE_MAX_ENTRIES = 1000
export const RATE_LIMIT_MAX_KEYS = 10_000
export const FORECAST_DAYS = 2
export const CANONICAL_UNITS = 'metric' as const

export class ConfigValidationError extends Error {
  constructor(issues: string[]) {
    super(
      `Invalid environment configuration: ${issues.join('; ')}. Check the documented variables in backend/.env.example.`,
    )
    this.name = 'ConfigValidationError'
  }
}

export function parseConfig(source: Record<string, unknown>): AppConfig {
  const nodeEnv = z
    .enum(NODE_ENV_VALUES)
    .safeParse(source.NODE_ENV ?? 'development')
  if (!nodeEnv.success) {
    throw new ConfigValidationError([
      'NODE_ENV: must be development, test, or production',
    ])
  }

  const schema = nodeEnv.data === 'production' ? productionEnvSchema : envSchema
  const result = schema.safeParse(source)
  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'config'}: ${issue.message}`,
    )
    throw new ConfigValidationError(issues)
  }
  return result.data
}

export function loadConfig(
  source: Record<string, unknown> = process.env,
): AppConfig {
  return parseConfig(source)
}
