import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bootApp,
  jsonResponse,
  readJson,
  type TestApp,
} from './helpers/request.ts'

async function rawGetWithJsonBody(
  baseUrl: string,
  path: string,
  body: string,
): Promise<{ status: number; body: string }> {
  const url = new URL(path, baseUrl)
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
        },
      },
      (res) => {
        let data = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body: data }),
        )
      },
    )
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

let app: TestApp | null = null

afterEach(async () => {
  if (app) await app.close()
  app = null
})

describe('GET /api/health', () => {
  it('returns the fixed health contract without calling external providers', async () => {
    app = await bootApp({
      handler: () => {
        throw new Error('health must not call providers')
      },
    })

    const response = await fetch(`${app.baseUrl}/api/health`)

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/json')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(await readJson<{ status: string }>(response)).toEqual({
      status: 'ok',
    })
    expect(app.fetchImpl.calls).toHaveLength(0)
  })

  it('returns a stable error envelope for unexpected query or body input', async () => {
    app = await bootApp({ handler: () => jsonResponse({}) })

    const queryResponse = await fetch(`${app.baseUrl}/api/health?extra=1`)
    expect(queryResponse.status).toBe(400)
    expect(await readJson(queryResponse)).toEqual({
      error: {
        code: 'HEALTH_REQUEST_INVALID',
        message: 'The health request is invalid.',
      },
    })

    const bodyResponse = await rawGetWithJsonBody(
      app.baseUrl,
      '/api/health',
      JSON.stringify({ extra: true }),
    )
    expect(bodyResponse.status).toBe(400)
    expect(JSON.parse(bodyResponse.body)).toEqual({
      error: {
        code: 'HEALTH_REQUEST_INVALID',
        message: 'The health request is invalid.',
      },
    })
    expect(app.fetchImpl.calls).toHaveLength(0)
  })
})
