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
  ItemIdParamSchema,
} from '@saga/shared/types/api'
import { itemRepository } from '../repositories/itemRepository'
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

      const series = await itemRepository.getSeriesDetail(id)
      const total = series?.totalEpisodes ?? null

      const progress = await itemRepository.upsertProgress('series', id, {
        season: body.season ?? 1,
        episode: body.episode ?? 1,
      })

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

      const existing = await itemRepository.getBookProgress(id)
      const totalPages = body.totalPages ?? existing?.totalPages ?? null
      const totalChapters = body.totalChapters ?? existing?.totalChapters ?? null
      const currentPage = Math.max(
        0,
        Math.min(body.currentPage ?? existing?.currentPage ?? 0, totalPages ?? 999999),
      )
      const currentChapter =
        body.currentChapter == null
          ? existing?.currentChapter ?? null
          : Math.max(0, Math.min(body.currentChapter, totalChapters ?? 999999))

      if (existing) {
        await itemRepository.upsertProgress('book', id, {
          currentPage,
          totalPages: totalPages ?? existing.totalPages,
          currentChapter,
          totalChapters,
        })
      } else {
        if (!totalPages) return c.json({ error: 'totalPages required for new progress' }, 400)
        await itemRepository.upsertProgress('book', id, {
          currentPage,
          totalPages,
          currentChapter,
          totalChapters,
        })
      }

      const progress = await itemRepository.getBookProgress(id)

      await activityLogRepository.logProgress({
        itemId: id,
        category: 'books',
        chapter: progress?.currentChapter ?? 0,
        total: totalChapters ?? null,
        totalKnown: totalChapters !== null,
        pagesRead: progress?.currentPage ?? 0,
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

      const episode = Math.max(1, Number(body.episode ?? 1))
      const now = new Date().toISOString()
      await itemRepository.upsertProgress('anime', id, { episode, updatedAt: now })

      const progress = await itemRepository.getAnimeProgress(id)
      const animeInfo = await itemRepository.getAnimeDetail(id)
      const totalEpisodes = animeInfo?.totalEpisodes ?? null

      await activityLogRepository.logProgress({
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

// ─── Route types (for sagaApi.ts and declaration emission) ────────────────────

export type SeriesProgressRoute = typeof seriesProgressRoute
export type BookProgressRoute = typeof bookProgressRoute
export type AnimeProgressRoute = typeof animeProgressRoute
