import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  classifyHealthFailure,
  classifyHealthResponse,
  computeBackoffDelayMs,
  createHealthClient,
  createReadinessStateMachine,
  type ConnectivityAdapter,
  type PendingBackendIntent,
  type ReadinessOutcome,
} from '@/entities/weather'
import {
  WEATHER_READINESS_BACKOFF_INITIAL_MS,
  WEATHER_READINESS_BACKOFF_JITTER_MAX_MS,
  WEATHER_READINESS_BACKOFF_JITTER_MIN_MS,
  WEATHER_READINESS_BACKOFF_MAX_MS,
  WEATHER_READINESS_PROBE_TIMEOUT_MS,
  WEATHER_READINESS_TOTAL_BUDGET_MS,
} from '@/shared/config/weatherReadiness'
import {
  healthyResponse,
  jsonResponse,
  mockFetch,
} from './helpers/readinessTestUtils'

const INTENT: PendingBackendIntent = {
  id: 'weather-failure',
  kind: 'weather-snapshot',
  providerPlaceId: '3117735',
  latitude: 40.4165,
  longitude: -3.7026,
  localDate: '2026-11-16',
  trigger: 'initial',
}

function createOnlineConnectivity(): ConnectivityAdapter {
  return {
    getState: () => 'online',
    subscribe: () => () => undefined,
  }
}

interface RecordedProbe {
  attemptId: number
  timeoutMs: number
  startedAtMs: number
  aborted: boolean
  outcome: ReadinessOutcome
}

function createFailureHarness(
  responder: (
    probe: { attemptId: number; timeoutMs: number },
    index: number,
  ) => ReadinessOutcome | Promise<ReadinessOutcome>,
) {
  const probes: RecordedProbe[] = []
  const dispatched: PendingBackendIntent[] = []
  const snapshots: string[] = []
  const machine = createReadinessStateMachine({
    clock: () => Date.now(),
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs)
      return () => clearTimeout(timer)
    },
    connectivity: createOnlineConnectivity(),
    random: () => 0,
    probe: ({ attemptId, timeoutMs }) => {
      const index = probes.length
      const outcome = Promise.resolve().then(() =>
        responder({ attemptId, timeoutMs }, index),
      )
      const record: RecordedProbe = {
        attemptId,
        timeoutMs,
        startedAtMs: Date.now(),
        aborted: false,
        outcome: 'temporary',
      }
      probes.push(record)
      void outcome.then((value) => {
        record.outcome = value
      })
      return {
        outcome,
        abort: () => {
          record.aborted = true
        },
      }
    },
    onStateChange: (snapshot) => snapshots.push(snapshot.state),
    onIntentReady: (intent) => dispatched.push(intent),
  })
  return { machine, probes, dispatched, snapshots }
}

describe('readiness outcome classification (US2)', () => {
  it('classifies only strict healthy responses as healthy', () => {
    expect(
      classifyHealthResponse({
        status: 200,
        redirected: false,
        body: { status: 'ok' },
      }),
    ).toBe('healthy')
    expect(
      classifyHealthResponse({
        status: 200,
        redirected: false,
        body: { status: 'ok', extra: true },
      }),
    ).toBe('temporary')
    expect(
      classifyHealthResponse({
        status: 200,
        redirected: false,
        body: { status: 'starting' },
      }),
    ).toBe('temporary')
    expect(
      classifyHealthResponse({
        status: 200,
        redirected: false,
        body: { status: 'ok' },
        bodyReadFailed: true,
      }),
    ).toBe('temporary')
    expect(
      classifyHealthResponse({
        status: 200,
        redirected: true,
        body: { status: 'ok' },
      }),
    ).toBe('temporary')
  })

  it('classifies temporary and deterministic failure outcomes', () => {
    for (const status of [408, 425, 429]) {
      expect(classifyHealthResponse({ status, redirected: false })).toBe(
        'temporary',
      )
    }
    for (const status of [500, 502, 503, 504]) {
      expect(classifyHealthResponse({ status, redirected: false })).toBe(
        'temporary',
      )
    }
    for (const status of [301, 302, 204, 0]) {
      expect(classifyHealthResponse({ status, redirected: false })).toBe(
        'temporary',
      )
    }
    for (const status of [400, 401, 403, 404, 422]) {
      expect(classifyHealthResponse({ status, redirected: false })).toBe(
        'non-temporary',
      )
    }
    expect(classifyHealthFailure()).toBe('temporary')
  })
})

describe('readiness health client and backoff (US2)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('probes GET /api/health with no-store and Accept JSON and strict validation', async () => {
    const fetchImpl = mockFetch(() => healthyResponse())
    const client = createHealthClient({
      baseUrl: 'https://api.example.test/',
    })
    const outcome = await client.probe({ timeoutMs: 1000 }).outcome

    expect(outcome).toBe('healthy')
    const call = fetchImpl.mock.calls[0] as unknown as [
      string,
      {
        method: string
        cache: string
        headers: Record<string, string>
        signal: AbortSignal
      },
    ]
    expect(call[0]).toBe('https://api.example.test/api/health')
    expect(call[1].method).toBe('GET')
    expect(call[1].cache).toBe('no-store')
    expect(call[1].headers).toEqual({ Accept: 'application/json' })
    expect(call[1].signal).toBeInstanceOf(AbortSignal)
  })

  it('classifies invalid bodies, parse failures, redirects, and statuses without throwing', async () => {
    const cases: Array<
      [string, Response | (() => Promise<Response>), ReadinessOutcome]
    > = [
      ['invalid body', jsonResponse({ status: 'ok', extra: 1 }), 'temporary'],
      ['deterministic 403', jsonResponse({}, 403), 'non-temporary'],
      ['temporary 503', jsonResponse({}, 503), 'temporary'],
      [
        'parse failure',
        () =>
          Promise.resolve({
            status: 200,
            redirected: false,
            json: async () => {
              throw new SyntaxError('invalid json')
            },
          } as unknown as Response),
        'temporary',
      ],
      [
        'redirected 200',
        () =>
          Promise.resolve({
            status: 200,
            redirected: true,
            json: async () => ({ status: 'ok' }),
          } as unknown as Response),
        'temporary',
      ],
      [
        'network rejection',
        () => Promise.reject(new TypeError('network down')),
        'temporary',
      ],
    ]

    for (const [, response, expected] of cases) {
      const fetchImpl = vi.fn(
        typeof response === 'function' ? response : async () => response,
      )
      const client = createHealthClient({
        baseUrl: 'https://api.example.test',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
      await expect(client.probe({ timeoutMs: 1000 }).outcome).resolves.toBe(
        expected,
      )
    }
  })

  it('classifies a missing base URL as temporary without issuing a request', async () => {
    const fetchImpl = vi.fn()
    const client = createHealthClient({
      baseUrl: '',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    await expect(client.probe({ timeoutMs: 1000 }).outcome).resolves.toBe(
      'temporary',
    )
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('aborts a slow probe at the configured timeout and reports temporary', async () => {
    const fetchImpl = vi.fn(
      (
        _input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
      ) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        }),
    )
    const client = createHealthClient({
      baseUrl: 'https://api.example.test',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    const handle = client.probe({ timeoutMs: 2500 })
    const assertion = expect(handle.outcome).resolves.toBe('temporary')
    await vi.advanceTimersByTimeAsync(2499)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await assertion
  })

  it('computes bounded exponential backoff with positive bounded jitter', () => {
    const min = computeBackoffDelayMs(0, () => 0)
    expect(min).toBeGreaterThanOrEqual(
      WEATHER_READINESS_BACKOFF_INITIAL_MS +
        WEATHER_READINESS_BACKOFF_JITTER_MIN_MS,
    )
    expect(
      computeBackoffDelayMs(0, () => 1) - computeBackoffDelayMs(0, () => 0),
    ).toBeLessThanOrEqual(
      WEATHER_READINESS_BACKOFF_JITTER_MAX_MS -
        WEATHER_READINESS_BACKOFF_JITTER_MIN_MS,
    )
    expect(computeBackoffDelayMs(10, () => 1)).toBeLessThanOrEqual(
      WEATHER_READINESS_BACKOFF_MAX_MS,
    )
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const low = computeBackoffDelayMs(attempt, () => 0)
      const high = computeBackoffDelayMs(attempt, () => 1)
      expect(low).toBeGreaterThan(0)
      expect(high).toBeGreaterThanOrEqual(low)
      expect(high).toBeLessThanOrEqual(WEATHER_READINESS_BACKOFF_MAX_MS)
    }
  })
})

describe('bounded failure and retry timing (US2)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-16T05:18:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('fails exactly at the 72s deadline under continuous temporary outcomes', async () => {
    const harness = createFailureHarness(() => 'temporary')
    harness.machine.registerIntent(INTENT)

    await vi.advanceTimersByTimeAsync(WEATHER_READINESS_TOTAL_BUDGET_MS - 1)
    expect(harness.machine.getSnapshot().state).not.toBe('failed')
    expect(harness.dispatched).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(1)
    expect(harness.machine.getSnapshot().state).toBe('failed')
    expect(harness.snapshots).not.toContain('ready')
    expect(harness.dispatched).toHaveLength(0)

    for (const probe of harness.probes) {
      expect(probe.startedAtMs).toBeLessThan(
        Date.parse('2026-11-16T05:18:00.000Z') +
          WEATHER_READINESS_TOTAL_BUDGET_MS,
      )
      expect(probe.timeoutMs).toBeLessThanOrEqual(
        WEATHER_READINESS_PROBE_TIMEOUT_MS,
      )
    }
    expect(harness.probes.some((probe) => probe.timeoutMs < 10_000)).toBe(true)
  })

  it('keeps checking after a single transient error and becomes ready on recovery', async () => {
    let count = 0
    const harness = createFailureHarness(() => {
      count += 1
      return count === 1 ? 'temporary' : 'healthy'
    })
    harness.machine.registerIntent(INTENT)
    await Promise.resolve()
    await Promise.resolve()
    expect(harness.probes).toHaveLength(1)
    expect(harness.machine.getSnapshot().state).toBe('checking')

    await vi.advanceTimersByTimeAsync(computeBackoffDelayMs(0, () => 0))
    expect(harness.probes).toHaveLength(2)
    expect(harness.machine.getSnapshot().state).toBe('ready')
    expect(harness.dispatched).toEqual([INTENT])
  })

  it('fails promptly for deterministic non-temporary outcomes', async () => {
    let count = 0
    const harness = createFailureHarness(() => {
      count += 1
      return 'non-temporary'
    })
    harness.machine.registerIntent(INTENT)
    await Promise.resolve()
    await Promise.resolve()
    expect(count).toBe(1)
    expect(harness.machine.getSnapshot().state).toBe('failed')
    expect(harness.probes).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(WEATHER_READINESS_TOTAL_BUDGET_MS)
    expect(harness.probes).toHaveLength(1)
  })
})
