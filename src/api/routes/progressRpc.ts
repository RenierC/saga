/**
 * Production progress RPC routes.
 *
 * Three independent, route-local Hono values using Zod 4 and published
 * @hono/zod-validator. Each remains independently derived so the web client
 * can consume its declaration without inferring the full application graph.
 */
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import {
  SeriesProgressInputSchema,
  BookProgressInputSchema,
  AnimeProgressInputSchema,
  GameTrackingInputSchema,
  ItemIdParamSchema,
} from '@saga/shared/types/api'
import { itemRepository, LegacyProgressConflictError } from '../repositories/itemRepository'
import { activityLogRepository } from '../repositories/activityLogRepository'

const validationError = (error: unknown) => ({ error: 'Validation failed', details: error })

// ─── Series progress ──────────────────────────────────────────────────────────

export const seriesProgressRoute = new Hono()
  .post(
    '/items/:id/series-progress',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', SeriesProgressInputSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findItemOnly(id)
      if (!item) return c.json({ error: 'Not found' }, 404)
      if (item.category !== 'series') return c.json({ error: 'Series progress requires a series item' }, 400)

      const series = await itemRepository.getSeriesDetail(id)
      const total = series?.totalEpisodes ?? null

      let progress
      try {
        progress = await itemRepository.upsertProgress('series', id, { season: body.season ?? 1, episode: body.episode ?? 1 })
      } catch (error) {
        if (error instanceof LegacyProgressConflictError) return c.json({ error: error.message }, 409)
        throw error
      }

      await activityLogRepository.logProgress({
        itemId: id,
        category: 'series',
        season: progress?.season ?? 1,
        episode: progress?.episode ?? 1,
        total,
        totalKnown: total !== null,
      })

      return c.json({ progress }, 200)
    },
  )

// ─── Book progress ────────────────────────────────────────────────────────────

export const bookProgressRoute = new Hono()
  .post(
    '/items/:id/book-progress',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', BookProgressInputSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findItemOnly(id)
      if (!item) return c.json({ error: 'Not found' }, 404)
      if (item.category !== 'books') return c.json({ error: 'Book progress requires a book item' }, 400)

      const existing = await itemRepository.getBookProgress(id)
      const bookDetails = await itemRepository.getBookDetail(id)
      const totalPages = body.totalPages === undefined ? existing?.totalPages ?? null : body.totalPages
      const metadataBound = typeof bookDetails?.totalPages === 'number' && bookDetails.totalPages > 0 ? bookDetails.totalPages : null
      const pageBound = totalPages ?? metadataBound
      const currentPage = body.currentPage ?? existing?.currentPage ?? 0
      if (pageBound !== null && currentPage > pageBound) {
        return c.json({ error: `currentPage cannot exceed the known total of ${pageBound}` }, 400)
      }
      const totalChapters = body.totalChapters === undefined ? existing?.totalChapters ?? null : body.totalChapters
      const currentChapter = body.currentChapter === undefined ? existing?.currentChapter ?? null : body.currentChapter

      await itemRepository.upsertProgress('book', id, {
        currentPage,
        totalPages,
        currentChapter,
        totalChapters,
      })

      const progress = await itemRepository.getBookProgress(id)

      await activityLogRepository.logProgress({
        itemId: id,
        category: 'books',
        currentPage: progress?.currentPage ?? 0,
        pagesRead: progress?.currentPage ?? 0,
        totalPages: progress?.totalPages ?? metadataBound,
        total: totalChapters ?? null,
        totalKnown: totalChapters !== null,
      })

      return c.json({ progress }, 200)
    },
  )

// ─── Anime progress ───────────────────────────────────────────────────────────

export const animeProgressRoute = new Hono()
  .post(
    '/items/:id/anime-progress',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', AnimeProgressInputSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findItemOnly(id)
      if (!item) return c.json({ error: 'Not found' }, 404)
      if (item.category !== 'anime') return c.json({ error: 'Anime progress requires an anime item' }, 400)

      const episode = Math.max(1, Number(body.episode ?? 1))
      const now = new Date().toISOString()
      try { await itemRepository.upsertProgress('anime', id, { episode, updatedAt: now }) }
      catch (error) {
        if (error instanceof LegacyProgressConflictError) return c.json({ error: error.message }, 409)
        throw error
      }

      const progress = await itemRepository.getAnimeProgress(id)
      const animeInfo = await itemRepository.getAnimeDetail(id)
      const totalEpisodes = animeInfo?.totalEpisodes ?? null
      const movieFormat = typeof animeInfo?.animeType === 'string' && animeInfo.animeType.trim().toLowerCase() === 'movie'
      if (!movieFormat) await activityLogRepository.logProgress({
          itemId: id,
          category: 'anime',
          episode: progress?.episode ?? 1,
          total: totalEpisodes,
          totalKnown: totalEpisodes !== null,
          source: 'direct',
        })

      return c.json({ progress }, 200)
    },
  )

export const gameTrackingRoute = new Hono()
  .patch(
    '/items/:id/game-tracking',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', GameTrackingInputSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const item = await itemRepository.findItemOnly(id)
      if (!item) return c.json({ error: 'Not found' }, 404)
      if (item.category !== 'games') return c.json({ error: 'Game tracking requires a game item' }, 400)
      const details = await itemRepository.patchGameTracking(id, c.req.valid('json'))
      return c.json({ details }, 200)
    },
  )

// ─── Route types (for sagaApi.ts and declaration emission) ────────────────────

export type SeriesProgressRoute = typeof seriesProgressRoute
export type BookProgressRoute = typeof bookProgressRoute
export type AnimeProgressRoute = typeof animeProgressRoute
export type GameTrackingRoute = typeof gameTrackingRoute
