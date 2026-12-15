import type { SupportedLanguage } from '@/shared/config/i18n'

export type ReadinessState =
  'checking' | 'waking' | 'ready' | 'failed' | 'offline'

export type ReadinessStatus = ReadinessState | 'disabled'

export type ReadinessOutcome = 'healthy' | 'temporary' | 'non-temporary'

export type ConnectivityState = 'online' | 'offline'

export type WeatherSnapshotTrigger = 'initial' | 'refresh' | 'retry'

export interface WeatherSnapshotIntent {
  id: string
  kind: 'weather-snapshot'
  providerPlaceId: string
  latitude: number
  longitude: number
  localDate: string
  trigger: WeatherSnapshotTrigger
}

export interface LocationSearchIntent {
  id: string
  kind: 'location-search'
  query: string
  language: SupportedLanguage
  surface: 'settings'
}

export type PendingBackendIntent = WeatherSnapshotIntent | LocationSearchIntent

export interface ActiveProbe {
  attemptId: number
  probeStartedAtMs: number
  abort: () => void
}

export interface ReadinessCycle {
  attemptId: number
  state: ReadinessState
  startedAtMs: number
  wakeDeadlineMs: number
  totalDeadlineMs: number
  activeProbe: ActiveProbe | null
  nextRetryAtMs: number | null
  backoffAttempt: number
  pendingIntents: PendingBackendIntent[]
}

export interface ReadinessMachineSnapshot {
  state: ReadinessState | 'idle'
  attemptId: number | null
  pendingIntents: PendingBackendIntent[]
}
