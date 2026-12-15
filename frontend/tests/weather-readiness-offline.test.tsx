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
  emitOffline,
  emitOnline,
  flushEffects,
  healthyResponse,
  jsonResponse,
  mockFetch,
  prepareReadinessTest,
  renderReadinessApp,
  setNavigatorOnline,
} from './helpers/readinessTestUtils'
import { makeEnvelope, makePreferences } from './helpers/preferencesFixtures'
import { MADRID, NOW, makeSnapshot } from './helpers/weatherFixtures'

const OFFLINE_TITLE = "You're offline"
const OFFLINE_BODY =
  "Weather data can't load without a connection. Reconnect, then try again. Your tasks and settings still work."
const WAKING_TITLE = "Walday's weather service is starting up"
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

describe('offline readiness on Home (US3)', () => {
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

  it('shows offline immediately at open with zero probes and loads after reconnect without reload', async () => {
    setNavigatorOnline(false)
    let healthCalls = 0
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return healthyResponse()
      }
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()

    expect(screen.getByText(OFFLINE_TITLE)).toBeInTheDocument()
    expect(screen.getByText(OFFLINE_BODY)).toBeInTheDocument()
    expect(screen.queryByText(WAKING_TITLE)).not.toBeInTheDocument()
    expect(healthCalls).toBe(0)
    expect(weatherCalls).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flushEffects()
    expect(healthCalls).toBe(0)
    expect(weatherCalls).toBe(0)
    expect(screen.getByText(OFFLINE_TITLE)).toBeInTheDocument()

    emitOnline()
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(screen.queryByText(OFFLINE_TITLE)).not.toBeInTheDocument()
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(healthCalls).toBe(1)
    expect(weatherCalls).toBe(1)
  })

  it('aborts waking on connectivity loss and ignores stale results after reconnect', async () => {
    const firstHealth = deferred<Response>()
    let healthCalls = 0
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return healthCalls === 1 ? firstHealth.promise : healthyResponse()
      }
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()
    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS)
    expect(screen.getByText(WAKING_TITLE)).toBeInTheDocument()
    expect(weatherCalls).toBe(0)

    emitOffline()
    await advanceFakeTimers(0)
    expect(screen.getByText(OFFLINE_TITLE)).toBeInTheDocument()
    expect(screen.queryByText(WAKING_TITLE)).not.toBeInTheDocument()

    firstHealth.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(screen.getByText(OFFLINE_TITLE)).toBeInTheDocument()
    expect(weatherCalls).toBe(0)

    emitOnline()
    emitOnline()
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(healthCalls).toBe(2)
    expect(weatherCalls).toBe(1)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
  })

  it('replaces failure with offline immediately and starts one fresh cycle when online', async () => {
    let healthHealthy = false
    let healthCalls = 0
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return healthHealthy ? healthyResponse() : jsonResponse({}, 400)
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

    emitOffline()
    await advanceFakeTimers(0)
    expect(screen.getByText(OFFLINE_TITLE)).toBeInTheDocument()
    expect(screen.queryByText(FAILURE_COPY)).not.toBeInTheDocument()

    healthHealthy = true
    emitOnline()
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(weatherCalls).toBe(1)
    expect(healthCalls).toBe(2)
  })
})
