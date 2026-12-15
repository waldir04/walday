import { act, render } from '@testing-library/react'
import { onlineManager } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { vi } from 'vitest'
import { AppProviders } from '@/app/providers'
import { queryClient } from '@/app/queryClient'
import { HomePage } from '@/pages/HomePage'
import { SettingsPage } from '@/pages/SettingsPage'
import { initEnv } from '@/shared/config/env'
import { applyLanguage } from '@/shared/i18n'

export const TEST_API_BASE_URL = 'http://localhost:8787'

export function prepareReadinessTest(configured = true): void {
  initEnv(configured ? { VITE_API_BASE_URL: TEST_API_BASE_URL } : {})
  localStorage.clear()
  queryClient.clear()
  applyLanguage('en')
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true,
  })
  onlineManager.setOnline(true)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('online'))
  }
}

export function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: online,
  })
}

export function emitOnline(): void {
  setNavigatorOnline(true)
  onlineManager.setOnline(true)
  window.dispatchEvent(new Event('online'))
}

export function emitOffline(): void {
  setNavigatorOnline(false)
  onlineManager.setOnline(false)
  window.dispatchEvent(new Event('offline'))
}

export function renderReadinessApp(initialEntries: string[] = ['/']) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <HomePage /> },
      { path: '/settings', element: <SettingsPage /> },
    ],
    { initialEntries },
  )
  const view = render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { router, ...view }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function healthyResponse(): Response {
  return jsonResponse({ status: 'ok' })
}

export interface MockFetchInit {
  signal?: AbortSignal | null
}

export function mockFetch(
  handler: (
    _url: string,
    _init?: MockFetchInit,
  ) => Promise<Response> | Response,
) {
  const fn = vi.fn(
    async (
      input: string | URL | { url: string },
      init?: MockFetchInit,
    ): Promise<Response> => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url
      return handler(url, init)
    },
  )
  vi.stubGlobal('fetch', fn)
  return fn
}

export async function advanceFakeTimers(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

export async function flushEffects(): Promise<void> {
  await advanceFakeTimers(0)
}
