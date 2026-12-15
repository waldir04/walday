import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createReadinessStateMachine,
  type ConnectivityAdapter,
  type PendingBackendIntent,
  type ReadinessMachineSnapshot,
  type ReadinessOutcome,
} from '@/entities/weather'
import {
  WEATHER_READINESS_PROBE_TIMEOUT_MS,
  WEATHER_READINESS_TOTAL_BUDGET_MS,
  WEATHER_READINESS_WAKE_DELAY_MS,
} from '@/shared/config/weatherReadiness'

const INTENT: PendingBackendIntent = {
  id: 'weather-1',
  kind: 'weather-snapshot',
  providerPlaceId: '3117735',
  latitude: 40.4165,
  longitude: -3.7026,
  localDate: '2026-11-16',
  trigger: 'initial',
}

interface FakeProbe {
  attemptId: number
  timeoutMs: number
  aborted: boolean
  resolve: (_outcome: ReadinessOutcome) => void
}

function createMachineHarness(options: { online?: boolean } = {}) {
  let online = options.online ?? true
  const listeners = new Set<(_state: 'online' | 'offline') => void>()
  const connectivity: ConnectivityAdapter = {
    getState: () => (online ? 'online' : 'offline'),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const probes: FakeProbe[] = []
  const snapshots: ReadinessMachineSnapshot[] = []
  const dispatched: PendingBackendIntent[] = []

  const machine = createReadinessStateMachine({
    clock: () => Date.now(),
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs)
      return () => clearTimeout(timer)
    },
    connectivity,
    random: () => 0.5,
    probe: ({ attemptId, timeoutMs }) => {
      let resolveOutcome: (_outcome: ReadinessOutcome) => void = () => undefined
      const outcome = new Promise<ReadinessOutcome>((resolve) => {
        resolveOutcome = resolve
      })
      const probe: FakeProbe = {
        attemptId,
        timeoutMs,
        aborted: false,
        resolve: resolveOutcome,
      }
      probes.push(probe)
      return {
        outcome,
        abort: () => {
          probe.aborted = true
        },
      }
    },
    onStateChange: (snapshot) => snapshots.push(snapshot),
    onIntentReady: (intent) => dispatched.push(intent),
  })

  function setConnectivity(next: 'online' | 'offline') {
    online = next === 'online'
    for (const listener of listeners) listener(next)
  }

  return { machine, probes, snapshots, dispatched, setConnectivity }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('weather readiness state machine (US1)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-16T05:18:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reaches ready directly during warm start without entering waking', async () => {
    const harness = createMachineHarness()
    harness.machine.registerIntent(INTENT)

    expect(harness.snapshots.at(-1)?.state).toBe('checking')
    expect(harness.probes).toHaveLength(1)
    expect(harness.probes[0]?.timeoutMs).toBe(
      WEATHER_READINESS_PROBE_TIMEOUT_MS,
    )

    harness.probes[0]?.resolve('healthy')
    await flushMicrotasks()

    expect(harness.machine.getSnapshot().state).toBe('ready')
    expect(harness.dispatched).toEqual([INTENT])
    expect(
      harness.snapshots.some((snapshot) => snapshot.state === 'waking'),
    ).toBe(false)

    await vi.advanceTimersByTimeAsync(WEATHER_READINESS_WAKE_DELAY_MS + 100)
    expect(harness.machine.getSnapshot().state).toBe('ready')
  })

  it('enters waking only after the wake delay and becomes ready after delay', async () => {
    const harness = createMachineHarness()
    harness.machine.registerIntent(INTENT)

    await vi.advanceTimersByTimeAsync(WEATHER_READINESS_WAKE_DELAY_MS - 1)
    expect(harness.machine.getSnapshot().state).toBe('checking')

    await vi.advanceTimersByTimeAsync(1)
    expect(harness.machine.getSnapshot().state).toBe('waking')

    harness.probes[0]?.resolve('healthy')
    await flushMicrotasks()
    expect(harness.machine.getSnapshot().state).toBe('ready')
    expect(harness.dispatched).toHaveLength(1)
  })

  it('ignores stale probe results from superseded or aborted attempts', async () => {
    const harness = createMachineHarness()
    harness.machine.registerIntent(INTENT)
    const firstProbe = harness.probes[0]

    harness.setConnectivity('offline')
    expect(harness.machine.getSnapshot().state).toBe('offline')
    expect(firstProbe?.aborted).toBe(true)

    harness.setConnectivity('online')
    expect(harness.machine.getSnapshot().state).toBe('checking')
    expect(harness.probes).toHaveLength(2)

    firstProbe?.resolve('healthy')
    await flushMicrotasks()
    expect(harness.machine.getSnapshot().state).toBe('checking')
    expect(harness.dispatched).toHaveLength(0)

    harness.probes[1]?.resolve('healthy')
    await flushMicrotasks()
    expect(harness.machine.getSnapshot().state).toBe('ready')
    expect(harness.dispatched).toEqual([INTENT])
  })

  it('does not start probes past the bounded budget and denies coalesced retry duplicates', async () => {
    const harness = createMachineHarness()
    harness.machine.registerIntent(INTENT)
    harness.probes[0]?.resolve('non-temporary')
    await flushMicrotasks()
    expect(harness.machine.getSnapshot().state).toBe('failed')

    harness.machine.retry()
    harness.machine.retry()
    expect(harness.machine.getSnapshot().state).toBe('checking')
    expect(harness.probes).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(WEATHER_READINESS_TOTAL_BUDGET_MS)
    expect(harness.machine.getSnapshot().state).toBe('failed')
    expect(harness.probes).toHaveLength(2)
  })

  it('abandons intents cleanly and keeps shared cycles alive for remaining intents', async () => {
    const harness = createMachineHarness()
    harness.machine.registerIntent(INTENT)
    expect(harness.machine.getSnapshot().state).toBe('checking')
    harness.machine.abandonIntent(INTENT.id)
    expect(harness.machine.getSnapshot().state).toBe('idle')
    expect(harness.probes[0]?.aborted).toBe(true)

    harness.probes[0]?.resolve('healthy')
    await flushMicrotasks()
    expect(harness.dispatched).toHaveLength(0)

    const second = { ...INTENT, id: 'weather-2' }
    const third = { ...INTENT, id: 'weather-3' }
    harness.machine.registerIntent(second)
    harness.machine.registerIntent(third)
    harness.machine.abandonIntent(second.id)
    expect(harness.machine.getSnapshot().pendingIntents).toEqual([third])
    expect(harness.machine.getSnapshot().state).toBe('checking')
    harness.probes[1]?.resolve('healthy')
    await flushMicrotasks()
    expect(harness.dispatched).toEqual([third])
  })

  it('re-evaluates wake and deadline timers on visibility resume and starts offline cycles', async () => {
    const harness = createMachineHarness()
    harness.machine.registerIntent(INTENT)
    const start = Date.now()
    vi.setSystemTime(start + WEATHER_READINESS_WAKE_DELAY_MS)
    harness.machine.evaluateTimers()
    expect(harness.machine.getSnapshot().state).toBe('waking')
    vi.setSystemTime(start + WEATHER_READINESS_TOTAL_BUDGET_MS)
    harness.machine.evaluateTimers()
    expect(harness.machine.getSnapshot().state).toBe('failed')

    const offline = createMachineHarness({ online: false })
    offline.machine.registerIntent({ ...INTENT, id: 'offline-intent' })
    expect(offline.machine.getSnapshot().state).toBe('offline')
    expect(offline.probes).toHaveLength(0)
    offline.machine.retry()
    expect(offline.machine.getSnapshot().state).toBe('offline')
    offline.setConnectivity('online')
    expect(offline.machine.getSnapshot().state).toBe('checking')
    expect(offline.probes).toHaveLength(1)
  })
})
