import type { Response } from 'express'

export interface HealthController {
  getHealth: (response: Response) => void
}

export function createHealthController(): HealthController {
  return {
    getHealth(response) {
      response.setHeader('Cache-Control', 'no-store')
      response.status(200).json({ status: 'ok' })
    },
  }
}
