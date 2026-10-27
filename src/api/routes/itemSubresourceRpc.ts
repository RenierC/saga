/**
 * Production item sub-resource RPC routes.
 *
 * Each route remains independently derived so the web client can consume its
 * declaration without inferring the full application graph.
 */
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { ExternalIdInputSchema } from '@saga/shared/types/api'
import { itemRepository } from '../repositories/itemRepository'
import { cinemetaService } from '../services/cinemetaService'
import { tvMazeService } from '../services/tvMazeService'
import { EnrichService, enrichService } from '../services/enrichService'

export const addExternalIdRoute = new Hono()
  .post('/items/:id/external-ids', zValidator('json', ExternalIdInputSchema, (result, c) => {
    if (!result.success) return c.json({ error: 'Validation failed', details: z.flattenError(result.error) }, 400)
  }), async (c) => {
    const id = c.req.param('id')
    const body = c.req.valid('json')
    const item = await itemRepository.findItemOnly(id)
    if (!item) return c.json({ error: 'Item not found' }, 404)
    if (body.source === 'steam' && item.category !== 'games' || body.source === 'kitsu' && item.category !== 'anime') return c.json({ error: 'Provider identity does not match item category' }, 400)
    await itemRepository.createExternalId({
      itemId: id,
      source: body.source,
      externalId: body.externalId,
      canonicalUrl: body.canonicalUrl || null,
    })
    const ids = await itemRepository.findExternalIdsByItemId(id)
    return c.json({ externalIds: ids }, 201)
  })

export const getExternalIdsRoute = new Hono()
  .get('/items/:id/external-ids', async (c) => {
    const id = c.req.param('id')
    const ids = await itemRepository.findExternalIdsByItemId(id)
    return c.json({ externalIds: ids }, 200)
  })

export const getCoverAlternatesRoute = new Hono()
  .get('/items/:id/cover-alternates', async (c) => {
    const id = c.req.param('id')
    const result = await itemRepository.findById(id)
    if (!result) return c.json({ error: 'Item not found' }, 404)

    const { item } = result
    const alternates: string[] = []

    if (item.category === 'movies') {
      try {
        const data = await cinemetaService.searchByTitle(item.title)
        const seen = new Set<string>([item.coverImage].filter((u): u is string => Boolean(u)))
        for (const r of data) {
          if (r.coverImage && !seen.has(r.coverImage)) {
            seen.add(r.coverImage)
            alternates.push(r.coverImage)
            if (alternates.length >= 5) break
          }
        }
      } catch { /* no-op */ }
    } else if (item.category === 'series') {
      try {
        const results = await tvMazeService.searchByTitle(item.title)
        const seen = new Set<string>([item.coverImage].filter((u): u is string => Boolean(u)))
        for (const r of results) {
          if (r.coverImage && !seen.has(r.coverImage)) {
            seen.add(r.coverImage)
            alternates.push(r.coverImage)
            if (alternates.length >= 5) break
          }
        }
      } catch { /* no-op */ }
    }

    return c.json({ alternates }, 200)
  })

export function createEnrichItemRoute(service: EnrichService) {
  return new Hono()
    .post('/items/:id/enrich', async (c) => {
      const id = c.req.param('id')
      const result = await service.enrichItem(id)
      if (result.error === 'Item not found') return c.json(result, 404)
      if (result.error) return c.json(result, 500)
      return c.json(result, 200)
    })
}

export const enrichItemRoute = createEnrichItemRoute(enrichService)

export type AddExternalIdRoute = typeof addExternalIdRoute
export type GetExternalIdsRoute = typeof getExternalIdsRoute
export type GetCoverAlternatesRoute = typeof getCoverAlternatesRoute
export type EnrichItemRoute = typeof enrichItemRoute
