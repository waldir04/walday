import { createContext, useContext } from 'react'
import type { PendingBackendIntent, ReadinessStatus } from './types'

export interface WeatherReadinessContextValue {
  status: ReadinessStatus
  retry: () => void
  registerIntent: (
    intent: PendingBackendIntent,
    onReady?: (intent: PendingBackendIntent) => void,
  ) => () => void
  abandonIntent: (intentId: string) => void
}

export const WeatherReadinessContext =
  createContext<WeatherReadinessContextValue | null>(null)

const disabledReadiness: WeatherReadinessContextValue = {
  status: 'disabled',
  retry: () => undefined,
  registerIntent: (intent, onReady) => {
    onReady?.(intent)
    return () => undefined
  },
  abandonIntent: () => undefined,
}

export interface UseWeatherReadinessResult extends WeatherReadinessContextValue {}

export function useWeatherReadiness(): UseWeatherReadinessResult {
  const value = useContext(WeatherReadinessContext)
  return value ?? disabledReadiness
}
