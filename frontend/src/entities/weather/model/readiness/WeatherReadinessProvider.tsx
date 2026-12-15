import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/app/queryKeys'
import { getEnv } from '@/shared/config/env'
import { createBrowserConnectivity } from './connectivity'
import { createHealthClient } from './healthClient'
import { createReadinessStateMachine } from './stateMachine'
import type {
  PendingBackendIntent,
  ReadinessMachineSnapshot,
  ReadinessOutcome,
} from './types'
import {
  WeatherReadinessContext,
  type WeatherReadinessContextValue,
} from './useWeatherReadiness'

export interface WeatherReadinessProviderProps {
  children: ReactNode
}

function resolveBaseUrl(): string | null {
  try {
    return getEnv().VITE_API_BASE_URL ?? null
  } catch {
    return null
  }
}

function nowMs(): number {
  return Date.now()
}

function scheduleTimer(callback: () => void, delayMs: number): () => void {
  const timer = setTimeout(callback, Math.max(0, delayMs))
  return () => clearTimeout(timer)
}

function randomUnit(): number {
  return Math.random()
}

export function WeatherReadinessProvider({
  children,
}: WeatherReadinessProviderProps) {
  const queryClient = useQueryClient()
  const baseUrl = useMemo(() => resolveBaseUrl(), [])
  const [snapshot, setSnapshot] = useState<ReadinessMachineSnapshot>({
    state: 'idle',
    attemptId: null,
    pendingIntents: [],
  })
  const [callbacks] = useState<Map<string, () => void>>(() => new Map())

  const healthClient = useMemo(
    () => (baseUrl ? createHealthClient({ baseUrl }) : null),
    [baseUrl],
  )

  const controller = useMemo(() => {
    if (!healthClient) return null
    return createReadinessStateMachine({
      clock: nowMs,
      schedule: scheduleTimer,
      connectivity: createBrowserConnectivity(),
      random: randomUnit,
      probe: ({ timeoutMs }) => {
        let aborted = false
        let probeHandle: { abort: () => void } | null = null
        const outcome = queryClient.fetchQuery<ReadinessOutcome>({
          queryKey: queryKeys.weatherReadiness(),
          queryFn: async () => {
            try {
              const handle = healthClient.probe({ timeoutMs })
              probeHandle = handle
              if (aborted) handle.abort()
              return await handle.outcome
            } catch {
              return 'temporary'
            }
          },
          retry: false,
          staleTime: 0,
          gcTime: 0,
        })
        return {
          outcome,
          abort: () => {
            aborted = true
            probeHandle?.abort()
          },
        }
      },
      onStateChange: setSnapshot,
      onIntentReady: (intent) => {
        const callback = callbacks.get(intent.id)
        callbacks.delete(intent.id)
        callback?.()
      },
    })
  }, [healthClient, queryClient, callbacks])

  useEffect(() => {
    if (!controller) return
    controller.start()
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') controller.evaluateTimers()
    }
    const handleFocus = () => controller.evaluateTimers()
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleFocus)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleFocus)
      controller.shutdown()
    }
  }, [controller])

  useEffect(
    () => () => {
      callbacks.clear()
    },
    [callbacks],
  )

  const retry = useCallback(() => {
    controller?.retry()
  }, [controller])

  const registerIntent = useCallback(
    (
      intent: PendingBackendIntent,
      onReady?: (intent: PendingBackendIntent) => void,
    ): (() => void) => {
      if (!controller) {
        onReady?.(intent)
        return () => undefined
      }

      const callbackKey = intent.id
      callbacks.set(callbackKey, () => onReady?.(intent))
      controller.registerIntent(intent)

      let active = true
      return () => {
        if (!active) return
        active = false
        callbacks.delete(callbackKey)
        controller.abandonIntent(intent.id)
      }
    },
    [controller, callbacks],
  )

  const abandonIntent = useCallback(
    (intentId: string) => {
      callbacks.delete(intentId)
      controller?.abandonIntent(intentId)
    },
    [controller, callbacks],
  )

  const value = useMemo<WeatherReadinessContextValue>(() => {
    const status = controller
      ? snapshot.state === 'idle'
        ? 'ready'
        : snapshot.state
      : 'disabled'
    return { status, retry, registerIntent, abandonIntent }
  }, [controller, snapshot.state, retry, registerIntent, abandonIntent])

  return (
    <WeatherReadinessContext.Provider value={value}>
      {children}
    </WeatherReadinessContext.Provider>
  )
}
