import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { ActivityOverviewQuerySchema, ActivityOverviewTitleParamSchema, ActivityOverviewTitleQuerySchema } from '@saga/shared/types'
import { activityOverviewService } from '../services/activityOverviewService'

export const activityOverviewRoute = new Hono()
  .get('/activity', zValidator('query', ActivityOverviewQuerySchema, (result, c) => {
    if (!result.success) return c.json({ error: 'Invalid Activity overview query' }, 400)
  }), c => c.json(activityOverviewService.overview(c.req.valid('query')), 200))
  .get('/activity/titles/:id/records', zValidator('param', ActivityOverviewTitleParamSchema, (result, c) => {
    if (!result.success) return c.json({ error: 'Invalid title id' }, 400)
  }), zValidator('query', ActivityOverviewTitleQuerySchema, (result, c) => {
    if (!result.success) return c.json({ error: 'Invalid Activity overview query' }, 400)
  }), c => c.json(activityOverviewService.titleRecords(c.req.valid('param').id, c.req.valid('query')), 200))
export const activityOverviewTitleRecordsRoute = activityOverviewRoute
export type ActivityOverviewRoute = typeof activityOverviewRoute
export type ActivityOverviewTitleRecordsRoute = typeof activityOverviewRoute
