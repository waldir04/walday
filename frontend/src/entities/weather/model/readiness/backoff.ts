import {
  WEATHER_READINESS_BACKOFF_INITIAL_MS,
  WEATHER_READINESS_BACKOFF_JITTER_MAX_MS,
  WEATHER_READINESS_BACKOFF_JITTER_MIN_MS,
  WEATHER_READINESS_BACKOFF_MAX_MS,
} from '@/shared/config/weatherReadiness'

export function computeBackoffDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt))
  const maxBaseMs = Math.max(
    WEATHER_READINESS_BACKOFF_JITTER_MAX_MS,
    WEATHER_READINESS_BACKOFF_MAX_MS - WEATHER_READINESS_BACKOFF_JITTER_MAX_MS,
  )
  const exponentialBase = Math.min(
    maxBaseMs,
    WEATHER_READINESS_BACKOFF_INITIAL_MS * 2 ** safeAttempt,
  )
  const clampedRandom = Math.min(1, Math.max(0, random()))
  const jitter =
    WEATHER_READINESS_BACKOFF_JITTER_MIN_MS +
    Math.round(
      clampedRandom *
        (WEATHER_READINESS_BACKOFF_JITTER_MAX_MS -
          WEATHER_READINESS_BACKOFF_JITTER_MIN_MS),
    )
  return Math.min(WEATHER_READINESS_BACKOFF_MAX_MS, exponentialBase + jitter)
}
