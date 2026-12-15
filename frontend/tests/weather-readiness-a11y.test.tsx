import { MemoryRouter } from 'react-router-dom'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  useWeatherAnnouncements,
  type WeatherCardState,
} from '@/features/weather'
import { WeatherReadinessNotice } from '@/shared/ui/WeatherReadinessNotice'
import { WeatherCard } from '@/widgets/WeatherCard'
import { resources, applyLanguage } from '@/shared/i18n'
import { WEATHER_READINESS_WAKE_DELAY_MS } from '@/shared/config/weatherReadiness'
import { checkA11y, seriousViolations } from '@/test/axe'
import {
  advanceFakeTimers,
  flushEffects,
  healthyResponse,
  jsonResponse,
  mockFetch,
  prepareReadinessTest,
  renderReadinessApp,
} from './helpers/readinessTestUtils'
import { PREFERENCES_STORAGE_KEY } from '@/shared/config/preferences'
import { makeEnvelope, makePreferences } from './helpers/preferencesFixtures'
import { MADRID, NOW, makeSnapshot } from './helpers/weatherFixtures'
import { makeReadyState } from './helpers/weatherFixtures'

const EN = {
  wakingTitle: "Walday's weather service is starting up",
  wakingBody:
    'This can take up to a minute after a period of inactivity. You can keep using the rest of Walday in the meantime.',
  failure:
    "The weather service didn't finish starting. You can try again when you're ready.",
  offlineTitle: "You're offline",
  offlineBody:
    "Weather data can't load without a connection. Reconnect, then try again. Your tasks and settings still work.",
  retry: 'Try again',
}

const ES = {
  wakingTitle: 'El servicio del clima de Walday se está iniciando',
  wakingBody:
    'Puede tardar hasta un minuto tras un periodo de inactividad. Puedes seguir usando el resto de Walday mientras tanto.',
  failure:
    'El servicio del clima no terminó de iniciarse. Puedes intentar de nuevo cuando quieras.',
  offlineTitle: 'Estás sin conexión',
  offlineBody:
    'Los datos del clima no se pueden cargar sin conexión. Reconéctate y vuelve a intentarlo. Tus tareas y tu configuración siguen funcionando.',
  retry: 'Intentar de nuevo',
}

function setReducedMotion(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string): MediaQueryList => ({
      matches: matches && query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

function deferred<T>() {
  let resolve: (_value: T) => void = () => undefined
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function setViewport(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

describe('readiness accessibility, localization, and motion (US7)', () => {
  beforeEach(() => {
    prepareReadinessTest()
    setReducedMotion(false)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    applyLanguage('en')
    setReducedMotion(false)
  })

  it('renders exact English and Spanish copy without forbidden claims', () => {
    expect(resources.en.common.weatherReadiness).toEqual(EN)
    expect(resources.es.common.weatherReadiness).toEqual(ES)
    const all = [EN, ES].flatMap((copy) => Object.values(copy)).join(' ')
    expect(all).not.toMatch(/Walplay/i)
    expect(all).not.toMatch(/could not start/i)
    expect(all).not.toMatch(/no pudo iniciarse/i)
  })

  it('exposes visible text, one polite status region, and no duplicate live region', () => {
    for (const state of ['waking', 'failed', 'offline'] as const) {
      const { container, unmount } = render(
        <WeatherReadinessNotice state={state} />,
      )
      const statuses = screen.getAllByRole('status')
      expect(statuses).toHaveLength(1)
      expect(statuses[0]).toHaveAttribute('aria-live', 'polite')
      expect(container.querySelectorAll('[aria-live="polite"]')).toHaveLength(1)
      expect(container.querySelectorAll('.sr-only')).toHaveLength(0)
      const copy =
        state === 'waking'
          ? [EN.wakingTitle, EN.wakingBody]
          : state === 'failed'
            ? [EN.failure]
            : [EN.offlineTitle, EN.offlineBody]
      for (const text of copy) {
        const element = screen.getByText(text)
        expect(element).toBeInTheDocument()
        expect(element.className).not.toContain('sr-only')
      }
      unmount()
    }
  })

  it('supports keyboard operable retry with visible focus and no focus trap', () => {
    const onRetry = vi.fn()
    const { unmount } = render(
      <div>
        <WeatherReadinessNotice state="failed" onRetry={onRetry} />
        <button type="button">Outside focusable</button>
      </div>,
    )
    const retry = screen.getByRole('button', { name: 'Try again' })
    expect(retry.tagName).toBe('BUTTON')
    expect(retry).toBeEnabled()
    expect(retry.className).toContain('focus-visible')
    expect(retry.className).toContain('min-h-11')
    retry.focus()
    expect(retry).toHaveFocus()
    fireEvent.keyDown(retry, { key: 'Enter' })
    fireEvent.keyUp(retry, { key: 'Enter' })
    fireEvent.click(retry)
    expect(onRetry).toHaveBeenCalledTimes(1)
    const outside = screen.getByRole('button', { name: 'Outside focusable' })
    outside.focus()
    expect(outside).toHaveFocus()
    unmount()
  })

  it('shows a static waking indicator under prefers-reduced-motion and keeps text', () => {
    const { rerender, container } = render(
      <WeatherReadinessNotice state="waking" />,
    )
    const moving = screen.getByTestId('weather-readiness-indicator')
    expect(moving.className).toContain('animate-spin')
    expect(screen.getByText(EN.wakingTitle)).toBeInTheDocument()

    setReducedMotion(true)
    rerender(<WeatherReadinessNotice state="waking" />)
    const still = screen.getByTestId('weather-readiness-indicator')
    expect(still.className).not.toContain('animate-spin')
    expect(screen.getByText(EN.wakingTitle)).toBeInTheDocument()
    expect(screen.getByText(EN.wakingBody)).toBeInTheDocument()
    expect(container.querySelectorAll('[aria-live="polite"]')).toHaveLength(1)
  })

  it('announces waking title and body once but skips waking on warm start', () => {
    const { result, rerender } = renderHook(
      (props: { state: WeatherCardState }) =>
        useWeatherAnnouncements({
          state: props.state,
          isManualRefreshing: false,
          manualRefreshOutcome: null,
          locale: 'en-US',
        }),
      { initialProps: { state: { status: 'waking' } as WeatherCardState } },
    )
    expect(result.current).toBe(`${EN.wakingTitle} ${EN.wakingBody}`)

    rerender({ state: { status: 'loading' } })
    expect(result.current).toBe('Loading weather')
    rerender({ state: makeReadyState() })
    expect(result.current).toBe('Weather updated.')
    expect(result.current).not.toContain(EN.wakingTitle)
  })

  it('updates readiness copy and document language without reload or duplicate probes', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify(
        makeEnvelope(makePreferences({ weatherLocation: { ...MADRID } })),
      ),
    )
    let healthCalls = 0
    let weatherCalls = 0
    const health = deferred<Response>()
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
    expect(screen.getByText(EN.wakingTitle)).toBeInTheDocument()
    expect(healthCalls).toBe(1)

    act(() => {
      applyLanguage('es')
    })
    await advanceFakeTimers(0)
    expect(document.documentElement.lang).toBe('es')
    expect(screen.getByText(ES.wakingTitle)).toBeInTheDocument()
    expect(screen.getByText(ES.wakingBody)).toBeInTheDocument()
    expect(healthCalls).toBe(1)
    expect(weatherCalls).toBe(0)
    expect(view.container).toBeTruthy()

    health.resolve(healthyResponse())
    await advanceFakeTimers(0)
    await advanceFakeTimers(0)
    expect(weatherCalls).toBe(1)
  })

  it('passes axe checks for waking, failed, and offline states', async () => {
    for (const state of ['waking', 'failed', 'offline'] as const) {
      const { container, unmount } = render(
        <MemoryRouter>
          <WeatherCard
            state={{ status: state }}
            unit="metric"
            locale="en-US"
            onRetry={() => undefined}
          />
        </MemoryRouter>,
      )
      expect(seriousViolations(await checkA11y(container))).toEqual([])
      unmount()
    }
    const { container, unmount } = render(
      <MemoryRouter>
        <WeatherCard state={makeReadyState()} unit="metric" locale="en-US" />
      </MemoryRouter>,
    )
    expect(seriousViolations(await checkA11y(container))).toEqual([])
    unmount()
  })

  it('renders without horizontal overflow at required widths and 200% zoom', () => {
    const widths = [360, 768, 1024, 1440, 180]
    for (const width of widths) {
      setViewport(width)
      const { container, unmount } = render(
        <div style={{ maxWidth: width }}>
          <WeatherReadinessNotice state="waking" />
          <WeatherReadinessNotice state="offline" onRetry={() => undefined} />
        </div>,
      )
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
      const headings = container.querySelectorAll('h3')
      headings.forEach((heading) => {
        expect(heading.className).toContain('break-words')
      })
      unmount()
    }
  })
})
