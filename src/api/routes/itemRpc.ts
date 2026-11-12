/**
 * Production item RPC routes.
 *
 * Keep these as independent Hono values. Their individual derived types
 * are small enough for the real route graph, unlike a single inferred app type.
 */
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import {
  CreateItemSchema,
  ItemIdParamSchema,
  ItemListQuerySchema,
  UpdateItemSchema,
  SearchQuerySchema,
  ResolveQuerySchema,
} from '@saga/shared/types/api'
import { itemRepository, IdempotencyConflictError, IdempotentItemDeletedError, CompletionBaselineConflictError } from '../repositories/itemRepository'
import { decodeLocalCover, LocalCoverValidationError, MAX_MUTATION_JSON_BYTES } from '../services/localCoverService'
import { searchService } from '../services/searchService'
import { ResolveService, resolveService } from '../services/resolveService'

const validationError = (error: unknown) => ({ error: 'Validation failed', details: error })

export const listItemsRoute = new Hono()
  .get('/items', zValidator('query', ItemListQuerySchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async (c) => {
    const { category, status } = c.req.valid('query')
    const filtered = await itemRepository.findGalleryItems(category, status)
    return c.json({ items: filtered }, 200)
  })

export const getItemRoute = new Hono()
  .get('/items/:id', zValidator('param', ItemIdParamSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async (c) => {
    const { id } = c.req.valid('param')
    const result = await itemRepository.findById(id)
    if (!result) return c.json({ error: 'Not found' }, 404)

    const externalIds = await itemRepository.findExternalIdsByItemId(id)
    return c.json({ item: result.item, details: result.details, externalIds }, 200)
  })

const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().min(1).max(255).refine(value => value.trim().length > 0).optional(),
})

export const createItemRoute = new Hono()
  .post('/items', bodyLimit({ maxSize: MAX_MUTATION_JSON_BYTES }), zValidator('header', idempotencyHeaderSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), zValidator('json', CreateItemSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async (c) => {
    try {
      const localCover = decodeLocalCover(c.req.valid('json').localCover)
      const item = itemRepository.create(c.req.valid('json'), c.req.valid('header')['idempotency-key'], localCover, Bun.env.SAGA_LIBRARY_MODE)
      return c.json({ item }, 201)
    } catch (error) {
      if (error instanceof LocalCoverValidationError) return c.json({ error: error.message }, 400)
      if (error instanceof IdempotencyConflictError) return c.json({ error: error.message }, 409)
      if (error instanceof IdempotentItemDeletedError) return c.json({ error: error.message }, 410)
      throw error
    }
  })

export const updateItemRoute = new Hono()
  .patch('/items/:id', zValidator('param', ItemIdParamSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), bodyLimit({ maxSize: MAX_MUTATION_JSON_BYTES }), zValidator('json', UpdateItemSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async (c) => {
    const { id } = c.req.valid('param')
    try {
      const data = c.req.valid('json')
      const localCover = data.localCover === undefined ? undefined : decodeLocalCover(data.localCover)
      const existing = await itemRepository.findById(id)
      if (!existing) return c.json({ error: 'Not found' }, 404)
      const item = await itemRepository.update(id, data, localCover, Bun.env.SAGA_LIBRARY_MODE)
      return c.json({ item }, 200)
    } catch (error) {
      if (error instanceof LocalCoverValidationError) return c.json({ error: error.message }, 400)
      if (error instanceof CompletionBaselineConflictError) return c.json({ error: error.message }, 409)
      throw error
    }
  })

export const deleteItemRoute = new Hono()
  .delete('/items/:id', zValidator('param', ItemIdParamSchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async (c) => {
    const { id } = c.req.valid('param')
    await itemRepository.delete(id)
    return c.json({ deleted: true }, 200)
  })

export const getTagsRoute = new Hono()
  .get('/tags', async (c) => {
    const tags = await itemRepository.getAllTags()
    return c.json({ tags }, 200)
  })

// ─── Search and resolve ─────────────────────────────────────────────────────

export const searchRoute = new Hono()
  .get('/search', zValidator('query', SearchQuerySchema, (result, c) => {
    if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
  }), async (c) => {
    const { q, category, categories } = c.req.valid('query')
    // Handler trims the query string — absent/blank q already defaults to ''
    if (!q?.trim()) return c.json({ items: [] }, 200)

    const items = await searchService.search(q.trim(), category, categories)
    return c.json({ items }, 200)
  })

export function createResolveRoute(service: ResolveService) {
  return new Hono()
    .get('/resolve', zValidator('query', ResolveQuerySchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }), async (c) => {
      const { q, category } = c.req.valid('query')
      const trimmed = (q ?? '').trim()
      if (!trimmed) return c.json({ results: [], outcomes: [] }, 200)

      if (category) {
        const resolved = await service.resolveByCategoryWithOutcome(trimmed, category)
        return c.json({
          results: resolved.results,
          outcomes: [resolved.outcome],
        }, 200)
      }
      const resolved = await service.resolveAllWithOutcomes(trimmed)
      return c.json(resolved, 200)
    })
}

export const resolveRoute = createResolveRoute(resolveService)

export type ListItemsRoute = typeof listItemsRoute
export type GetItemRoute = typeof getItemRoute
export type CreateItemRoute = typeof createItemRoute
export type UpdateItemRoute = typeof updateItemRoute
export type DeleteItemRoute = typeof deleteItemRoute
export type GetTagsRoute = typeof getTagsRoute
export type SearchRoute = typeof searchRoute
export type ResolveRoute = typeof resolveRoute
