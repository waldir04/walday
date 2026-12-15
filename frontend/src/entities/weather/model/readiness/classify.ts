import { z } from 'zod'
import type { ReadinessOutcome } from './types'

export const healthyHealthBodySchema = z
  .object({ status: z.literal('ok') })
  .strict()

export interface HealthResponseObservation {
  status: number
  redirected: boolean
  body?: unknown
  bodyReadFailed?: boolean
}

export function classifyHealthResponse(
  observation: HealthResponseObservation,
): ReadinessOutcome {
  if (observation.redirected) return 'temporary'

  if (observation.status === 200) {
    if (observation.bodyReadFailed) return 'temporary'
    return healthyHealthBodySchema.safeParse(observation.body).success
      ? 'healthy'
      : 'temporary'
  }

  if (
    observation.status === 408 ||
    observation.status === 425 ||
    observation.status === 429
  ) {
    return 'temporary'
  }

  if (observation.status >= 400 && observation.status < 500) {
    return 'non-temporary'
  }

  // 5xx (including 502/503/504), redirects and other non-OK statuses are
  // not deterministic failures and remain within the bounded retry budget.
  return 'temporary'
}

export function classifyHealthFailure(): ReadinessOutcome {
  return 'temporary'
}
