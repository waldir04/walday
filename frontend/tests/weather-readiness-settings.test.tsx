import { useEffect } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers'
import { useWeatherReadiness } from '@/entities/weather'
import {
  emitOnline,
  advanceFakeTimers,
  flushEffects,
  healthyResponse,
  jsonResponse,
  mockFetch,
  prepareReadinessTest,
  renderReadinessApp,
  setNavigatorOnline,
} from './helpers/readinessTestUtils'
import { WEATHER_READINESS_WAKE_DELAY_MS } from '@/shared/config/weatherReadiness'
import { applyLanguage } from '@/shared/i18n'

const WAKING_TITLE = "Walday's weather service is starting up"
const WAKING_BODY =
  'This can take up to a minute after a period of inactivity. You can keep using the rest of Walday in the meantime.'
const FAILURE_COPY =
  "The weather service didn't finish starting. You can try again when you're ready."
const OFFLINE_TITLE = "You're offline"
const OFFLINE_BODY =
  "Weather data can't load without a connection. Reconnect, then try again. Your tasks and settings still work."

const QUITO = {
  providerPlaceId: '3652462',
  name: 'Quito',
  region: 'Pichincha',
  countryCode: 'EC',
  latitude: -0.1807,
  longitude: -78.4678,
}

function deferred<T>() {
  let resolve: (_value: T) => void = () => undefined
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function locationField(): HTMLElement {
  const field = document.getElementById('weather-location')
  if (!field) throw new Error('weather location field not found')
  return field
}

function submitSearch(query = '  Quito  '): void {
  fireEvent.change(screen.getByLabelText('Search for a place'), {
    target: { value: query },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

describe('Settings location search readiness gate (US5)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-16T05:18:00.000Z'))
    prepareReadinessTest()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    applyLanguage('en')
  })

  it('starts zero probes on open/typing, gates explicit submit, and runs one search on ready', async () => {
    const health = deferred<Response>()
    let healthCalls = 0
    const locationUrls: string[] = []
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return health.promise
      }
      if (url.includes('/api/weather/locations?')) {
        locationUrls.push(url)
        return jsonResponse({ results: [QUITO] })
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/settings'])
    await flushEffects()
    expect(healthCalls).toBe(0)
    expect(locationUrls).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('Search for a place'), {
      target: { value: '  Quito  ' },
    })
    await flushEffects()
    expect(healthCalls).toBe(0)
    expect(locationUrls).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await advanceFakeTimers(0)
    expect(healthCalls).toBe(1)
    expect(locationUrls).toHaveLength(0)

    const searching = screen.getByRole('button', { name: 'Searching' })
    expect(searching).toBeDisabled()
    expect(searching).toHaveAttribute('aria-busy', 'true')

    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS - 1)
    expect(
      within(locationField()).queryByText(WAKING_TITLE),
    ).not.toBeInTheDocument()
    await advanceFakeTimers(1)
    const field = locationField()
    expect(within(field).getByText(WAKING_TITLE)).toBeInTheDocument()
    expect(within(field).getByText(WAKING_BODY)).toBeInTheDocument()
    expect(
      within(field).getByTestId('weather-readiness-indicator'),
    ).toBeInTheDocument()
    expect(
      within(field).getByRole('button', { name: 'Searching' }),
    ).toBeDisabled()

    const imperial = screen.getByLabelText(/Imperial/)
    fireEvent.click(imperial)
    expect(imperial).toBeChecked()
    expect(healthCalls).toBe(1)
    expect(locationUrls).toHaveLength(0)

    health.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(locationUrls).toHaveLength(1)
    const parsed = new URL(locationUrls[0] ?? '')
    expect(parsed.searchParams.get('query')).toBe('Quito')
    expect(parsed.searchParams.get('language')).toBe('en')
    expect(screen.queryByText(WAKING_TITLE)).not.toBeInTheDocument()

    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(
      screen.getByLabelText(/Quito.*Pichincha.*Ecuador/),
    ).toBeInTheDocument()
  })

  it('shows scoped failure copy and retries into a fresh gated search', async () => {
    let healthMode: 'fail' | 'healthy' = 'fail'
    let healthCalls = 0
    let locationCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return healthMode === 'fail' ? jsonResponse({}, 400) : healthyResponse()
      }
      if (url.includes('/api/weather/locations?')) {
        locationCalls += 1
        return jsonResponse({ results: [QUITO] })
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/settings'])
    await flushEffects()
    submitSearch()
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    const field = locationField()
    expect(within(field).getByText(FAILURE_COPY)).toBeInTheDocument()
    expect(
      within(field).getByRole('button', { name: 'Try again' }),
    ).toBeEnabled()
    expect(
      within(field).getByRole('button', { name: 'Searching' }),
    ).toBeDisabled()
    expect(locationCalls).toBe(0)
    expect(healthCalls).toBe(1)

    healthMode = 'healthy'
    fireEvent.click(within(field).getByRole('button', { name: 'Try again' }))
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(healthCalls).toBe(2)
    expect(locationCalls).toBe(1)
    expect(screen.queryByText(FAILURE_COPY)).not.toBeInTheDocument()
    expect(
      screen.getByLabelText(/Quito.*Pichincha.*Ecuador/),
    ).toBeInTheDocument()
  })

  it('shows scoped offline copy with zero probes and resumes the pending search on reconnect', async () => {
    setNavigatorOnline(false)
    let healthCalls = 0
    let locationCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return healthyResponse()
      }
      if (url.includes('/api/weather/locations?')) {
        locationCalls += 1
        return jsonResponse({ results: [QUITO] })
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/settings'])
    await flushEffects()
    submitSearch()
    await advanceFakeTimers(0)

    const field = locationField()
    expect(within(field).getByText(OFFLINE_TITLE)).toBeInTheDocument()
    expect(within(field).getByText(OFFLINE_BODY)).toBeInTheDocument()
    expect(healthCalls).toBe(0)
    expect(locationCalls).toBe(0)

    emitOnline()
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(healthCalls).toBe(1)
    expect(locationCalls).toBe(1)
    expect(
      screen.getByLabelText(/Quito.*Pichincha.*Ecuador/),
    ).toBeInTheDocument()
  })

  it('shares one health probe across concurrent Home and Settings intents', async () => {
    const health = deferred<Response>()
    let healthCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) {
        healthCalls += 1
        return health.promise
      }
      throw new Error(`unexpected URL ${url}`)
    })
    const weatherReady = vi.fn()
    const searchReady = vi.fn()

    function ConcurrentIntents() {
      const readiness = useWeatherReadiness()
      const { registerIntent } = readiness
      useEffect(() => {
        const abandonWeather = registerIntent(
          {
            id: 'weather-shared',
            kind: 'weather-snapshot',
            providerPlaceId: '3117735',
            latitude: 40.4165,
            longitude: -3.7026,
            localDate: '2026-11-16',
            trigger: 'initial',
          },
          weatherReady,
        )
        const abandonSearch = registerIntent(
          {
            id: 'search-shared',
            kind: 'location-search',
            query: 'Quito',
            language: 'en',
            surface: 'settings',
          },
          searchReady,
        )
        return () => {
          abandonWeather()
          abandonSearch()
        }
      }, [registerIntent])
      return <p data-testid="readiness-status">{readiness.status}</p>
    }

    render(
      <AppProviders>
        <ConcurrentIntents />
      </AppProviders>,
    )
    await flushEffects()
    expect(healthCalls).toBe(1)
    expect(screen.getByTestId('readiness-status')).toHaveTextContent('checking')

    health.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(healthCalls).toBe(1)
    expect(weatherReady).toHaveBeenCalledTimes(1)
    expect(searchReady).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('readiness-status')).toHaveTextContent('ready')
  })
})
