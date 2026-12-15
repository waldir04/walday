import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WEATHER_STORAGE_KEY } from '@/entities/weather'
import { PREFERENCES_STORAGE_KEY } from '@/shared/config/preferences'
import { WEATHER_READINESS_WAKE_DELAY_MS } from '@/shared/config/weatherReadiness'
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

const COLD_START_COPY = [
  "Walday's weather service is starting up",
  'This can take up to a minute after a period of inactivity. You can keep using the rest of Walday in the meantime.',
  "The weather service didn't finish starting. You can try again when you're ready.",
  "You're offline",
  "Weather data can't load without a connection. Reconnect, then try again. Your tasks and settings still work.",
]

function expectNoColdStartCopy(): void {
  for (const copy of COLD_START_COPY) {
    expect(screen.queryByText(copy)).not.toBeInTheDocument()
  }
}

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

describe('post-readiness weather authority (US6)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    prepareReadinessTest()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    applyLanguage('en')
  })

  it('keeps provider unavailable copy and gates retry without duplicates or cold-start copy', async () => {
    seedLocation()
    let healthCalls = 0
    const secondHealth = deferred<Response>()
    let weatherCalls = 0
    let weatherMode: 'fail' | 'success' = 'fail'
    const weatherResolvers: Array<(_value: Response) => void> = []
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return healthCalls === 1 ? healthyResponse() : secondHealth.promise
      }
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        if (weatherMode === 'fail') return jsonResponse({}, 503)
        const pending = deferred<Response>()
        weatherResolvers.push(pending.resolve)
        return pending.promise
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(
      screen.getByText('Weather is unavailable right now.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
    expectNoColdStartCopy()
    expect(weatherCalls).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await advanceFakeTimers(0)
    expect(healthCalls).toBe(2)
    expect(weatherCalls).toBe(1)
    expect(
      screen.getByText('Weather is unavailable right now.'),
    ).toBeInTheDocument()
    expectNoColdStartCopy()

    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS)
    expect(
      screen.getByText('Weather is unavailable right now.'),
    ).toBeInTheDocument()
    expectNoColdStartCopy()

    weatherMode = 'success'
    secondHealth.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(weatherCalls).toBe(2)
    weatherResolvers[0]?.(jsonResponse(makeSnapshot()))
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expectNoColdStartCopy()
  })

  it('keeps coverage-unavailable copy after readiness', async () => {
    seedLocation()
    mockFetch((url) => {
      if (url.endsWith('/api/health')) return healthyResponse()
      if (url.includes('/api/weather?')) {
        return jsonResponse(makeSnapshot({ current: null, hourly: [] }))
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(
      screen.getAllByText('This place has no weather data right now.').length,
    ).toBeGreaterThan(0)
    expectNoColdStartCopy()
  })

  it('preserves outdated last-known labels after a background provider failure', async () => {
    seedLocation()
    localStorage.setItem(
      WEATHER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        providerPlaceId: MADRID.providerPlaceId,
        localDate: '2026-11-16',
        fetchedAt: '2026-11-16T03:00:00.000Z',
        snapshot: makeSnapshot({
          retrievedAt: '2026-11-16T03:00:00.000Z',
          observedAt: '2026-11-16T03:00:00.000Z',
        }),
      }),
    )
    mockFetch((url) => {
      if (url.endsWith('/api/health')) return healthyResponse()
      if (url.includes('/api/weather?')) return jsonResponse({}, 500)
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(
      screen.getByText('Showing the last available weather'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Last known weather' }),
    ).toBeInTheDocument()
    expectNoColdStartCopy()
  })

  it.each([
    [
      'rate limited',
      () => jsonResponse({}, 429),
      'Too many searches. Wait a moment and try again.',
    ],
    [
      'unavailable',
      () => jsonResponse({}, 503),
      'Location search is unavailable right now. Other preferences remain available.',
    ],
  ])(
    'keeps existing Settings provider copy for %s and gates retry',
    async (_label, response, expectedCopy) => {
      let healthCalls = 0
      const secondHealth = deferred<Response>()
      let locationCalls = 0
      mockFetch((url) => {
        if (url.endsWith('/api/health')) {
          healthCalls += 1
          return healthCalls === 1 ? healthyResponse() : secondHealth.promise
        }
        if (url.includes('/api/weather/locations?')) {
          locationCalls += 1
          return response()
        }
        throw new Error(`unexpected URL ${url}`)
      })

      renderReadinessApp(['/settings'])
      await flushEffects()
      fireEvent.change(screen.getByLabelText('Search for a place'), {
        target: { value: 'Quito' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      await advanceFakeTimers(0)
      await advanceFakeTimers(0)
      await advanceFakeTimers(0)

      expect(screen.getByText(expectedCopy)).toBeInTheDocument()
      expectNoColdStartCopy()
      expect(locationCalls).toBe(1)

      const field = document.getElementById('weather-location') as HTMLElement
      fireEvent.click(
        within(field).getByRole('button', { name: 'Try search again' }),
      )
      await advanceFakeTimers(0)
      expect(healthCalls).toBe(2)
      expect(locationCalls).toBe(1)
      expectNoColdStartCopy()

      secondHealth.resolve(healthyResponse())
      await advanceFakeTimers(0)
      await advanceFakeTimers(0)
      await advanceFakeTimers(0)
      expect(locationCalls).toBe(2)
      expect(screen.getByText(expectedCopy)).toBeInTheDocument()
      expectNoColdStartCopy()
    },
  )

  it('keeps existing timeout copy for location search', async () => {
    mockFetch((url, init) => {
      if (url.endsWith('/api/health')) return healthyResponse()
      if (url.includes('/api/weather/locations?')) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/settings'])
    await flushEffects()
    fireEvent.change(screen.getByLabelText('Search for a place'), {
      target: { value: 'Quito' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    await advanceFakeTimers(5_000)
    await advanceFakeTimers(0)

    expect(
      screen.getByText('Location search took too long. Try again.'),
    ).toBeInTheDocument()
    expectNoColdStartCopy()
  })
})
