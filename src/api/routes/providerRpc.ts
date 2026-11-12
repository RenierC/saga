/**
 * Production external-provider proxy routes.
 *
 * Five independent, route-local Hono values using Zod 4 and published
 * @hono/zod-validator. Mounted imperatively into the production API with their
 * exact paths, status codes, and response shapes preserved.
 *
 * Runtime validation layers (outer → inner):
 *   1. Zod query/param validators (request trust boundary)
 *   2. Response-shape Zod parsers (untrusted external provider JSON)
 *   3. Error re-thrown as structured HTTP responses

 * All routes are read-only (GET only).
 */
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { steamStoreService } from '../services/steamStoreService'
import { TvMazeService } from '../services/tvMazeService'

// ─── Query / param schemas ─────────────────────────────────────────────────────

const TvMazeEpisodesParamSchema = z.object({
  id: z.string().min(1),
})

const TvMazeSearchQuerySchema = z.object({
  q: z.string().min(1, 'q is required'),
})

const TvMazeSearchEpisodesQuerySchema = z.object({
  q: z.string().min(1, 'q is required'),
})

const SteamAppIdParamSchema = z.object({
  appId: z.string().regex(/^[1-9]\d{0,9}$/),
})

// ─── Response schemas (validate untrusted external provider JSON) ──────────────

const TvMazeEpisodeSchema = z.object({
  id: z.number(),
  name: z.string(),
  season: z.number(),
  number: z.number(),
  airdate: z.string().nullable(),
})

// ─── Helpers ─────────────────────────────────────────────────────────────────

const valError = (e: unknown) => ({ error: 'Validation failed', details: e })

// ─── Route 2: TVMaze show episodes ───────────────────────────────────────────

export function createTvMazeEpisodesRoute(fetchProvider?: typeof fetch) {
  return new Hono()
  .get(
    '/tvmaze/shows/:id/episodes',
    zValidator('param', TvMazeEpisodesParamSchema, (r, c) => {
      if (!r.success) return c.json(valError(z.flattenError(r.error)), 400)
    }),
    async (c) => {
      const { id } = c.req.valid('param')
      let res: Response
      try {
        res = await (fetchProvider ?? fetch)(`https://api.tvmaze.com/shows/${id}/episodes`)
      } catch {
        return c.json({ error: 'TVMaze episodes lookup failed' }, 502)
      }
      if (!res.ok) return c.json({ error: 'TVMaze episodes lookup failed' }, 502)
      let data: unknown
      try {
        data = await res.json()
      } catch {
        return c.json({ error: 'TVMaze episodes response validation failed' }, 502)
      }

      const parsed = z.array(TvMazeEpisodeSchema).safeParse(data)
      if (!parsed.success) {
        return c.json({ error: 'TVMaze episodes response validation failed' }, 502)
      }

      const episodes = parsed.data.map(ep => ({
        id: ep.id,
        name: ep.name,
        season: ep.season,
        number: ep.number,
        airdate: ep.airdate || null,
      }))
      return c.json({ episodes }, 200)
    },
  )
}

export const tvMazeEpisodesRoute = createTvMazeEpisodesRoute()

export function createTvMazeSeasonsRoute(fetchProvider?: typeof fetch) {
  const service = new TvMazeService(fetchProvider)
  return new Hono().get('/tvmaze/shows/:id/seasons', zValidator('param', TvMazeEpisodesParamSchema, (r, c) => {
    if (!r.success) return c.json(valError(z.flattenError(r.error)), 400)
  }), async c => {
    try { return c.json({ seasons: await service.seasons(c.req.valid('param').id) }, 200) }
    catch { return c.json({ error: 'TVMaze season lookup failed' }, 502) }
  })
}
export const tvMazeSeasonsRoute = createTvMazeSeasonsRoute()
export type TvMazeSeasonsRoute = typeof tvMazeSeasonsRoute

// ─── Route 3: TVMaze show search ──────────────────────────────────────────────

export const tvMazeSearchRoute = new Hono()
  .get(
    '/tvmaze/search',
    zValidator('query', TvMazeSearchQuerySchema, (r, c) => {
      if (!r.success) return c.json(valError(z.flattenError(r.error)), 400)
    }),
    async (c) => {
      const { q } = c.req.valid('query')
      let res: Response
      try {
        res = await fetch(`https://api.tvmaze.com/search/shows?${new URLSearchParams({ q })}`)
      } catch {
        return c.json({ error: 'TVMaze search failed' }, 502)
      }
      if (!res.ok) return c.json({ error: 'TVMaze search failed' }, 502)
      let data: unknown
      try {
        data = await res.json()
      } catch {
        return c.json({ error: 'TVMaze search response validation failed' }, 502)
      }

      // { show: { id, name, premiered, url, image?, network?, webChannel?, status?, rating?, officialSite? } }[]
      const parsed = z.array(z.object({
        show: z.object({
          id: z.number(),
          name: z.string(),
          premiered: z.string().nullable(),
          url: z.string(),
          image: z.object({ original: z.string(), medium: z.string() }).partial().optional(),
          network: z.object({ name: z.string() }).nullable().optional(),
          webChannel: z.object({ name: z.string() }).nullable().optional(),
          status: z.string().optional(),
          rating: z.object({ average: z.number().nullable() }).nullable().optional(),
          officialSite: z.string().nullable().optional(),
        }),
      })).safeParse(data)
      if (!parsed.success) {
        return c.json({ error: 'TVMaze search response validation failed' }, 502)
      }

      const shows = parsed.data.slice(0, 5).map(row => {
        const show = row.show
        return {
          tvmazeId: String(show.id),
          title: show.name,
          year: show.premiered ? Number(String(show.premiered).slice(0, 4)) || null : null,
          coverImage: show.image?.original || show.image?.medium || null,
          network: show.network?.name || show.webChannel?.name || null,
          showStatus: show.status || null,
          officialSite: show.officialSite || show.url || null,
          tvmazeRating: show.rating?.average || null,
        }
      })
      return c.json({ shows }, 200)
    },
  )

// ─── Route 4: TVMaze episode search ───────────────────────────────────────────

export const tvMazeSearchEpisodesRoute = new Hono()
  .get(
    '/tvmaze/search-episodes',
    zValidator('query', TvMazeSearchEpisodesQuerySchema, (r, c) => {
      if (!r.success) return c.json(valError(z.flattenError(r.error)), 400)
    }),
    async (c) => {
      const { q } = c.req.valid('query')

      const searchRes = await fetch(`https://api.tvmaze.com/search/shows?${new URLSearchParams({ q })}`)
      if (!searchRes.ok) return c.json({ error: 'TVMaze search failed' }, 502)
      const searchData: unknown = await searchRes.json().catch(() => null)

      const searchParsed = z.array(z.object({
        show: z.object({ id: z.number(), name: z.string() }),
      })).safeParse(searchData)
      if (!searchParsed.success || searchParsed.data.length === 0) {
        return c.json({ error: 'Show not found on TVMaze' }, 404)
      }

      const queryLower = q.toLowerCase().replace(/[^a-z0-9]/g, ' ')
      const match = searchParsed.data.find(row =>
        row.show.name.toLowerCase().replace(/[^a-z0-9]/g, ' ') === queryLower
      ) ?? searchParsed.data[0]

      const episodesRes = await fetch(`https://api.tvmaze.com/shows/${match.show.id}/episodes`)
      if (!episodesRes.ok) return c.json({ error: 'TVMaze episodes lookup failed' }, 502)
      const episodesData: unknown = await episodesRes.json().catch(() => null)

      const episodesParsed = z.array(TvMazeEpisodeSchema).safeParse(episodesData)
      if (!episodesParsed.success) {
        return c.json({ episodes: [] }, 200)
      }

      const episodes = episodesParsed.data.map(ep => ({
        id: ep.id,
        name: ep.name,
        season: ep.season,
        number: ep.number,
        airdate: ep.airdate || null,
      }))
      return c.json({
        showId: String(match.show.id),
        showName: match.show.name,
        episodes,
      }, 200)
    },
  )

// ─── Route 5: Steam game lookup ───────────────────────────────────────────────

export const steamLookupRoute = new Hono()
  .get(
    '/games/steam/:appId',
    zValidator('param', SteamAppIdParamSchema, (r, c) => {
      if (!r.success) return c.json(valError(z.flattenError(r.error)), 400)
    }),
    async (c) => {
      const { appId } = c.req.valid('param')
      try {
        const game = await steamStoreService.fetchGameById(appId)
        if (!game) return c.json({ error: 'Game not found on Steam' }, 404)
        const genres = game.genres?.map(g => g.description) ?? []
        const platforms = game.platforms
          ? ['windows', 'mac', 'linux'].filter(key => game.platforms?.[key as keyof typeof game.platforms] === true)
          : []
        return c.json({
          name: game.name,
          type: game.type,
          genres,
          requiredAge: game.required_age ?? null,
          description: game.about_the_game ?? game.short_description ?? null,
          headerImage: game.header_image ?? null,
          platforms,
          steamAppId: appId,
        }, 200)
      } catch (error) {
        const message = error instanceof Error ? error.message : ''
        if (message === 'Invalid Steam app ID') return c.json({ error: 'Invalid Steam app ID' }, 400)
        return c.json({ error: 'Steam lookup failed' }, 502)
      }
    },
  )

// ─── Route types ──────────────────────────────────────────────────────────────

export type TvMazeEpisodesRoute = typeof tvMazeEpisodesRoute
export type TvMazeSearchRoute = typeof tvMazeSearchRoute
export type TvMazeSearchEpisodesRoute = typeof tvMazeSearchEpisodesRoute
export type SteamLookupRoute = typeof steamLookupRoute
