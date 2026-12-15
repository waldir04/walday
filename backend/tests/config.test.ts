import { describe, expect, it } from 'vitest'
import { ConfigValidationError, parseConfig } from '../src/config/env.ts'

describe('backend configuration', () => {
  it('applies documented defaults', () => {
    const config = parseConfig({})
    expect(config.NODE_ENV).toBe('development')
    expect(config.PORT).toBe(8787)
    expect(config.CORS_ALLOWED_ORIGINS).toEqual(['http://localhost:5173'])
    expect(config.REQUEST_TIMEOUT_MS).toBe(4000)
    expect(config.WEATHER_CACHE_TTL_MS).toBe(600_000)
    expect(config.NEGATIVE_CACHE_TTL_MS).toBe(30_000)
    expect(config.LOCATION_RATE_LIMIT).toBe(30)
    expect(config.WEATHER_RATE_LIMIT).toBe(60)
    expect(config.TRUST_PROXY).toBe(false)
  })

  it('parses explicit values and boolean flags', () => {
    const config = parseConfig({
      PORT: '9000',
      CORS_ALLOWED_ORIGINS: 'http://a.test, http://b.test',
      TRUST_PROXY: 'true',
      OPEN_METEO_FORECAST_BASE_URL: 'https://example.test/forecast',
    })
    expect(config.PORT).toBe(9000)
    expect(config.CORS_ALLOWED_ORIGINS).toEqual([
      'http://a.test',
      'http://b.test',
    ])
    expect(config.TRUST_PROXY).toBe(true)
    expect(config.OPEN_METEO_FORECAST_BASE_URL).toBe(
      'https://example.test/forecast',
    )
  })

  it('accepts a single exact HTTPS origin and TRUST_PROXY=true in production', () => {
    const config = parseConfig({
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      TRUST_PROXY: 'true',
    })
    expect(config.NODE_ENV).toBe('production')
    expect(config.CORS_ALLOWED_ORIGINS).toEqual(['https://app.example.com'])
    expect(config.TRUST_PROXY).toBe(true)
  })

  it('accepts exact Cloudflare default hosting origins in production', () => {
    for (const origin of [
      'https://walday.workers.dev',
      'https://walday.waldir04.workers.dev',
      'https://walday.pages.dev',
    ]) {
      const config = parseConfig({
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: origin,
        TRUST_PROXY: 'true',
      })
      expect(config.CORS_ALLOWED_ORIGINS).toEqual([origin])
      expect(config.TRUST_PROXY).toBe(true)
    }
  })

  it('fails fast for invalid NODE_ENV without echoing values', () => {
    try {
      parseConfig({ NODE_ENV: 'staging-secret-value' })
      throw new Error('expected a configuration failure')
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError)
      const message = (error as Error).message
      expect(message).toContain('NODE_ENV')
      expect(message).not.toContain('staging-secret-value')
    }
  })

  it('rejects missing, empty, wildcard, multiple, malformed, and non-HTTPS production origins without echoing values', () => {
    const invalidOrigins: Array<string | undefined> = [
      undefined,
      '',
      '   ',
      '*',
      'https://a.example.com,https://b.example.com',
      'not-a-url',
      'http://app.example.com',
      'ftp://app.example.com',
      'https://user:secret@example.com',
      'https://app.example.com/path',
      'https://app.example.com/?query=secret',
      'https://app.example.com/#secret',
      'https://app.example.com/',
    ]

    for (const origin of invalidOrigins) {
      try {
        parseConfig({
          NODE_ENV: 'production',
          CORS_ALLOWED_ORIGINS: origin,
          TRUST_PROXY: 'true',
        })
        throw new Error(`expected failure for ${String(origin)}`)
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigValidationError)
        const message = (error as Error).message
        expect(message).toContain('CORS_ALLOWED_ORIGINS')
        if (origin && origin !== '*') {
          expect(message).not.toContain(origin)
        }
        expect(message).not.toContain('secret')
      }
    }
  })

  it('rejects localhost, loopback, and preview-labelled origins in production', () => {
    const rejectedHosts = [
      'https://localhost',
      'https://app.localhost',
      'https://127.0.0.1',
      'https://[::1]',
      'https://preview.example.com',
      'https://preview.walday.workers.dev',
      'https://app-preview.example.com',
      'https://preview-app.example.com',
    ]

    for (const origin of rejectedHosts) {
      try {
        parseConfig({
          NODE_ENV: 'production',
          CORS_ALLOWED_ORIGINS: origin,
          TRUST_PROXY: 'true',
        })
        throw new Error(`expected failure for ${origin}`)
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigValidationError)
        const message = (error as Error).message
        expect(message).toContain('CORS_ALLOWED_ORIGINS')
        expect(message).not.toContain(origin)
      }
    }
  })

  it('requires TRUST_PROXY=true in production without echoing values', () => {
    for (const source of [
      {
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      },
      {
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: 'https://app.example.com',
        TRUST_PROXY: 'false',
      },
    ]) {
      try {
        parseConfig(source)
        throw new Error('expected a configuration failure')
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigValidationError)
        const message = (error as Error).message
        expect(message).toContain('TRUST_PROXY')
        expect(message).not.toContain('false')
      }
    }
  })

  it('fails fast for malformed URLs and numbers without leaking secrets', () => {
    try {
      parseConfig({
        OPEN_METEO_FORECAST_BASE_URL: 'not-a-url',
        PORT: 'abc',
      })
      throw new Error('expected a configuration failure')
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError)
      const message = (error as Error).message
      expect(message).toContain('OPEN_METEO_FORECAST_BASE_URL')
      expect(message).toContain('PORT')
      expect(message).not.toContain('not-a-url')
    }
  })
})
