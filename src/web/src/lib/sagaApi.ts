import {
  hc,
  type InferRequestType,
  type InferResponseType,
} from 'hono/client'
import type {
  ActivityOverviewRoute,
  AnimeDetailsRoute,
  BookDetailsRoute,
  CreateItemRoute,
  DeleteItemRoute,
  GameDetailsRoute,
  GetItemRoute,
  GetTagsRoute,
  ListItemsRoute,
  MovieDetailsRoute,
  PatchAnimeDetailsRoute,
  SeriesDetailsRoute,
  UpdateItemRoute,
  AddExternalIdRoute,
  EnrichItemRoute,
  GetCoverAlternatesRoute,
  GetExternalIdsRoute,
  SeriesProgressRoute,
  BookProgressRoute,
  AnimeProgressRoute,
  GameTrackingRoute,
  TrackingRoute,
  TvMazeEpisodesRoute,
  TvMazeSeasonsRoute,
  TvMazeSearchRoute,
  TvMazeSearchEpisodesRoute,
  SteamLookupRoute,
  SearchRoute,
  ResolveRoute,
} from '@saga/api'
import type { Category } from '@saga/shared/types'

function createRpcClients(clientBase: string) {
  const activityOverviewClient = hc<ActivityOverviewRoute>(clientBase)
  const listClient = hc<ListItemsRoute>(clientBase)
  const getClient = hc<GetItemRoute>(clientBase)
  const createClient = hc<CreateItemRoute>(clientBase)
  const updateClient = hc<UpdateItemRoute>(clientBase)
  const deleteClient = hc<DeleteItemRoute>(clientBase)
  const tagsClient = hc<GetTagsRoute>(clientBase)
  const addExternalIdClient = hc<AddExternalIdRoute>(clientBase)
  const getExternalIdsClient = hc<GetExternalIdsRoute>(clientBase)
  const coverAlternatesClient = hc<GetCoverAlternatesRoute>(clientBase)
  const enrichClient = hc<EnrichItemRoute>(clientBase)
  const seriesProgressClient = hc<SeriesProgressRoute>(clientBase)
  const bookProgressClient = hc<BookProgressRoute>(clientBase)
  const animeProgressClient = hc<AnimeProgressRoute>(clientBase)
  const gameTrackingClient = hc<GameTrackingRoute>(clientBase)
  const trackingClient = hc<TrackingRoute>(clientBase)
  const movieDetailsClient = hc<MovieDetailsRoute>(clientBase)
  const bookDetailsClient = hc<BookDetailsRoute>(clientBase)
  const seriesDetailsClient = hc<SeriesDetailsRoute>(clientBase)
  const animeDetailsClient = hc<AnimeDetailsRoute>(clientBase)
  const gameDetailsClient = hc<GameDetailsRoute>(clientBase)
  const patchAnimeDetailsClient = hc<PatchAnimeDetailsRoute>(clientBase)

  const tvMazeEpisodesClient = hc<TvMazeEpisodesRoute>(clientBase)
  const tvMazeSeasonsClient = hc<TvMazeSeasonsRoute>(clientBase)
  const tvMazeSearchClient = hc<TvMazeSearchRoute>(clientBase)
  const tvMazeSearchEpisodesClient = hc<TvMazeSearchEpisodesRoute>(clientBase)
  const steamLookupClient = hc<SteamLookupRoute>(clientBase)
  const searchClient = hc<SearchRoute>(clientBase)
  const resolveClient = hc<ResolveRoute>(clientBase)

  const getItemEndpoint = getClient.items[':id']
  const updateItemEndpoint = updateClient.items[':id']
  const deleteItemEndpoint = deleteClient.items[':id']
  const addExternalIdEndpoint = addExternalIdClient.items[':id']['external-ids']
  const getExternalIdsEndpoint = getExternalIdsClient.items[':id']['external-ids']
  const coverAlternatesEndpoint = coverAlternatesClient.items[':id']['cover-alternates']
  const enrichEndpoint = enrichClient.items[':id'].enrich
  const seriesProgressEndpoint = seriesProgressClient.items[':id']['series-progress']
  const bookProgressEndpoint = bookProgressClient.items[':id']['book-progress']
  const animeProgressEndpoint = animeProgressClient.items[':id']['anime-progress']
  const gameTrackingEndpoint = gameTrackingClient.items[':id']['game-tracking']
  const trackingEndpoint = trackingClient.items[':id'].tracking
  const movieDetailsEndpoint = movieDetailsClient.items[':id']['movie-details']
  const bookDetailsEndpoint = bookDetailsClient.items[':id']['book-details']
  const seriesDetailsEndpoint = seriesDetailsClient.items[':id']['series-details']
  const animeDetailsEndpoint = animeDetailsClient.items[':id']['anime-details']
  const gameDetailsEndpoint = gameDetailsClient.items[':id']['game-details']
  const patchAnimeDetailsEndpoint = patchAnimeDetailsClient.items[':id']['anime-details']

  return {
    activityOverviewClient, listClient, getItemEndpoint, createClient, updateItemEndpoint, deleteItemEndpoint,
    tagsClient, addExternalIdEndpoint, getExternalIdsEndpoint, coverAlternatesEndpoint,
    enrichEndpoint, seriesProgressEndpoint, bookProgressEndpoint, animeProgressEndpoint, gameTrackingEndpoint, trackingEndpoint,
    movieDetailsEndpoint, bookDetailsEndpoint, seriesDetailsEndpoint, animeDetailsEndpoint, gameDetailsEndpoint,
    patchAnimeDetailsEndpoint, tvMazeEpisodesClient, tvMazeSeasonsClient, tvMazeSearchClient,
    tvMazeSearchEpisodesClient, steamLookupClient, searchClient, resolveClient,
  }
}

const {
  activityOverviewClient, listClient, getItemEndpoint, createClient, updateItemEndpoint, deleteItemEndpoint,
  tagsClient, addExternalIdEndpoint, getExternalIdsEndpoint, coverAlternatesEndpoint,
  enrichEndpoint, seriesProgressEndpoint, bookProgressEndpoint, animeProgressEndpoint, gameTrackingEndpoint,
  trackingEndpoint,
  movieDetailsEndpoint, bookDetailsEndpoint, seriesDetailsEndpoint, animeDetailsEndpoint, gameDetailsEndpoint,
  patchAnimeDetailsEndpoint, searchClient, resolveClient,
} = createRpcClients('http://saga-types.invalid/api')

export type ActivityOverviewTransportQuery = NonNullable<InferRequestType<typeof activityOverviewClient.activity.$get>['query']>
export type ActivityOverview = InferResponseType<typeof activityOverviewClient.activity.$get, 200>
const activityOverviewRecordsEndpoint = activityOverviewClient.activity.titles[':id'].records
export type ActivityOverviewRecordsQuery = NonNullable<InferRequestType<typeof activityOverviewRecordsEndpoint.$get>['query']>

type ListRequest = InferRequestType<typeof listClient.items.$get>
type GetRequest = InferRequestType<typeof getItemEndpoint.$get>
type CreateRequest = InferRequestType<typeof createClient.items.$post>
type UpdateRequest = InferRequestType<typeof updateItemEndpoint.$patch>
type DeleteRequest = InferRequestType<typeof deleteItemEndpoint.$delete>
type AddExternalIdTransportRequest = InferRequestType<typeof addExternalIdEndpoint.$post>
type GetExternalIdsRequest = InferRequestType<typeof getExternalIdsEndpoint.$get>
type CoverAlternatesRequest = InferRequestType<typeof coverAlternatesEndpoint.$get>
type EnrichRequest = InferRequestType<typeof enrichEndpoint.$post>
type SeriesProgressReq = InferRequestType<typeof seriesProgressEndpoint.$post>
type BookProgressReq = InferRequestType<typeof bookProgressEndpoint.$post>
type AnimeProgressReq = InferRequestType<typeof animeProgressEndpoint.$post>
export type TrackingCommandRequest = InferRequestType<typeof trackingEndpoint.$post>['json']

export type Item = InferResponseType<typeof listClient.items.$get, 200>['items'][number]
export type ItemDetailResponse = InferResponseType<typeof getItemEndpoint.$get, 200>
export type CreateItemResponse = InferResponseType<typeof createClient.items.$post, 201>
export type UpdateItemResponse = InferResponseType<typeof updateItemEndpoint.$patch, 200>
export type DeleteItemResponse = InferResponseType<typeof deleteItemEndpoint.$delete, 200>
export type GetTagsResponse = InferResponseType<typeof tagsClient.tags.$get, 200>
export type AddExternalIdRequest = AddExternalIdTransportRequest['json']
export type AddExternalIdResponse = InferResponseType<typeof addExternalIdEndpoint.$post, 201>
export type GetExternalIdsResponse = InferResponseType<typeof getExternalIdsEndpoint.$get, 200>
export type CoverAlternatesResponse = InferResponseType<typeof coverAlternatesEndpoint.$get, 200>
export type EnrichItemResponse = InferResponseType<typeof enrichEndpoint.$post, 200>
export type CreateItemRequest = CreateRequest['json']
export type UpdateItemRequest = UpdateRequest['json']
export type DeleteItemRequest = DeleteRequest['param']
export type ItemListQuery = ListRequest['query']
export type SeriesProgressRequest = SeriesProgressReq['json']
export type BookProgressRequest = BookProgressReq['json']
export type AnimeProgressRequest = AnimeProgressReq['json']
export type SeriesProgressResponse = InferResponseType<typeof seriesProgressEndpoint.$post, 200>
export type BookProgressResponse = InferResponseType<typeof bookProgressEndpoint.$post, 200>
export type AnimeProgressResponse = InferResponseType<typeof animeProgressEndpoint.$post, 200>
export type TrackingResponse = InferResponseType<typeof trackingEndpoint.$get, 200>
export type TrackingMutationResponse = InferResponseType<typeof trackingEndpoint.$post, 200>
type GameTrackingReq = InferRequestType<typeof gameTrackingEndpoint.$patch>
export type GameTrackingRequest = GameTrackingReq['json']
export type GameTrackingResponse = InferResponseType<typeof gameTrackingEndpoint.$patch, 200>

type MovieDetailsReq = InferRequestType<typeof movieDetailsEndpoint.$post>
type BookDetailsReq = InferRequestType<typeof bookDetailsEndpoint.$post>
type SeriesDetailsReq = InferRequestType<typeof seriesDetailsEndpoint.$post>
type AnimeDetailsReq = InferRequestType<typeof animeDetailsEndpoint.$post>
type GameDetailsReq = InferRequestType<typeof gameDetailsEndpoint.$post>
type PatchAnimeDetailsReq = InferRequestType<typeof patchAnimeDetailsEndpoint.$patch>

export type MovieDetailsRequest = MovieDetailsReq['json']
export type BookDetailsRequest = BookDetailsReq['json']
export type SeriesDetailsRequest = SeriesDetailsReq['json']
export type AnimeDetailsRequest = AnimeDetailsReq['json']
export type GameDetailsRequest = GameDetailsReq['json']
export type PatchAnimeDetailsRequest = PatchAnimeDetailsReq['json']
export type MovieDetailsResponse = InferResponseType<typeof movieDetailsEndpoint.$post, 201>
export type BookDetailsResponse = InferResponseType<typeof bookDetailsEndpoint.$post, 201>
export type SeriesDetailsResponse = InferResponseType<typeof seriesDetailsEndpoint.$post, 201>
export type AnimeDetailsResponse = InferResponseType<typeof animeDetailsEndpoint.$post, 201>
export type GameDetailsResponse = InferResponseType<typeof gameDetailsEndpoint.$post, 201>
export type PatchAnimeDetailsResponse = InferResponseType<typeof patchAnimeDetailsEndpoint.$patch, 200>

// ─── Wave 6 response types ─────────────────────────────────────────────────────
// SearchResponse and ResolveResponse are honest
// compile-time probes extracted from the route-local Hono contract types
// in itemRpc.ts. Actual response shapes are confirmed by the :memory: API
// contract tests (app.contract.test.ts).
export type SearchResponse = InferResponseType<typeof searchClient.search.$get, 200>
export type ResolveResponse = InferResponseType<typeof resolveClient.resolve.$get, 200>

// Type-only transport declarations above use an inert origin. Runtime callers
// must obtain a client from createSagaApi and a LibraryRuntime.
function createApiWithBase(apiBase: string) {
  const {
    activityOverviewClient, listClient, getItemEndpoint, createClient, updateItemEndpoint, deleteItemEndpoint,
    tagsClient, addExternalIdEndpoint, getExternalIdsEndpoint, coverAlternatesEndpoint,
    enrichEndpoint, seriesProgressEndpoint, bookProgressEndpoint, animeProgressEndpoint,
    gameTrackingEndpoint, trackingEndpoint,
    movieDetailsEndpoint, bookDetailsEndpoint, seriesDetailsEndpoint, animeDetailsEndpoint, gameDetailsEndpoint,
    patchAnimeDetailsEndpoint, tvMazeEpisodesClient, tvMazeSeasonsClient, tvMazeSearchClient,
    tvMazeSearchEpisodesClient, steamLookupClient, searchClient, resolveClient,
  } = createRpcClients(`${window.location.origin}${apiBase}`)

  function unexpectedStatus(status: number): Error {
    return new Error(`HTTP ${status}`)
  }

  async function getActivityOverview(query: ActivityOverviewTransportQuery) {
    const response = await activityOverviewClient.activity.$get({ query })
    if (response.status !== 200) throw unexpectedStatus(response.status)
    return response.json()
  }

  async function getActivityOverviewRecords(id: string, query: ActivityOverviewRecordsQuery) {
    const response = await activityOverviewClient.activity.titles[':id'].records.$get({ param: { id }, query })
    if (response.status !== 200) throw unexpectedStatus(response.status)
    return response.json()
  }

  async function listItems(query: ListRequest['query'] = {}) {
    const response = await listClient.items.$get({ query })
    if (response.status !== 200) throw unexpectedStatus(response.status)
    return response.json()
  }

async function getItem(id: GetRequest['param']['id']) {
  const response = await getItemEndpoint.$get({ param: { id } })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function createItem(input: CreateItemRequest, submissionToken?: string) {
  const response = await createClient.items.$post({
    json: input,
    header: submissionToken ? { 'idempotency-key': submissionToken } : {},
  })
  if (response.status !== 201) throw unexpectedStatus(response.status)
  return response.json()
}

async function updateItem(id: UpdateRequest['param']['id'], input: UpdateItemRequest) {
  const response = await updateItemEndpoint.$patch({ param: { id }, json: input })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function deleteItem(id: DeleteRequest['param']['id']) {
  const response = await deleteItemEndpoint.$delete({ param: { id } })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function getTags() {
  const response = await tagsClient.tags.$get()
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function addExternalId(id: AddExternalIdTransportRequest['param']['id'], input: AddExternalIdRequest) {
  const response = await addExternalIdEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 201) throw unexpectedStatus(response.status)
  return response.json()
}

async function getExternalIds(id: GetExternalIdsRequest['param']['id']) {
  const response = await getExternalIdsEndpoint.$get({ param: { id } })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function getCoverAlternates(id: CoverAlternatesRequest['param']['id']) {
  const response = await coverAlternatesEndpoint.$get({ param: { id } })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function enrichItem(id: EnrichRequest['param']['id']) {
  const response = await enrichEndpoint.$post({ param: { id } })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function updateSeriesProgress(
  id: string,
  input: SeriesProgressRequest,
) {
  const response = await seriesProgressEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function updateBookProgress(
  id: string,
  input: BookProgressRequest,
) {
  const response = await bookProgressEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function updateAnimeProgress(
  id: string,
  input: AnimeProgressRequest,
) {
  const response = await animeProgressEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function updateGameTracking(id: string, input: GameTrackingRequest) {
  const response = await gameTrackingEndpoint.$patch({ param: { id }, json: input })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function getTracking(id: string): Promise<TrackingResponse> {
  const response = await trackingEndpoint.$get({ param: { id } })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function executeTrackingCommand(id: string, input: TrackingCommandRequest): Promise<TrackingMutationResponse> {
  const response = await trackingEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 200) {
    if (response.status === 409) {
      const body = await response.json()
      throw new Error('error' in body ? body.error : 'Tracking changed; refresh and retry')
    }
    throw unexpectedStatus(response.status)
  }
  return response.json()
}

async function saveMovieDetails(id: string, input: MovieDetailsRequest) {
  const response = await movieDetailsEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 201) throw unexpectedStatus(response.status)
  return response.json()
}

async function saveBookDetails(id: string, input: BookDetailsRequest) {
  const response = await bookDetailsEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 201) throw unexpectedStatus(response.status)
  return response.json()
}

async function saveSeriesDetails(id: string, input: SeriesDetailsRequest) {
  const response = await seriesDetailsEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 201) throw unexpectedStatus(response.status)
  return response.json()
}

async function saveAnimeDetails(id: string, input: AnimeDetailsRequest) {
  const response = await animeDetailsEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 201) throw unexpectedStatus(response.status)
  return response.json()
}

async function saveGameDetails(id: string, input: GameDetailsRequest) {
  const response = await gameDetailsEndpoint.$post({ param: { id }, json: input })
  if (response.status !== 201) throw unexpectedStatus(response.status)
  return response.json()
}

async function patchAnimeDetails(id: string, input: PatchAnimeDetailsRequest) {
  const response = await patchAnimeDetailsEndpoint.$patch({ param: { id }, json: input })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

// ─── External provider transports ────────────────────────────────────────────

async function tvMazeEpisodes(showId: string) {
  const response = await tvMazeEpisodesClient.tvmaze.shows[':id'].episodes.$get({
    param: { id: showId },
  })
  if (response.status === 400) {
    const body = await response.json()
    throw new Error('error' in body ? body.error : 'Validation failed')
  }
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function tvMazeSeasons(showId: string) {
  const response = await tvMazeSeasonsClient.tvmaze.shows[':id'].seasons.$get({ param: { id: showId } })
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function tvMazeSearch(q: string) {
  const response = await tvMazeSearchClient.tvmaze.search.$get({ query: { q } })
  if (response.status === 400) {
    const body = await response.json()
    throw new Error('error' in body ? body.error : 'Validation failed')
  }
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function tvMazeSearchEpisodes(q: string) {
  const response = await tvMazeSearchEpisodesClient.tvmaze['search-episodes'].$get({
    query: { q },
  })
  if (response.status === 400) {
    const body = await response.json()
    throw new Error('error' in body ? body.error : 'Validation failed')
  }
  if (response.status === 404) {
    const body = await response.json()
    throw new Error('error' in body ? body.error : 'Show not found on TVMaze')
  }
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

async function steamLookup(appId: string) {
  const response = await steamLookupClient.games.steam[':appId'].$get({
    param: { appId },
  })
  if (response.status === 400) {
    const body = await response.json()
    throw new Error('error' in body ? body.error : 'Validation failed')
  }
  if (response.status === 404) return null
  if (response.status !== 200) throw unexpectedStatus(response.status)
  return response.json()
}

// ─── Wave 6: search and resolve transports ───────────────────────────────────

  async function searchItems(query: { q: string; category?: Category; categories?: string }): Promise<SearchResponse> {
    const response = await searchClient.search.$get({ query })
    if (response.status === 400) {
      const body = await response.json()
      throw new Error('error' in body ? body.error : 'Validation failed')
    }
    return response.json()
  }

  async function resolveExternal(query: { q: string; category?: Category }, signal?: AbortSignal): Promise<ResolveResponse> {
    const response = await resolveClient.resolve.$get(
      { query },
      { init: { signal } },
    )
    if (!response.ok) {
      const status: number = response.status
      if (status === 400) {
        const body = await response.json()
        throw new Error('error' in body ? body.error : 'Validation failed')
      }
      throw new Error(`HTTP ${status}`)
    }
    return response.json()
  }

  return {
    apiBase, getActivityOverview, getActivityOverviewRecords, listItems, getItem, createItem, updateItem, deleteItem, getTags,
    addExternalId, getExternalIds, getCoverAlternates, enrichItem,
    updateSeriesProgress, updateBookProgress, updateAnimeProgress, updateGameTracking,
    getTracking, executeTrackingCommand,
    saveMovieDetails, saveBookDetails, saveSeriesDetails, saveAnimeDetails,
    saveGameDetails, patchAnimeDetails,
    tvMazeEpisodes, tvMazeSeasons, tvMazeSearch, tvMazeSearchEpisodes, steamLookup,
    searchItems, resolveExternal,
  }
}

export function createSagaApi(library: 'demo' | 'personal') {
  if (library !== 'demo' && library !== 'personal') {
    throw new Error('Invalid library; expected "demo" or "personal"')
  }
  return createApiWithBase(`/api/libraries/${library}`)
}


