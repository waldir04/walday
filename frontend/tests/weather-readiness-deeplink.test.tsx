import { useEffect } from 'react'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers'
import { useWeatherReadiness } from '@/entities/weather'
import { PREFERENCES_STORAGE_KEY } from '@/shared/config/preferences'
import { TASKS_STORAGE_KEY } from '@/shared/config/tasks'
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
import { renderApp } from './helpers/renderApp'
import { makeEnvelope, makePreferences } from './helpers/preferencesFixtures'
import {
  makeEnvelope as makeTaskEnvelope,
  makeStoredTask,
} from './helpers/taskFixtures'
import { MADRID, NOW, makeSnapshot } from './helpers/weatherFixtures'

const COLD_START_COPY = [
  "Walday's weather service is starting up",
  "The weather service didn't finish starting. You can try again when you're ready.",
  "You're offline",
]

function deferred<T>() {
  let resolve: (_value: T) => void = () => undefined
  let reject: (_reason: unknown) => void = () => undefined
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function seedLocation() {
  localStorage.setItem(
    PREFERENCES_STORAGE_KEY,
    JSON.stringify(
      makeEnvelope(makePreferences({ weatherLocation: { ...MADRID } })),
    ),
  )
}

function seedLocalTask() {
  localStorage.setItem(
    TASKS_STORAGE_KEY,
    JSON.stringify(
      makeTaskEnvelope([
        makeStoredTask({
          id: 'local-deeplink-task',
          title: 'Local deep link task',
          createdAt: '2026-11-16T04:00:00.000Z',
        }),
      ]),
    ),
  )
}

describe('readiness disabled configuration and deep links (US8)', () => {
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

  it('disables readiness with zero probes when VITE_API_BASE_URL is absent', async () => {
    prepareReadinessTest(false)
    seedLocation()
    const fetchMock = mockFetch((url) => {
      throw new Error(`unexpected fetch ${url}`)
    })

    renderReadinessApp(['/'])
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      screen.getByText('Weather is unavailable right now.'),
    ).toBeInTheDocument()
    for (const copy of COLD_START_COPY) {
      expect(screen.queryByText(copy)).not.toBeInTheDocument()
    }
  })

  it('keeps existing Settings unavailable behavior with no probes when unconfigured', async () => {
    prepareReadinessTest(false)
    const fetchMock = mockFetch((url) => {
      throw new Error(`unexpected fetch ${url}`)
    })

    renderReadinessApp(['/settings'])
    await flushEffects()
    fireEvent.change(screen.getByLabelText('Search for a place'), {
      target: { value: 'Quito' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      screen.getByText(
        'Location search is unavailable right now. Other preferences remain available.',
      ),
    ).toBeInTheDocument()
    for (const copy of COLD_START_COPY) {
      expect(screen.queryByText(copy)).not.toBeInTheDocument()
    }
  })

  it('renders Home shell and local features immediately on a deep link with readiness scoped to the card', async () => {
    vi.useRealTimers()
    prepareReadinessTest()
    seedLocation()
    seedLocalTask()
    mockFetch((url, init) => {
      if (url.endsWith('/api/health')) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      }
      throw new Error(`unexpected URL ${url}`)
    })

    const view = renderApp(['/'])
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Today' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Local deep link task')).toBeInTheDocument()
    expect(screen.getAllByText('Loading weather').length).toBeGreaterThan(0)
    expect(
      screen.queryByText("Walday's weather service is starting up"),
    ).not.toBeInTheDocument()
    await act(async () => {
      view.unmount()
    })
  })

  it('starts zero probes on Home without a location and Settings before search', async () => {
    const fetchMock = mockFetch((url) => {
      throw new Error(`unexpected fetch ${url}`)
    })

    const home = renderReadinessApp(['/'])
    await flushEffects()
    expect(screen.getByText('Weather needs a location')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    home.unmount()

    const settings = renderReadinessApp(['/settings'])
    await flushEffects()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      screen.getByRole('heading', { name: 'Settings' }),
    ).toBeInTheDocument()
    settings.unmount()
  })

  it('abandons pending intents on unmount and ignores stale responses', async () => {
    seedLocation()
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

    const view = renderReadinessApp(['/'])
    await flushEffects()
    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS)
    expect(healthCalls).toBe(1)

    view.unmount()
    health.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(weatherCalls).toBe(0)
  })

  it('reports disabled mode and dispatches intents immediately when unconfigured', async () => {
    prepareReadinessTest(false)
    const fetchMock = mockFetch((url) => {
      throw new Error(`unexpected fetch ${url}`)
    })
    const ready = vi.fn()

    const { result } = renderHook(() => useWeatherReadiness())
    expect(result.current.status).toBe('disabled')
    result.current.retry()
    const abandon = result.current.registerIntent(
      {
        id: 'disabled-intent',
        kind: 'location-search',
        query: 'Quito',
        language: 'en',
        surface: 'settings',
      },
      ready,
    )
    expect(ready).toHaveBeenCalledTimes(1)
    abandon()
    result.current.abandonIntent('disabled-intent')

    function DisabledConsumer() {
      const readiness = useWeatherReadiness()
      useEffect(() => {
        const release = readiness.registerIntent(
          {
            id: 'provider-disabled-intent',
            kind: 'location-search',
            query: 'Quito',
            language: 'en',
            surface: 'settings',
          },
          ready,
        )
        readiness.abandonIntent('provider-disabled-intent')
        return release
      }, [readiness])
      return <span>{readiness.status}</span>
    }

    render(
      <AppProviders>
        <DisabledConsumer />
      </AppProviders>,
    )
    await flushEffects()
    expect(screen.getByText('disabled')).toBeInTheDocument()
    expect(ready).toHaveBeenCalledTimes(2)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('abandons a pending Settings search when the query changes', async () => {
    const health = deferred<Response>()
    let healthCalls = 0
    let locationCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return health.promise
      }
      if (url.includes('/api/weather/locations?')) {
        locationCalls += 1
        return jsonResponse({ results: [] })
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
    expect(healthCalls).toBe(1)

    fireEvent.change(screen.getByLabelText('Search for a place'), {
      target: { value: 'Bogota' },
    })
    health.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(locationCalls).toBe(0)
  })
})
