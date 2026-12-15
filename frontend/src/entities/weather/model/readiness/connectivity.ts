import type { ConnectivityState } from './types'

export interface ConnectivityAdapter {
  getState: () => ConnectivityState
  subscribe: (listener: (state: ConnectivityState) => void) => () => void
}

export function createBrowserConnectivity(): ConnectivityAdapter {
  return {
    getState() {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return 'offline'
      }
      return 'online'
    },
    subscribe(listener) {
      if (typeof window === 'undefined') return () => undefined

      const handleOnline = () => listener('online')
      const handleOffline = () => listener('offline')
      window.addEventListener('online', handleOnline)
      window.addEventListener('offline', handleOffline)
      return () => {
        window.removeEventListener('online', handleOnline)
        window.removeEventListener('offline', handleOffline)
      }
    },
  }
}
