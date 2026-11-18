/**
 * Production category-detail RPC routes.
 *
 * Seven independent, route-local Hono values using Zod 4 and published
 * @hono/zod-validator. Each remains independently derived so the web client
 * can consume its declaration without inferring the full application graph.
 */
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import {
  AnimeDetailsSchema,
  BookDetailsSchema,
  GameDetailsSchema,
  ItemIdParamSchema,
  MovieDetailsSchema,
  SeriesDetailsSchema,
} from '@saga/shared/types'
import { itemRepository } from '../repositories/itemRepository'

const validationError = (error: unknown) => ({ error: 'Validation failed', details: error })

// ─── Movie details ────────────────────────────────────────────────────────────

export const movieDetailsRoute = new Hono()
  .post(
    '/items/:id/movie-details',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', MovieDetailsSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findById(id)
      if (!item) return c.json({ error: 'Item not found' }, 404)

      const updates = {
        ...(body.runtime !== undefined ? { runtime: body.runtime } : {}),
        ...(body.director !== undefined ? { director: body.director } : {}),
        ...(body.year !== undefined ? { year: body.year } : {}),
        ...(body.plot !== undefined ? { plot: body.plot } : {}),
        ...(body.genres !== undefined ? { genres: JSON.stringify(body.genres), genresChecked: true } : {}),
        ...(body.imdbRating !== undefined ? { imdbRating: body.imdbRating } : {}),
      }
      if (Object.keys(updates).length > 0) await itemRepository.patchDetail('movies', id, updates)
      const details = await itemRepository.getDetail('movies', id)
      return c.json({ details }, 201)
    },
  )

// ─── Book details ─────────────────────────────────────────────────────────────

export const bookDetailsRoute = new Hono()
  .post(
    '/items/:id/book-details',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', BookDetailsSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findById(id)
      if (!item) return c.json({ error: 'Item not found' }, 404)

      await itemRepository.patchDetail('books', id, {
        ...body,
        ...(body.genres !== undefined ? { genres: JSON.stringify(body.genres) } : {}),
      })
      const details = await itemRepository.getDetail('books', id)
      return c.json({ details }, 201)
    },
  )

// ─── Series details ───────────────────────────────────────────────────────────

export const seriesDetailsRoute = new Hono()
  .post(
    '/items/:id/series-details',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', SeriesDetailsSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findById(id)
      if (!item) return c.json({ error: 'Item not found' }, 404)

      if (Object.keys(body).length > 0) {
        await itemRepository.patchDetail('series', id, {
          ...body,
          ...(body.genres !== undefined ? { genres: JSON.stringify(body.genres), genresChecked: true } : {}),
        })
      }
      const details = await itemRepository.getDetail('series', id)
      return c.json({ details }, 201)
    },
  )

// ─── Anime details ────────────────────────────────────────────────────────────

export const animeDetailsRoute = new Hono()
  .post(
    '/items/:id/anime-details',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', AnimeDetailsSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findById(id)
      if (!item) return c.json({ error: 'Item not found' }, 404)

      const updates = {
        ...(body.studio !== undefined ? { studio: body.studio } : {}),
        ...(body.animeType !== undefined ? { animeType: body.animeType } : {}),
        ...(body.totalEpisodes !== undefined ? { totalEpisodes: body.totalEpisodes } : {}),
        ...(body.sourceMaterial !== undefined ? { sourceMaterial: body.sourceMaterial } : {}),
        ...(body.airingStatus !== undefined ? { airingStatus: body.airingStatus } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.genres !== undefined ? { genres: JSON.stringify(body.genres) } : {}),
      }
      if (Object.keys(updates).length > 0) await itemRepository.patchDetail('anime', id, updates)
      const details = await itemRepository.getDetail('anime', id)
      return c.json({ details }, 201)
    },
  )

// ─── Game details ─────────────────────────────────────────────────────────────

export const gameDetailsRoute = new Hono()
  .post(
    '/items/:id/game-details',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', GameDetailsSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findById(id)
      if (!item) return c.json({ error: 'Item not found' }, 404)

      const updates = {
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.genres !== undefined ? { genres: JSON.stringify(body.genres), genresChecked: true } : {}),
        ...(body.platform !== undefined ? { platform: body.platform } : {}),
        ...(body.completionStatus !== undefined ? { completionStatus: body.completionStatus } : {}),
        ...(body.achievementsUrl !== undefined ? { achievementsUrl: body.achievementsUrl } : {}),
      }
      const details = await itemRepository.patchDetail('games', id, updates)
      return c.json({ details }, 201)
    },
  )

// ─── Patch anime details ───────────────────────────────────────────────────────

export const patchAnimeDetailsRoute = new Hono()
  .patch(
    '/items/:id/anime-details',
    zValidator('param', ItemIdParamSchema, (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    zValidator('json', AnimeDetailsSchema.partial(), (result, c) => {
      if (!result.success) return c.json(validationError(z.flattenError(result.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      const body = c.req.valid('json')

      const item = await itemRepository.findItemOnly(id)
      if (!item) return c.json({ error: 'Item not found' }, 404)

      const details = body.totalEpisodes !== undefined
        ? await itemRepository.patchDetail('anime', id, { totalEpisodes: body.totalEpisodes })
        : await itemRepository.getDetail('anime', id)
      return c.json({ details }, 200)
    },
  )

// ─── Route types (for sagaApi.ts and declaration emission) ────────────────────

export type MovieDetailsRoute = typeof movieDetailsRoute
export type BookDetailsRoute = typeof bookDetailsRoute
export type SeriesDetailsRoute = typeof seriesDetailsRoute
export type AnimeDetailsRoute = typeof animeDetailsRoute
export type GameDetailsRoute = typeof gameDetailsRoute
export type PatchAnimeDetailsRoute = typeof patchAnimeDetailsRoute
