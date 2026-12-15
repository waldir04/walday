import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PREFERENCES_STORAGE_KEY } from '@/shared/config/preferences'
import { TASKS_STORAGE_KEY } from '@/shared/config/tasks'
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
import {
  makeEnvelope as makeTaskEnvelope,
  makeStoredTask,
} from './helpers/taskFixtures'
import { MADRID, NOW, makeSnapshot } from './helpers/weatherFixtures'

function deferred<T>() {
  let resolve: (_value: T) => void = () => undefined
  let reject: (_reason: unknown) => void = () => undefined
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function seedSavedLocation() {
  localStorage.setItem(
    PREFERENCES_STORAGE_KEY,
    JSON.stringify(
      makeEnvelope(
        makePreferences({
          weatherLocation: { ...MADRID },
        }),
      ),
    ),
  )
  localStorage.setItem(
    TASKS_STORAGE_KEY,
    JSON.stringify(
      makeTaskEnvelope([
        makeStoredTask({
          id: 'local-task',
          title: 'Local task remains usable',
          createdAt: '2026-11-16T04:00:00.000Z',
        }),
      ]),
    ),
  )
}

describe('Home readiness cold start (US1)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    prepareReadinessTest()
    seedSavedLocation()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    applyLanguage('en')
  })

  it('shows checking, delays waking, then loads weather once on ready without reload', async () => {
    const health = deferred<Response>()
    let weatherCalls = 0
    const fetchMock = mockFetch((url) => {
      if (url.endsWith('/api/health')) return health.promise
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()

    expect(screen.getAllByText('Loading weather').length).toBeGreaterThan(0)
    expect(
      screen.queryByText("Walday's weather service is starting up"),
    ).not.toBeInTheDocument()
    expect(weatherCalls).toBe(0)
    expect(screen.getByText('Local task remains usable')).toBeInTheDocument()
    const healthCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith('/api/health'),
    )
    expect(healthCalls).toHaveLength(1)

    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS - 1)
    expect(
      screen.queryByText("Walday's weather service is starting up"),
    ).not.toBeInTheDocument()
    expect(weatherCalls).toBe(0)

    await advanceFakeTimers(1)
    const card = screen
      .getByRole('heading', { name: 'Weather' })
      .closest('section')
    expect(card).not.toBeNull()
    expect(card).toHaveAttribute('aria-busy', 'true')
    expect(
      within(card as HTMLElement).getByText(
        "Walday's weather service is starting up",
      ),
    ).toBeInTheDocument()
    expect(
      within(card as HTMLElement).getByText(
        'This can take up to a minute after a period of inactivity. You can keep using the rest of Walday in the meantime.',
      ),
    ).toBeInTheDocument()
    expect(
      within(card as HTMLElement).getByTestId('weather-readiness-indicator'),
    ).toBeInTheDocument()
    expect(weatherCalls).toBe(0)

    health.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)

    expect(
      screen.queryByText("Walday's weather service is starting up"),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Current' })).toBeInTheDocument()
    expect(weatherCalls).toBe(1)
    expect(screen.getByText('Local task remains usable')).toBeInTheDocument()
    expect(
      fetchMock.mock.calls.every(([input]) =>
        String(input).startsWith('http://localhost:8787/'),
      ),
    ).toBe(true)
  })

  it('warm start skips waking entirely and requests weather once', async () => {
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) return healthyResponse()
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()
    await advanceFakeTimers(WEATHER_READINESS_WAKE_DELAY_MS + 100)

    expect(
      screen.queryByText("Walday's weather service is starting up"),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument()
    expect(weatherCalls).toBe(1)
  })

  it('never issues duplicate requests on concurrent ready dispatch', async () => {
    let weatherCalls = 0
    mockFetch((url) => {
      if (url.endsWith('/api/health')) return healthyResponse()
      if (url.includes('/api/weather?')) {
        weatherCalls += 1
        return jsonResponse(makeSnapshot())
      }
      throw new Error(`unexpected URL ${url}`)
    })

    renderReadinessApp(['/'])
    await flushEffects()
    await advanceFakeTimers(WEATHER_READINESS_TOTAL_BUDGET_MS)
    expect(weatherCalls).toBe(1)
  })
})
