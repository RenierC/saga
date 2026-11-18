import { hc, type InferResponseType } from 'hono/client'
import type {
  AddExternalIdRoute, AnimeDetailsRoute, AnimeProgressRoute, BookDetailsRoute, BookProgressRoute,
  CreateItemRoute, DeleteItemRoute, EnrichItemRoute, GameDetailsRoute, GetCoverAlternatesRoute,
  GetExternalIdsRoute, GetItemRoute, GetTagsRoute, ListItemsRoute, MovieDetailsRoute, ResolveRoute,
  SearchRoute, SeriesDetailsRoute, SeriesProgressRoute, TvMazeSeasonsRoute, UpdateItemRoute, ActivityOverviewRoute, ActivityOverviewTitleRecordsRoute,
} from './app'

const base = 'http://localhost:3190/api'
const listClient = hc<ListItemsRoute>(base)
const createClient = hc<CreateItemRoute>(base)
const updateClient = hc<UpdateItemRoute>(base)
const animeProgressClient = hc<AnimeProgressRoute>(base)
const list = listClient.items.$get({ query: { category: 'games', status: 'watchlist' } })
const create = createClient.items.$post({ json: { category: 'anime', title: 'Demo', providerIdentity: { source: 'kitsu', externalId: '42', canonicalUrl: 'https://kitsu.io/anime/42' } }, header: {} })
const update = updateClient.items[':id'].$patch({ param: { id: 'item-1' }, json: { notes: 'local' } })
const animeProgress = animeProgressClient.items[':id']['anime-progress'].$post({ param: { id: 'item-1' }, json: { episode: 3 } })
const get = hc<GetItemRoute>(base).items[':id'].$get({ param: { id: 'item-1' } })
const del = hc<DeleteItemRoute>(base).items[':id'].$delete({ param: { id: 'item-1' } })
const tags = hc<GetTagsRoute>(base).tags.$get()
const external = hc<AddExternalIdRoute>(base).items[':id']['external-ids'].$post({ param: { id: 'item-1' }, json: { source: 'kitsu', externalId: '42', canonicalUrl: null } })
const externalIds = hc<GetExternalIdsRoute>(base).items[':id']['external-ids'].$get({ param: { id: 'item-1' } })
const covers = hc<GetCoverAlternatesRoute>(base).items[':id']['cover-alternates'].$get({ param: { id: 'item-1' } })
const enrich = hc<EnrichItemRoute>(base).items[':id'].enrich.$post({ param: { id: 'item-1' } })
const search = hc<SearchRoute>(base).search.$get({ query: { q: 'Demo', category: 'anime', categories: 'anime,books' } })
const resolve = hc<ResolveRoute>(base).resolve.$get({ query: { q: 'Demo', category: 'anime' } })
const seasons = hc<TvMazeSeasonsRoute>(base).tvmaze.shows[':id'].seasons.$get({ param: { id: '42' } })
type SeasonResponse = InferResponseType<ReturnType<typeof hc<TvMazeSeasonsRoute>>['tvmaze']['shows'][':id']['seasons']['$get'], 200>
const seasonProbe: SeasonResponse = { seasons: [{ season: 1, episodeOrder: null }] }
void [seasons, seasonProbe]
const details = [
  hc<MovieDetailsRoute>(base).items[':id']['movie-details'].$post({ param: { id: 'item-1' }, json: {} }),
  hc<BookDetailsRoute>(base).items[':id']['book-details'].$post({ param: { id: 'item-1' }, json: {} }),
  hc<SeriesDetailsRoute>(base).items[':id']['series-details'].$post({ param: { id: 'item-1' }, json: {} }),
  hc<AnimeDetailsRoute>(base).items[':id']['anime-details'].$post({ param: { id: 'item-1' }, json: {} }),
  hc<GameDetailsRoute>(base).items[':id']['game-details'].$post({ param: { id: 'item-1' }, json: {} }),
  hc<BookProgressRoute>(base).items[':id']['book-progress'].$post({ param: { id: 'item-1' }, json: { currentPage: 1 } }),
  hc<SeriesProgressRoute>(base).items[':id']['series-progress'].$post({ param: { id: 'item-1' }, json: { season: 1, episode: 1 } }),
]
const activityOverview = hc<ActivityOverviewRoute>(base).activity.$get({ query: { offset: '0', limit: '10' } })
const activityOverviewRecords = hc<ActivityOverviewTitleRecordsRoute>(base).activity.titles[':id'].records.$get({ param: { id: 'item-1' }, query: { offset: '0', limit: '25' } })
void [activityOverview, activityOverviewRecords]
export type ListContract = Awaited<typeof list>
type GalleryListItem = InferResponseType<typeof listClient.items.$get, 200>['items'][number]
const galleryProgressProjection: NonNullable<GalleryListItem['galleryProgress']> = {
  category: 'anime', currentEpisode: 3, totalEpisodes: null,
}
void galleryProgressProjection
export type CreateContract = Awaited<typeof create>
export type LocalProgressContract = Awaited<typeof animeProgress>
void [list, create, animeProgress]
// @ts-expect-error Kitsu ID must be provided as a string.
createClient.items.$post({ json: { category: 'anime', title: 'Demo', providerIdentity: { source: 'kitsu', externalId: 42 } } })
// @ts-expect-error progress episode must be numeric.
animeProgressClient.items[':id']['anime-progress'].$post({ param: { id: 'item-1' }, json: { episode: '3' } })
void [update, get, del, tags, external, externalIds, covers, enrich, search, resolve, details]
// @ts-expect-error activityOverview category is constrained to supported media.
hc<ActivityOverviewRoute>(base).activity.$get({ query: { category: 'food' } })
// @ts-expect-error activityOverview pagination uses query strings.
hc<ActivityOverviewRoute>(base).activity.$get({ query: { limit: 10 } })
