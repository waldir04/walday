import { describe, expect, it } from 'vitest'
import { bootstrap } from '../src/app/bootstrap'
import {
  EnvValidationError,
  getEnv,
  initEnv,
  parseEnv,
  validateProductionBuildEnv,
} from '../src/shared/config/env'

describe('environment configuration (US6)', () => {
  it('starts with no required variables', () => {
    expect(parseEnv({})).toEqual({ VITE_API_BASE_URL: undefined })
  })

  it('accepts an optional valid API base URL', () => {
    expect(parseEnv({ VITE_API_BASE_URL: 'https://api.example.com' })).toEqual({
      VITE_API_BASE_URL: 'https://api.example.com',
    })
  })

  it('fails fast with a safe message for an invalid URL', () => {
    try {
      parseEnv({ VITE_API_BASE_URL: 'not-a-url' })
      throw new Error('expected parseEnv to throw')
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError)
      expect((error as Error).message).toBe(
        'Invalid environment configuration. Check the documented VITE_* variables.',
      )
      expect((error as Error).message).not.toContain('not-a-url')
    }
  })

  it('initializes and exposes the validated configuration', () => {
    expect(
      initEnv({ VITE_API_BASE_URL: 'https://api.example.com' })
        .VITE_API_BASE_URL,
    ).toBe('https://api.example.com')
    expect(getEnv().VITE_API_BASE_URL).toBe('https://api.example.com')
  })
})

describe('production-strict environment configuration', () => {
  it('requires a valid absolute HTTPS API base URL in production', () => {
    for (const source of [
      {},
      { VITE_API_BASE_URL: '' },
      { VITE_API_BASE_URL: 'not-a-url' },
      { VITE_API_BASE_URL: 'http://api.example.com' },
      { VITE_API_BASE_URL: 'ftp://api.example.com' },
    ]) {
      expect(() => parseEnv(source, { production: true })).toThrow(
        EnvValidationError,
      )
    }

    expect(
      parseEnv(
        { VITE_API_BASE_URL: 'https://api.example.com' },
        { production: true },
      ),
    ).toEqual({ VITE_API_BASE_URL: 'https://api.example.com' })
  })

  it('keeps development and test optional while failing fast for invalid values', () => {
    expect(parseEnv({}, { production: false })).toEqual({
      VITE_API_BASE_URL: undefined,
    })
    expect(() => parseEnv({ VITE_API_BASE_URL: 'not-a-url' })).toThrow(
      EnvValidationError,
    )
  })

  it('activates production validation when Vite reports a production build', () => {
    expect(() =>
      initEnv({
        PROD: true,
        VITE_API_BASE_URL: 'http://api.example.com',
      }),
    ).toThrow(EnvValidationError)

    expect(
      initEnv({
        PROD: false,
        MODE: 'test',
      }).VITE_API_BASE_URL,
    ).toBeUndefined()
  })

  it('validates the shared production build gate rule without echoing values', () => {
    expect(() =>
      validateProductionBuildEnv({
        VITE_API_BASE_URL: 'https://api.example.com',
      }),
    ).not.toThrow()

    for (const source of [
      {},
      { VITE_API_BASE_URL: 'not-a-url' },
      { VITE_API_BASE_URL: 'http://api.example.com' },
    ]) {
      expect(() => validateProductionBuildEnv(source)).toThrow(
        /VITE_API_BASE_URL/,
      )
      try {
        validateProductionBuildEnv(source)
      } catch (error) {
        expect((error as Error).message).not.toContain('http://api.example.com')
        expect((error as Error).message).not.toContain('not-a-url')
      }
    }
  })
})

describe('bootstrap configuration gate (US6)', () => {
  it('fails fast before rendering the app when optional configuration is invalid', () => {
    const root = document.createElement('div')
    root.id = 'config-test-root'
    document.body.append(root)

    const rendered = bootstrap({
      rootId: 'config-test-root',
      envSource: { VITE_API_BASE_URL: 'not-a-url' },
    })

    expect(rendered).toBeNull()
    const alert = root.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.textContent).not.toContain('not-a-url')
    expect(root.querySelector('h1')?.textContent).toBe('Walday could not start')
    root.remove()
  })

  it('reports a missing root element without throwing', () => {
    expect(bootstrap({ rootId: 'missing-root', envSource: {} })).toBeNull()
  })
})
