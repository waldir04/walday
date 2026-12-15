import {
  WEATHER_READINESS_PROBE_TIMEOUT_MS,
  WEATHER_READINESS_TOTAL_BUDGET_MS,
  WEATHER_READINESS_WAKE_DELAY_MS,
} from '@/shared/config/weatherReadiness'
import { computeBackoffDelayMs } from './backoff'
import type { ConnectivityAdapter } from './connectivity'
import type {
  PendingBackendIntent,
  ReadinessMachineSnapshot,
  ReadinessOutcome,
  ReadinessState,
} from './types'

export interface ProbeRequest {
  attemptId: number
  timeoutMs: number
}

export interface ProbeHandle {
  outcome: Promise<ReadinessOutcome>
  abort: () => void
}

export interface ReadinessStateMachineOptions {
  clock: () => number
  schedule: (callback: () => void, delayMs: number) => () => void
  connectivity: ConnectivityAdapter
  probe: (request: ProbeRequest) => ProbeHandle
  random?: () => number
  onStateChange?: (snapshot: ReadinessMachineSnapshot) => void
  onIntentReady?: (intent: PendingBackendIntent) => void
}

export interface ReadinessStateMachine {
  getSnapshot: () => ReadinessMachineSnapshot
  registerIntent: (intent: PendingBackendIntent) => void
  abandonIntent: (intentId: string) => void
  retry: () => void
  evaluateTimers: () => void
  start: () => void
  shutdown: () => void
}

interface InternalState {
  cycle: {
    attemptId: number
    state: ReadinessState
    startedAtMs: number
    wakeDeadlineMs: number
    totalDeadlineMs: number
    activeProbe: {
      attemptId: number
      probeStartedAtMs: number
      abort: () => void
    } | null
    nextRetryAtMs: number | null
    backoffAttempt: number
    pendingIntents: PendingBackendIntent[]
  } | null
  attemptCounter: number
  wakeTimer: (() => void) | null
  deadlineTimer: (() => void) | null
  retryTimer: (() => void) | null
  stopped: boolean
  connected: boolean
  unsubscribeConnectivity: () => void
}

function cancelTimer(timer: (() => void) | null): null {
  timer?.()
  return null
}

export function createReadinessStateMachine(
  options: ReadinessStateMachineOptions,
): ReadinessStateMachine {
  const {
    clock,
    schedule,
    connectivity,
    probe,
    random = Math.random,
    onStateChange,
    onIntentReady,
  } = options

  const internal: InternalState = {
    cycle: null,
    attemptCounter: 0,
    wakeTimer: null,
    deadlineTimer: null,
    retryTimer: null,
    stopped: false,
    connected: false,
    unsubscribeConnectivity: () => undefined,
  }

  function snapshot(): ReadinessMachineSnapshot {
    const cycle = internal.cycle
    if (!cycle) {
      return { state: 'idle', attemptId: null, pendingIntents: [] }
    }
    return {
      state: cycle.state,
      attemptId: cycle.attemptId,
      pendingIntents: [...cycle.pendingIntents],
    }
  }

  function emit(): void {
    if (internal.stopped) return
    onStateChange?.(snapshot())
  }

  function ensureConnected(): void {
    if (internal.connected) return
    internal.connected = true
    internal.unsubscribeConnectivity =
      connectivity.subscribe(handleConnectivity)
  }

  function cancelAllTimers(): void {
    internal.wakeTimer = cancelTimer(internal.wakeTimer)
    internal.deadlineTimer = cancelTimer(internal.deadlineTimer)
    internal.retryTimer = cancelTimer(internal.retryTimer)
  }

  function abortActiveProbe(cycle: InternalState['cycle']): void {
    if (!cycle?.activeProbe) return
    const active = cycle.activeProbe
    cycle.activeProbe = null
    active.abort()
  }

  function fail(cycle: InternalState['cycle']): void {
    if (!cycle || internal.cycle !== cycle) return
    cancelAllTimers()
    abortActiveProbe(cycle)
    cycle.state = 'failed'
    cycle.nextRetryAtMs = null
    emit()
  }

  function transitionReady(cycle: InternalState['cycle']): void {
    if (!cycle || internal.cycle !== cycle) return
    cancelAllTimers()
    abortActiveProbe(cycle)
    cycle.state = 'ready'
    cycle.nextRetryAtMs = null
    const intents = [...cycle.pendingIntents]
    cycle.pendingIntents = []
    emit()
    for (const intent of intents) {
      onIntentReady?.(intent)
    }
  }

  function scheduleRetry(cycle: InternalState['cycle']): void {
    if (!cycle || internal.cycle !== cycle) return
    const now = clock()
    if (now >= cycle.totalDeadlineMs) {
      fail(cycle)
      return
    }

    const delay = computeBackoffDelayMs(cycle.backoffAttempt, random)
    cycle.backoffAttempt += 1
    const nextAt = now + delay
    cycle.nextRetryAtMs = nextAt

    if (nextAt >= cycle.totalDeadlineMs) return

    internal.retryTimer = cancelTimer(internal.retryTimer)
    internal.retryTimer = schedule(() => {
      internal.retryTimer = null
      if (internal.cycle !== cycle) return
      if (cycle.state !== 'checking' && cycle.state !== 'waking') return
      cycle.nextRetryAtMs = null
      if (clock() >= cycle.totalDeadlineMs) {
        fail(cycle)
        return
      }
      startProbe(cycle)
    }, delay)
  }

  function handleOutcome(
    cycle: NonNullable<InternalState['cycle']>,
    probeToken: NonNullable<NonNullable<InternalState['cycle']>['activeProbe']>,
    outcome: ReadinessOutcome,
  ): void {
    if (internal.cycle !== cycle) return
    if (cycle.activeProbe !== probeToken) return
    cycle.activeProbe = null
    if (cycle.state !== 'checking' && cycle.state !== 'waking') return

    if (clock() >= cycle.totalDeadlineMs) {
      fail(cycle)
      return
    }

    if (outcome === 'healthy') {
      transitionReady(cycle)
      return
    }

    if (outcome === 'non-temporary') {
      fail(cycle)
      return
    }

    scheduleRetry(cycle)
  }

  function startProbe(cycle: NonNullable<InternalState['cycle']>): void {
    if (internal.cycle !== cycle) return
    if (cycle.state !== 'checking' && cycle.state !== 'waking') return
    if (cycle.activeProbe !== null) return

    const now = clock()
    const remaining = cycle.totalDeadlineMs - now
    if (remaining <= 0) {
      fail(cycle)
      return
    }

    const timeoutMs = Math.min(WEATHER_READINESS_PROBE_TIMEOUT_MS, remaining)
    let handle: ProbeHandle
    try {
      handle = probe({ attemptId: cycle.attemptId, timeoutMs })
    } catch {
      scheduleRetry(cycle)
      return
    }

    const probeToken = {
      attemptId: cycle.attemptId,
      probeStartedAtMs: now,
      abort: handle.abort,
    }
    cycle.activeProbe = probeToken

    void handle.outcome
      .then(
        (outcome) => handleOutcome(cycle, probeToken, outcome),
        () => handleOutcome(cycle, probeToken, 'temporary'),
      )
      .catch(() => undefined)
  }

  function startFreshCycle(intents: PendingBackendIntent[]): void {
    cancelAllTimers()
    abortActiveProbe(internal.cycle)
    const now = clock()
    internal.attemptCounter += 1
    const attemptId = internal.attemptCounter
    const offline = connectivity.getState() === 'offline'

    const cycle: NonNullable<InternalState['cycle']> = {
      attemptId,
      state: offline ? 'offline' : 'checking',
      startedAtMs: now,
      wakeDeadlineMs: now + WEATHER_READINESS_WAKE_DELAY_MS,
      totalDeadlineMs: now + WEATHER_READINESS_TOTAL_BUDGET_MS,
      activeProbe: null,
      nextRetryAtMs: null,
      backoffAttempt: 0,
      pendingIntents: [...intents],
    }
    internal.cycle = cycle
    emit()

    if (offline) return

    internal.wakeTimer = schedule(() => {
      internal.wakeTimer = null
      if (internal.cycle !== cycle) return
      if (clock() >= cycle.totalDeadlineMs) {
        fail(cycle)
        return
      }
      if (cycle.state === 'checking') {
        cycle.state = 'waking'
        emit()
      }
    }, WEATHER_READINESS_WAKE_DELAY_MS)

    internal.deadlineTimer = schedule(() => {
      internal.deadlineTimer = null
      if (internal.cycle !== cycle) return
      if (cycle.state === 'checking' || cycle.state === 'waking') {
        fail(cycle)
      }
    }, WEATHER_READINESS_TOTAL_BUDGET_MS)

    startProbe(cycle)
  }

  function registerIntent(intent: PendingBackendIntent): void {
    if (internal.stopped) {
      internal.stopped = false
      ensureConnected()
    }
    const cycle = internal.cycle

    if (cycle) {
      if (cycle.pendingIntents.some((pending) => pending.id === intent.id)) {
        return
      }
      if (cycle.state !== 'ready') {
        cycle.pendingIntents = [...cycle.pendingIntents, intent]
        emit()
        return
      }
    }

    startFreshCycle([intent])
  }

  function abandonIntent(intentId: string): void {
    const cycle = internal.cycle
    if (!cycle) return
    if (!cycle.pendingIntents.some((pending) => pending.id === intentId)) {
      return
    }
    cycle.pendingIntents = cycle.pendingIntents.filter(
      (pending) => pending.id !== intentId,
    )

    if (cycle.pendingIntents.length === 0 && cycle.state !== 'ready') {
      cancelAllTimers()
      abortActiveProbe(cycle)
      internal.cycle = null
      emit()
      return
    }
    emit()
  }

  function retry(): void {
    const cycle = internal.cycle
    if (!cycle) return
    if (connectivity.getState() === 'offline') return

    if (cycle.state === 'failed') {
      if (cycle.pendingIntents.length === 0) return
      startFreshCycle([...cycle.pendingIntents])
      return
    }

    if (cycle.state === 'offline') {
      if (connectivity.getState() === 'offline') return
      if (cycle.pendingIntents.length === 0) return
      startFreshCycle([...cycle.pendingIntents])
    }
  }

  function evaluateTimers(): void {
    const cycle = internal.cycle
    if (!cycle) return
    if (cycle.state !== 'checking' && cycle.state !== 'waking') return

    const now = clock()
    if (now >= cycle.totalDeadlineMs) {
      fail(cycle)
      return
    }
    if (cycle.state === 'checking' && now >= cycle.wakeDeadlineMs) {
      cycle.state = 'waking'
      emit()
    }
  }

  function handleConnectivity(state: 'online' | 'offline'): void {
    const cycle = internal.cycle
    if (!cycle) return

    if (state === 'offline') {
      if (
        cycle.state === 'checking' ||
        cycle.state === 'waking' ||
        cycle.state === 'failed'
      ) {
        cancelAllTimers()
        abortActiveProbe(cycle)
        cycle.state = 'offline'
        cycle.nextRetryAtMs = null
        emit()
      }
      return
    }

    if (cycle.state === 'offline' && cycle.pendingIntents.length > 0) {
      startFreshCycle([...cycle.pendingIntents])
    }
  }

  function start(): void {
    internal.stopped = false
    ensureConnected()
  }

  function shutdown(): void {
    internal.stopped = true
    cancelAllTimers()
    abortActiveProbe(internal.cycle)
    internal.cycle = null
    internal.unsubscribeConnectivity()
    internal.unsubscribeConnectivity = () => undefined
    internal.connected = false
  }

  ensureConnected()

  return {
    getSnapshot: snapshot,
    registerIntent,
    abandonIntent,
    retry,
    evaluateTimers,
    start,
    shutdown,
  }
}
