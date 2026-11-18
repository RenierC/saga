import { Hono } from 'hono'
import { cors } from 'hono/cors'
import itemsRouter from './routes/items'
import activityLogRouter from './routes/activityLog'
import {
  createItemRoute,
  deleteItemRoute,
  getItemRoute,
  getTagsRoute,
  listItemsRoute,
  updateItemRoute,
  searchRoute,
  resolveRoute,
  createResolveRoute,
} from './routes/itemRpc'
import {
  addExternalIdRoute,
  enrichItemRoute,
  getCoverAlternatesRoute,
  getExternalIdsRoute,
  createEnrichItemRoute,
} from './routes/itemSubresourceRpc'
import { localCoverRoute } from './routes/localCoverRpc'
import type { ResolveService } from './services/resolveService'
import type { EnrichService } from './services/enrichService'
import {
  animeProgressRoute,
  bookProgressRoute,
  gameTrackingRoute,
  seriesProgressRoute,
} from './routes/progressRpc'
import { trackingRoute } from './routes/trackingRpc'
import { activityOverviewRoute } from './routes/activityOverviewRpc'
export type { ActivityOverviewRoute, ActivityOverviewTitleRecordsRoute } from './routes/activityOverviewRpc'
import {
  animeDetailsRoute,
  bookDetailsRoute,
  gameDetailsRoute,
  movieDetailsRoute,
  patchAnimeDetailsRoute,
  seriesDetailsRoute,
} from './routes/detailsRpc'
import {
  tvMazeEpisodesRoute,
  createTvMazeEpisodesRoute,
  tvMazeSeasonsRoute,
  createTvMazeSeasonsRoute,
  tvMazeSearchRoute,
  tvMazeSearchEpisodesRoute,
  steamLookupRoute,
} from './routes/providerRpc'

export type {
  AnimeDetailsRoute,
  BookDetailsRoute,
  GameDetailsRoute,
  MovieDetailsRoute,
  PatchAnimeDetailsRoute,
  SeriesDetailsRoute,
} from './routes/detailsRpc'

export type {
  AnimeProgressRoute,
  BookProgressRoute,
  GameTrackingRoute,
  SeriesProgressRoute,
} from './routes/progressRpc'
export type { TrackingRoute } from './routes/trackingRpc'

export type {
  CreateItemRoute,
  DeleteItemRoute,
  GetItemRoute,
  GetTagsRoute,
  ListItemsRoute,
  UpdateItemRoute,
  SearchRoute,
  ResolveRoute,
} from './routes/itemRpc'
export type {
  AddExternalIdRoute,
  EnrichItemRoute,
  GetCoverAlternatesRoute,
  GetExternalIdsRoute,
} from './routes/itemSubresourceRpc'
export type {
  TvMazeEpisodesRoute,
  TvMazeSeasonsRoute,
  TvMazeSearchRoute,
  TvMazeSearchEpisodesRoute,
  SteamLookupRoute,
} from './routes/providerRpc'

const api = new Hono()

// These exact route-local values are mounted before the legacy router. The
// legacy router continues to own every unrelated item endpoint.
api.route('/', listItemsRoute)
api.route('/', getItemRoute)
api.route('/', createItemRoute)
api.route('/', updateItemRoute)
api.route('/', localCoverRoute)
api.route('/', deleteItemRoute)
api.route('/', getTagsRoute)
api.route('/', searchRoute)
api.route('/', resolveRoute)
api.route('/', addExternalIdRoute)
api.route('/', getExternalIdsRoute)
api.route('/', getCoverAlternatesRoute)
api.route('/', enrichItemRoute)
api.route('/', seriesProgressRoute)
api.route('/', bookProgressRoute)
api.route('/', animeProgressRoute)
api.route('/', gameTrackingRoute)
api.route('/', trackingRoute)
api.route('/', activityOverviewRoute)
api.route('/', movieDetailsRoute)
api.route('/', bookDetailsRoute)
api.route('/', seriesDetailsRoute)
api.route('/', animeDetailsRoute)
api.route('/', gameDetailsRoute)
api.route('/', patchAnimeDetailsRoute)
api.route('/', tvMazeSearchRoute)
api.route('/', tvMazeSearchEpisodesRoute)
api.route('/', steamLookupRoute)
api.route('/', itemsRouter)
api.route('/activity-log', activityLogRouter)

export interface AppDependencies {
  resolveService?: ResolveService
  enrichService?: EnrichService
  tvMazeEpisodesFetch?: typeof fetch
  allowedOrigins?: readonly string[]
  runtimeChildCapability?: string
}

/** Side-effect-free runtime application construction. Test overrides mount before defaults. */
export function createApp(dependencies: AppDependencies = {}) {
  const allowedOrigins = new Set(dependencies.allowedOrigins ?? (Bun.env.SAGA_WEB_ORIGINS ?? '').split(',').filter(Boolean))
  const app = new Hono().use('*', async (c, next) => {
    if (dependencies.runtimeChildCapability && c.req.header('x-saga-runtime-capability') !== dependencies.runtimeChildCapability) return c.text('Internal library API', 403)
    const host = c.req.header('host') ?? ''
    if (host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return c.text('Forbidden host', 403)
    const origin = c.req.header('origin')
    if (origin && !allowedOrigins.has(origin)) return c.text('Forbidden origin', 403)
    if (c.req.header('sec-fetch-site') === 'cross-site' && !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return c.text('Cross-site mutation denied', 403)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const type = (c.req.header('content-type') ?? '').toLowerCase()
      if (type.startsWith('application/x-www-form-urlencoded') || type.startsWith('multipart/form-data') || type.startsWith('text/plain')) return c.text('Unsupported mutation content type', 415)
    }
    await next()
  }).use('*', cors({ origin: (origin) => origin && allowedOrigins.has(origin) ? origin : null, credentials: false }))
  if (dependencies.resolveService) app.route('/api', createResolveRoute(dependencies.resolveService))
  if (dependencies.enrichService) app.route('/api', createEnrichItemRoute(dependencies.enrichService))
  app.route('/api', dependencies.tvMazeEpisodesFetch ? createTvMazeEpisodesRoute(dependencies.tvMazeEpisodesFetch) : tvMazeEpisodesRoute)
  app.route('/api', dependencies.tvMazeEpisodesFetch ? createTvMazeSeasonsRoute(dependencies.tvMazeEpisodesFetch) : tvMazeSeasonsRoute)
  return app.route('/api', api)
}

export const app = createApp()
