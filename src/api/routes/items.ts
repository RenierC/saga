/**
 * Item routes — /api/items, /api/tags
 *
 * NOTE: GET /api/search and GET /api/resolve
 * have been migrated to route-local Hono contracts in itemRpc.ts.
 * This file retains: health, list, get, create, update.
 */
import { Hono } from 'hono'
import { itemRepository } from '../repositories/itemRepository'
import {
  CreateItemSchema,
  UpdateItemSchema,
  Category,
  Status,
} from '@saga/shared/types'

const api = new Hono()

// ─── Routes ───────────────────────────────────────────────────────────────────

// Health check
api.get('/health', (c) => c.json({
  status: 'ok',
  build: Bun.env.SAGA_RELEASE_MARKER ?? 'development',
  ts: new Date().toISOString(),
}))

// All unique tags across all items (for autocomplete)
// Mounted via RPC route: getTagsRoute

// List items
api.get('/items', async (c) => {
  const category = c.req.query('category') as Category | undefined
  const status = c.req.query('status') as Status | undefined

  const allItems = await itemRepository.findAll(category)
  const filtered = status ? allItems.filter(i => i.status === status) : allItems
  return c.json({ items: filtered })
})

// Get single item
api.get('/items/:id', async (c) => {
  const id = c.req.param('id')
  const result = await itemRepository.findById(id)
  if (!result) return c.json({ error: 'Not found' }, 404)

  const extIds = await itemRepository.findExternalIdsByItemId(id)
  return c.json({ item: result.item, details: result.details, externalIds: extIds })
})

// Create item
api.post('/items', async (c) => {
  const body = await c.req.json()
  const parsed = CreateItemSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400)

  const item = await itemRepository.create(parsed.data)
  return c.json({ item }, 201)
})

// Update item
api.patch('/items/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  const parsed = UpdateItemSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400)

  const existing = await itemRepository.findById(id)
  if (!existing) return c.json({ error: 'Not found' }, 404)

  const updated = await itemRepository.update(id, parsed.data)
  return c.json({ item: updated })
})

// Delete item
// Mounted via RPC route: deleteItemRoute

export default api
