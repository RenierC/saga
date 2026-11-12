import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { ItemIdParamSchema, TrackingCommandSchema } from '@saga/shared/types/api'
import { TrackingCategoryError, TrackingConflictError, TrackingNotFoundError } from '../repositories/trackingRepository'
import { trackingService } from '../services/trackingService'

const validationError = (error: unknown) => ({ error: 'Validation failed', details: error })

export const trackingRoute = new Hono()
  .get('/items/:id/tracking', zValidator('param', ItemIdParamSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async c => {
    try { return c.json(trackingService.get(c.req.valid('param').id), 200) }
    catch (error) {
      if (error instanceof TrackingNotFoundError) return c.json({ error: error.message }, 404)
      if (error instanceof TrackingCategoryError) return c.json({ error: error.message }, 400)
      throw error
    }
  })
  .post('/items/:id/tracking', zValidator('param', ItemIdParamSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), zValidator('json', TrackingCommandSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async c => {
    try { return c.json(trackingService.execute(c.req.valid('param').id, c.req.valid('json')), 200) }
    catch (error) {
      if (error instanceof TrackingNotFoundError) return c.json({ error: error.message }, 404)
      if (error instanceof TrackingCategoryError) return c.json({ error: error.message }, 400)
      if (error instanceof TrackingConflictError) return c.json({ error: error.message }, 409)
      throw error
    }
  })

export type TrackingRoute = typeof trackingRoute
