import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WEATHER_STORAGE_KEY } from '@/entities/weather'
import { PREFERENCES_STORAGE_KEY } from '@/shared/config/preferences'
import {
  WEATHER_READINESS_TOTAL_BUDGET_MS,
  WEATHER_READINESS_WAKE_DELAY_MS,
} from '@/shared/config/weatherReadiness'
import { applyLanguage } from '@/shared/i18n'
import {
  advanceFakeTimers,
  emitOffline,
  flushEffects,
  healthyResponse,
  jsonResponse,
  mockFetch,
  prepareReadinessTest,
  renderReadinessApp,
} from './helpers/readinessTestUtils'
import { makeEnvelope, makePreferences } from './helpers/preferencesFixtures'
import { MADRID, NOW, makeSnapshot } from './helpers/weatherFixtures'

const LOCAL_DATE = '2026-11-16'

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

function seedRawSnapshot(record: unknown): void {
  localStorage.setItem(WEATHER_STORAGE_KEY, JSON.stringify(record))
}

function usableRecord(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    providerPlaceId: MADRID.providerPlaceId,
    localDate: LOCAL_DATE,
    fetchedAt: NOW.toISOString(),
    snapshot: makeSnapshot(),
    ...overrides,
  }
}

describe('cached last-known weather during readiness (US4)', () => {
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

  it('keeps a usable cached snapshot visible through checking, waking, failed, and offline', async () => {
    seedRawSnapshot(usableRecord())
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) return jsonResponse({}, 503)
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(
      screen.getByText('Showing the last available weather'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
    await flushEffects()

    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS + 10)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(
      screen.queryByText("Walday's weather service is starting up"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText('Showing the last available weather'),
    ).toBeInTheDocument()

    await advanceFakeTimers(WEATHER_READINESS_TOTAL_BUDGET_MS)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(
      screen.queryByText(
        "The weather service didn't finish starting. You can try again when you're ready.",
      ),
    ).not.toBeInTheDocument()

    emitOffline()
    await advanceFakeTimers(0)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(screen.queryByText("You're offline")).not.toBeInTheDocument()
    expect(weatherCalls).toBe(0)
  })

  it('refreshes in the background after readiness and updates freshness labels', async () => {
    seedRawSnapshot(usableRecord())
    const weather = deferred<Response>()
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) return healthyResponse()
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return weather.promise
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    expect(
      screen.getByText('Showing the last available weather'),
    ).toBeInTheDocument()
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(weatherCalls).toBe(1)

    weather.resolve(
      jsonResponse(
        makeSnapshot({
          retrievedAt: NOW.toISOString(),
          current: {
            temperatureCelsius: 21,
            apparentTemperatureCelsius: 20,
            relativeHumidityPercent: 50,
            windSpeedKilometersPerHour: 5,
            precipitationMillimeters: 0,
            condition: 'clear',
          },
        }),
      ),
    )
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(
      screen.queryByText('Showing the last available weather'),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Current' })).toBeInTheDocument()
    expect(screen.getAllByText(/21\s?°C/).length).toBeGreaterThan(0)
  })

  it.each([
    ['other place', usableRecord({ providerPlaceId: '999999' })],
    ['previous local date', usableRecord({ localDate: '2026-11-15' })],
    [
      'older than 6h',
      usableRecord({
        fetchedAt: '2026-11-15T22:00:00.000Z',
        snapshot: makeSnapshot({
          retrievedAt: '2026-11-15T22:00:00.000Z',
          observedAt: '2026-11-15T22:00:00.000Z',
        }),
      }),
    ],
    [
      'empty snapshot',
      usableRecord({
        snapshot: makeSnapshot({ current: null, hourly: [] }),
      }),
    ],
    ['invalid schema', { version: 1, snapshot: { units: 'metric' } }],
  ])(
    'does not let an unusable snapshot (%s) bypass readiness',
    async (_label, record) => {
      seedRawSnapshot(record)
      const health = deferred<Response>()
      let healthCalls = 0
      let weatherCalls = 0
      mockFetch((url) => {
        if (url.endsWith('/api/health')) {
          healthCalls += 1
          return health.promise
        }
        if (url.includes('/api/weather?')) {
          weatherCalls += 1
          return jsonResponse(makeSnapshot())
        }
        throw new Error(`unexpected URL ${url}`)
      })

      renderReadinessApp(['/'])
      await flushEffects()
      expect(screen.getAllByText('Loading weather').length).toBeGreaterThan(0)
      expect(screen.queryByText('Madrid, Spain')).not.toBeInTheDocument()
      expect(healthCalls).toBe(1)
      expect(weatherCalls).toBe(0)

      health.resolve(healthyResponse())
      await advanceFakeTimers(0)
      await advanceFakeTimers(0)
      expect(weatherCalls).toBe(1)
      expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    },
  )

  it('treats a previous-day snapshot as unusable after local-date rollover', async () => {
    vi.setSystemTime(new Date('2026-11-16T23:58:00.000Z'))
    seedRawSnapshot(
      usableRecord({
        fetchedAt: '2026-11-16T23:58:00.000Z',
        snapshot: makeSnapshot({
          retrievedAt: '2026-11-16T23:58:00.000Z',
          observedAt: '2026-11-16T23:50:00.000Z',
        }),
      }),
    )
    const health = deferred<Response>()
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) return health.promise
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(
          makeSnapshot({
            retrievedAt: '2026-11-17T00:01:00.000Z',
            observedAt: '2026-11-17T00:00:00.000Z',
          }),
        )
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()

    vi.setSystemTime(new Date('2026-11-17T00:01:00.000Z'))
    fireEvent(document, new Event('visibilitychange'))
    await advanceFakeTimers(0)

    expect(screen.queryByText('Madrid, Spain')).not.toBeInTheDocument()
    expect(screen.getAllByText('Loading weather').length).toBeGreaterThan(0)
    expect(weatherCalls).toBe(0)

    health.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(weatherCalls).toBe(1)
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
  })
})
