/// <reference types="vite/client" />
import { z } from 'zod'

export const envSchema = z.object({
  VITE_API_BASE_URL: z.url().optional(),
})

export const productionEnvSchema = z.object({
  VITE_API_BASE_URL: z.url().refine(
    (value) => {
      try {
        return new URL(value).protocol === 'https:'
      } catch {
        return false
      }
    },
    { message: 'VITE_API_BASE_URL must be an absolute HTTPS URL.' },
  ),
})

export type AppEnv = z.infer<typeof envSchema>

export class EnvValidationError extends Error {
  constructor() {
    super(
      'Invalid environment configuration. Check the documented VITE_* variables.',
    )
    this.name = 'EnvValidationError'
  }
}

export interface ParseEnvOptions {
  production?: boolean
}

let currentEnv: AppEnv | null = null

export function parseEnv(
  source: Record<string, unknown>,
  options: ParseEnvOptions = {},
): AppEnv {
  const schema = options.production ? productionEnvSchema : envSchema
  const result = schema.safeParse(source)
  if (!result.success) {
    throw new EnvValidationError()
  }
  return result.data
}

export function initEnv(
  source: Record<string, unknown> = import.meta.env,
  options: ParseEnvOptions = {},
): AppEnv {
  const production =
    options.production ??
    (typeof source.PROD === 'boolean' ? source.PROD : false)
  currentEnv = parseEnv(source, { production })
  return currentEnv
}

export function getEnv(): AppEnv {
  if (!currentEnv) {
    return initEnv()
  }
  return currentEnv
}

export function validateProductionBuildEnv(
  source: Record<string, unknown>,
): void {
  const result = productionEnvSchema.safeParse(source)
  if (!result.success) {
    throw new Error(
      'Invalid production build environment: VITE_API_BASE_URL must be a valid absolute HTTPS URL.',
    )
  }
}
