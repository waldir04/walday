import { Router } from 'express'
import { z } from 'zod'
import type { HealthController } from '../controllers/healthController.ts'
import { AppError } from '../domain/errors.ts'

export const healthQuerySchema = z.object({}).strict()
export const healthParamsSchema = z.object({}).strict()
export const healthBodySchema = z.object({}).strict()

export function createHealthRouter(controller: HealthController): Router {
  const router = Router()

  router.get('/health', (request, response) => {
    const query = healthQuerySchema.safeParse(request.query)
    const params = healthParamsSchema.safeParse(request.params ?? {})
    const body = healthBodySchema.safeParse(request.body ?? {})

    if (!query.success || !params.success || !body.success) {
      throw new AppError('HEALTH_REQUEST_INVALID')
    }

    controller.getHealth(response)
  })

  return router
}
