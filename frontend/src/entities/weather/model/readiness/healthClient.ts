import { WEATHER_READINESS_PROBE_TIMEOUT_MS } from '@/shared/config/weatherReadiness'
import { classifyHealthFailure, classifyHealthResponse } from './classify'
import type { ReadinessOutcome } from './types'

export interface HealthProbeInput {
  timeoutMs?: number
}

export interface HealthProbeHandle {
  outcome: Promise<ReadinessOutcome>
  abort: () => void
}

export interface HealthClient {
  probe: (_input?: HealthProbeInput) => HealthProbeHandle
}

export interface HealthClientOptions {
  baseUrl?: string
  fetchImpl?: typeof fetch
}

function buildHealthUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/api/health`
}

export function createHealthClient(
  options: HealthClientOptions = {},
): HealthClient {
  const { baseUrl, fetchImpl = fetch } = options

  return {
    probe(input = {}) {
      const controller = new AbortController()
      const timeoutMs = Math.max(
        0,
        Math.min(
          input.timeoutMs ?? WEATHER_READINESS_PROBE_TIMEOUT_MS,
          WEATHER_READINESS_PROBE_TIMEOUT_MS,
        ),
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      if (timeoutMs > 0) {
        timer = setTimeout(() => controller.abort(), timeoutMs)
      }

      const outcome = (async (): Promise<ReadinessOutcome> => {
        if (!baseUrl) return classifyHealthFailure()

        try {
          const response = await fetchImpl(buildHealthUrl(baseUrl), {
            method: 'GET',
            headers: { Accept: 'application/json' },
            cache: 'no-store',
            signal: controller.signal,
          })

          if (response.status !== 200) {
            return classifyHealthResponse({
              status: response.status,
              redirected: response.redirected,
            })
          }

          let body: unknown
          let bodyReadFailed = false
          try {
            body = await response.json()
          } catch {
            bodyReadFailed = true
          }

          return classifyHealthResponse({
            status: response.status,
            redirected: response.redirected,
            body,
            bodyReadFailed,
          })
        } catch {
          return classifyHealthFailure()
        } finally {
          if (timer !== undefined) clearTimeout(timer)
        }
      })()

      return {
        outcome,
        abort: () => controller.abort(),
      }
    },
  }
}
