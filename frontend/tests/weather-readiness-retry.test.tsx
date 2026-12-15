import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PREFERENCES_STORAGE_KEY } from '@/shared/config/preferences'
import {
  WEATHER_READINESS_TOTAL_BUDGET_MS,
  WEATHER_READINESS_WAKE_DELAY_MS,
} from '@/shared/config/weatherReadiness'
import { applyLanguage } from '@/shared/i18n'
import {
  advanceFakeTimers,
  flushEffects,
  healthyResponse,
  jsonResponse,
  mockFetch,
  prepareReadinessTest,
  renderReadinessApp,
} from './helpers/readinessTestUtils'
import { makeEnvelope, makePreferences } from './helpers/preferencesFixtures'
import { MADRID, NOW, makeSnapshot } from './helpers/weatherFixtures'

const FAILURE_COPY =
  "The weather service didn't finish starting. You can try again when you're ready."

function deferred<T>() {
  let resolve: (_value: T) => void = () => undefined
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function seedLocation() {
  localStorage.setItem(
    PREFERENCES_STORAGE_KEY,
    JSON.stringify(
      makeEnvelope(makePreferences({ weatherLocation: { ...MADRID } })),
    ),
  )
}

describe('bounded failure and retry on Home (US2)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    prepareReadinessTest()
    seedLocation()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    applyLanguage('en')
  })

  it('shows exact failure copy only at deadline and retries into a fresh gated cycle', async () => {
    let healthMode: 'temporary' | 'healthy' = 'temporary'
    const retryHealth = deferred<Response>()
    let weatherCalls = 0
    let retryHealthRequested = false
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        if (healthMode === 'healthy') {
          if (!retryHealthRequested) {
            retryHealthRequested = true
            return retryHealth.promise
          }
          return healthyResponse()
        }
        return jsonResponse({}, 503)
      }
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()

    await advanceFakeTimers(WEATHER_READINESS_TOTAL_BUDGET_MS - 1)
    expect(screen.queryByText(FAILURE_COPY)).not.toBeInTheDocument()
    expect(weatherCalls).toBe(0)

    await advanceFakeTimers(1)
    expect(screen.getByText(FAILURE_COPY)).toBeInTheDocument()
    const retry = screen.getByRole('button', { name: 'Try again' })
    expect(retry).toBeEnabled()
    expect(weatherCalls).toBe(0)
    const card = screen
      .getByRole('heading', { name: 'Weather' })
      .closest('section')
    expect(card).not.toHaveAttribute('aria-busy')

    healthMode = 'healthy'
    fireEvent.click(retry)
    await advanceFakeTimers(0)

    expect(screen.queryByText(FAILURE_COPY)).not.toBeInTheDocument()
    expect(screen.getAllByText('Loading weather').length).toBeGreaterThan(0)

    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS - 1)
    expect(
      screen.queryByText("Walday's weather service is starting up"),
    ).not.toBeInTheDocument()
    await advanceFakeTimers(1)
    expect(
      screen.getByText("Walday's weather service is starting up"),
    ).toBeInTheDocument()
    expect(weatherCalls).toBe(0)

    retryHealth.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(weatherCalls).toBe(1)
  })

  it('coalesces repeated retry activations into one probe and one weather request', async () => {
    let healthCalls = 0
    let allowHealthy = false
    const pendingHealth = deferred<Response>()
    let weatherCalls = 0

    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return allowHealthy ? pendingHealth.promise : jsonResponse({}, 502)
      }
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()
    await advanceFakeTimers(WEATHER_READINESS_TOTAL_BUDGET_MS)
    expect(screen.getByText(FAILURE_COPY)).toBeInTheDocument()

    allowHealthy = true
    const callsBeforeRetry = healthCalls
    const retry = screen.getByRole('button', { name: 'Try again' })
    fireEvent.click(retry)
    fireEvent.click(retry)
    await advanceFakeTimers(0)

    expect(healthCalls).toBe(callsBeforeRetry + 1)
    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS)
    expect(
      screen.getByText("Walday's weather service is starting up"),
    ).toBeInTheDocument()

    pendingHealth.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(weatherCalls).toBe(1)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
  })
})
