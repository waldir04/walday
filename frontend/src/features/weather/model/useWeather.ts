import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  readWeatherSnapshot,
  useWeatherReadiness,
  writeWeatherSnapshot,
  type PendingBackendIntent,
  type WeatherSnapshot,
  type WeatherSnapshotTrigger,
} from '@/entities/weather'
import type { WeatherLocation } from '@/entities/preferences'
import { queryKeys } from '@/app/queryKeys'
import {
  WEATHER_MAX_RETENTION_MS,
  WEATHER_QUERY_STALE_TIME_MS,
  WEATHER_REFRESH_INTERVAL_MS,
} from '@/shared/config/weather'
import { getLocalToday } from '@/shared/lib/localDateTime'
import { useNow } from '@/shared/lib/useNow'
import {
  createWeatherApi,
  WeatherApiError,
  type WeatherApi,
  type WeatherFailureCode,
} from './api'
import { derivePresentationState, type WeatherCardState } from './presentation'
import { isSnapshotUsable } from './retention'

export type ManualRefreshOutcome = 'success' | 'failure'

export interface UseWeatherOptions {
  location: WeatherLocation | null
  locale: string
  timeZone?: string
  clock?: () => Date
  api?: WeatherApi
}

export interface UseWeatherResult {
  state: WeatherCardState
  refresh: () => void
  isRefreshing: boolean
  isManualRefreshing: boolean
  manualRefreshOutcome: ManualRefreshOutcome | null
  lastUpdatedAt: Date | null
}

interface OutstandingWeatherIntent {
  id: string
  key: string
  trigger: WeatherSnapshotTrigger
  manual: boolean
  abandon: () => void
}

function failureOf(error: unknown): { code: WeatherFailureCode } | null {
  if (error instanceof WeatherApiError) return { code: error.code }
  if (error) return { code: 'WEATHER_UNAVAILABLE' }
  return null
}

function isEmptySnapshot(snapshot: WeatherSnapshot): boolean {
  return snapshot.current === null && snapshot.hourly.length === 0
}

export function useWeather(options: UseWeatherOptions): UseWeatherResult {
  const { location, locale, timeZone, clock, api } = options
  const now = useNow(clock)
  const localDate = getLocalToday(now)
  const providerPlaceId = location?.providerPlaceId ?? null
  const snapshotKey = location
    ? `${location.providerPlaceId}|${localDate}`
    : null

  const [defaultApi] = useState<WeatherApi>(() => createWeatherApi())
  const activeApi = api ?? defaultApi

  const readiness = useWeatherReadiness()
  const {
    status: readinessStatus,
    registerIntent: registerReadinessIntent,
    retry: retryReadiness,
  } = readiness
  const readinessEnabled = readinessStatus !== 'disabled'

  const stored = useMemo(
    () =>
      location
        ? readWeatherSnapshot(
            {
              providerPlaceId: location.providerPlaceId,
              localDate,
              maxRetentionMs: WEATHER_MAX_RETENTION_MS,
            },
            { now: () => now },
          )
        : null,
    [location, localDate, now],
  )

  const usableStored = useMemo(() => {
    if (!stored || isEmptySnapshot(stored.snapshot)) return null
    const usable = isSnapshotUsable({
      snapshot: stored.snapshot,
      now,
      localDate,
      deviceLocalDate: localDate,
      fetchedAt: stored.fetchedAt,
    })
    return usable ? stored : null
  }, [stored, now, localDate])

  const [authorizedKey, setAuthorizedKey] = useState<string | null>(null)
  const authorizedKeyRef = useRef<string | null>(null)

  const query = useQuery<WeatherSnapshot, unknown>({
    queryKey: queryKeys.weather(providerPlaceId ?? 'none', localDate),
    queryFn: ({ signal }) =>
      activeApi.fetchSnapshot(
        location?.latitude ?? 0,
        location?.longitude ?? 0,
        signal,
      ),
    enabled:
      location !== null &&
      (!readinessEnabled ||
        (snapshotKey !== null && authorizedKey === snapshotKey)),
    staleTime: WEATHER_QUERY_STALE_TIME_MS,
    gcTime: WEATHER_MAX_RETENTION_MS,
    retry: false,
    refetchInterval: readinessEnabled ? false : WEATHER_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: !readinessEnabled,
    initialData: usableStored?.snapshot,
    initialDataUpdatedAt: usableStored ? 0 : undefined,
  })

  const hasCompletedFetch = query.isFetchedAfterMount
  const [isManualRefreshing, setIsManualRefreshing] = useState(false)
  const [manualRefreshOutcome, setManualRefreshOutcome] =
    useState<ManualRefreshOutcome | null>(null)
  const manualInFlight = useRef(false)
  const outstandingRef = useRef<OutstandingWeatherIntent | null>(null)
  const intentCounterRef = useRef(0)
  const activeKeyRef = useRef<string | null>(snapshotKey)
  const latestQueryRef = useRef(query)
  const autoRefreshRef = useRef<() => void>(() => undefined)

  const authorizeKey = useCallback((key: string) => {
    authorizedKeyRef.current = key
    setAuthorizedKey(key)
  }, [])

  const runRefreshFetch = useCallback(() => {
    const currentQuery = latestQueryRef.current
    if (!currentQuery) return
    void currentQuery
      .refetch()
      .then((result) => {
        setManualRefreshOutcome(result.isError ? 'failure' : 'success')
      })
      .catch(() => {
        setManualRefreshOutcome('failure')
      })
      .finally(() => {
        manualInFlight.current = false
        setIsManualRefreshing(false)
      })
  }, [])

  const handleIntentReady = useCallback(
    (entry: OutstandingWeatherIntent) => {
      if (outstandingRef.current === entry) outstandingRef.current = null
      if (activeKeyRef.current !== entry.key) return

      if (authorizedKeyRef.current !== entry.key) {
        authorizeKey(entry.key)
        if (entry.manual) runRefreshFetch()
        return
      }

      if (entry.manual) {
        runRefreshFetch()
        return
      }
      void latestQueryRef.current?.refetch()
    },
    [authorizeKey, runRefreshFetch],
  )

  const registerWeatherIntent = useCallback(
    (trigger: WeatherSnapshotTrigger, manual: boolean) => {
      if (!location || !snapshotKey) return
      if (outstandingRef.current) return

      intentCounterRef.current += 1
      const id = `weather-snapshot:${trigger}:${snapshotKey}:${intentCounterRef.current}`
      const entry: OutstandingWeatherIntent = {
        id,
        key: snapshotKey,
        trigger,
        manual,
        abandon: () => undefined,
      }
      outstandingRef.current = entry
      const intent: PendingBackendIntent = {
        id,
        kind: 'weather-snapshot',
        providerPlaceId: location.providerPlaceId,
        latitude: location.latitude,
        longitude: location.longitude,
        localDate,
        trigger,
      }
      const abandon = registerReadinessIntent(intent, () => {
        handleIntentReady(entry)
      })
      entry.abandon = abandon

      if (outstandingRef.current === entry && !readinessEnabled) {
        outstandingRef.current = null
        handleIntentReady(entry)
      }
    },
    [
      location,
      snapshotKey,
      localDate,
      readinessEnabled,
      registerReadinessIntent,
      handleIntentReady,
    ],
  )

  const requestAutomaticRefresh = useCallback(() => {
    if (!location || !snapshotKey || !readinessEnabled) return
    if (outstandingRef.current || latestQueryRef.current?.isFetching) return
    if (readinessStatus === 'failed' || readinessStatus === 'offline') return
    registerWeatherIntent('refresh', false)
  }, [
    location,
    snapshotKey,
    readinessEnabled,
    readinessStatus,
    registerWeatherIntent,
  ])

  const refresh = useCallback(() => {
    if (!location || !snapshotKey) return

    if (!readinessEnabled) {
      if (manualInFlight.current || latestQueryRef.current?.isFetching) return
      manualInFlight.current = true
      setIsManualRefreshing(true)
      setManualRefreshOutcome(null)
      runRefreshFetch()
      return
    }

    if (readinessStatus === 'failed') {
      if (outstandingRef.current) {
        retryReadiness()
        return
      }
      if (manualInFlight.current) return
      manualInFlight.current = true
      setIsManualRefreshing(true)
      setManualRefreshOutcome(null)
      registerWeatherIntent('refresh', true)
      retryReadiness()
      return
    }

    if (readinessStatus === 'offline') return
    if (manualInFlight.current || latestQueryRef.current?.isFetching) return
    if (outstandingRef.current) return

    manualInFlight.current = true
    setIsManualRefreshing(true)
    setManualRefreshOutcome(null)
    registerWeatherIntent('refresh', true)
  }, [
    location,
    snapshotKey,
    readinessEnabled,
    readinessStatus,
    registerWeatherIntent,
    retryReadiness,
    runRefreshFetch,
  ])

  useEffect(() => {
    activeKeyRef.current = snapshotKey
    latestQueryRef.current = query
    autoRefreshRef.current = requestAutomaticRefresh
  })

  useEffect(() => {
    if (authorizedKeyRef.current === snapshotKey) return
    authorizedKeyRef.current = null
    setAuthorizedKey((current) => (current === snapshotKey ? current : null))
  }, [snapshotKey])

  useEffect(() => {
    if (!location || !snapshotKey || !readinessEnabled) return
    if (authorizedKeyRef.current === snapshotKey) return
    if (outstandingRef.current?.key === snapshotKey) return

    intentCounterRef.current += 1
    const id = `weather-snapshot:initial:${snapshotKey}:${intentCounterRef.current}`
    const entry: OutstandingWeatherIntent = {
      id,
      key: snapshotKey,
      trigger: 'initial',
      manual: false,
      abandon: () => undefined,
    }
    outstandingRef.current = entry
    const intent: PendingBackendIntent = {
      id,
      kind: 'weather-snapshot',
      providerPlaceId: location.providerPlaceId,
      latitude: location.latitude,
      longitude: location.longitude,
      localDate,
      trigger: 'initial',
    }
    const abandon = registerReadinessIntent(intent, () => {
      handleIntentReady(entry)
    })
    entry.abandon = abandon

    return () => {
      if (outstandingRef.current === entry) {
        outstandingRef.current = null
        entry.abandon()
      }
    }
  }, [
    location,
    localDate,
    snapshotKey,
    readinessEnabled,
    registerReadinessIntent,
    handleIntentReady,
  ])

  useEffect(() => {
    if (!readinessEnabled || !location || !snapshotKey) return
    const interval = setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return
      }
      autoRefreshRef.current()
    }, WEATHER_REFRESH_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [readinessEnabled, location, snapshotKey])

  useEffect(() => {
    if (!readinessEnabled || !location) return
    const handleFocus = () => {
      const currentQuery = latestQueryRef.current
      if (!currentQuery || currentQuery.isFetching || !currentQuery.isStale) {
        return
      }
      autoRefreshRef.current()
    }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [readinessEnabled, location])

  const persistedUpdatedAt = useRef(0)
  const persistedKey = useRef('')
  useEffect(() => {
    const key = `${location?.providerPlaceId ?? ''}|${localDate}`
    if (persistedKey.current !== key) {
      persistedKey.current = key
      persistedUpdatedAt.current = 0
    }
    if (!location || !query.data || !query.isFetchedAfterMount) return
    if (query.dataUpdatedAt <= persistedUpdatedAt.current) return
    persistedUpdatedAt.current = query.dataUpdatedAt
    const completedAt = (clock ?? (() => new Date()))()
    writeWeatherSnapshot(
      {
        version: 1,
        providerPlaceId: location.providerPlaceId,
        localDate,
        fetchedAt: completedAt.toISOString(),
        snapshot: query.data,
      },
      { providerPlaceId: location.providerPlaceId, localDate },
    )
  }, [
    location,
    localDate,
    clock,
    query.data,
    query.dataUpdatedAt,
    query.isFetchedAfterMount,
  ])

  const state = derivePresentationState({
    location,
    localDate,
    deviceLocalDate: localDate,
    data: query.data,
    error: failureOf(query.error),
    isFetching: query.isFetching,
    hasCompletedFetch,
    readiness: readinessEnabled ? readinessStatus : 'disabled',
    now,
    locale,
    timeZone,
  })

  return {
    state,
    refresh,
    isRefreshing: query.isFetching,
    isManualRefreshing,
    manualRefreshOutcome,
    lastUpdatedAt:
      state.status === 'ready' ? state.freshness.lastRetrievedAt : null,
  }
}
