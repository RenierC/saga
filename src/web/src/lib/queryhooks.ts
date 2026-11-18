import { useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  type AnimeProgressRequest,
  type AnimeProgressResponse,
  type AddExternalIdRequest,
  type AnimeDetailsRequest,
  type BookProgressRequest,
  type BookProgressResponse,
  type BookDetailsRequest,
  type CreateItemRequest,
  type GameDetailsRequest,
  type ItemListQuery,
  type MovieDetailsRequest,
  type SearchResponse,
  type SeriesProgressRequest,
  type SeriesProgressResponse,
  type SeriesDetailsRequest,
  type UpdateItemRequest,
  type GameTrackingRequest,
  type GameTrackingResponse,
  type TrackingCommandRequest,
  type TrackingResponse,
  type TrackingMutationResponse,
} from './sagaApi'
import type { Category } from '@saga/shared/types'
import { useSagaApi } from './libraryRuntime'

// ── Types ─────────────────────────────────────────────────────────────────────

export type { Item } from './sagaApi'

// ── Query Keys ────────────────────────────────────────────────────────────────

export const queryKeys = {
  items: (category: NonNullable<ItemListQuery['category']>, status?: ItemListQuery['status']) =>
    ['items', category, status] as const,
  item: (id: string) => ['item', id] as const,
  tracking: (id: string) => ['tracking', id] as const,
  tags: ['tags'] as const,
  search: (q: string, category?: Category, categories?: Category[]) => ['search', q, category, categories?.slice().sort()] as const,
  activityLog: (opts: { itemId?: string; category?: string; eventType?: string; from?: string; to?: string; limit?: number } = {}) =>
    ['activity-log', opts.itemId, opts.category, opts.eventType, opts.from, opts.to, opts.limit] as const,
}

// ── Query Hooks ───────────────────────────────────────────────────────────────

export function useItems(category: NonNullable<ItemListQuery['category']>, status?: ItemListQuery['status']) {
  const api = useSagaApi()
  return useQuery({
    queryKey: queryKeys.items(category, status),
    queryFn: async () => {
      const data = await api.listItems({ category, ...(status ? { status } : {}) })
      return data.items
    },
    staleTime: Infinity,
  })
}

/** Fetch all items across all categories — used for lookups where category is unknown. */
export function useAllItems() {
  const api = useSagaApi()
  return useQuery({
    queryKey: ['items', 'all'],
    queryFn: async () => {
      const data = await api.listItems()
      return data.items
    },
    staleTime: Infinity,
  })
}

export function useItem(id: string | undefined) {
  const api = useSagaApi()
  return useQuery({
    queryKey: queryKeys.item(id ?? ''),
    queryFn: async () => {
      if (!id) return null
      return api.getItem(id)
    },
    enabled: !!id,
    staleTime: Infinity,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
}

export function useTracking(itemId: string | undefined) {
  const api = useSagaApi()
  return useQuery({
    queryKey: queryKeys.tracking(itemId ?? ''),
    queryFn: () => itemId ? api.getTracking(itemId) : Promise.resolve(null),
    enabled: Boolean(itemId),
    staleTime: Infinity,
  })
}

type DistributiveOmit<T, K extends keyof any> = T extends unknown ? Omit<T, K> : never
export type TrackingCommandInput = DistributiveOmit<TrackingCommandRequest, 'expectedRevision'>

/** Serialize deliberate clicks per mounted slice while retaining action IDs across retries. */
export function useTrackingCommand() {
  const api = useSagaApi()
  const qc = useQueryClient()
  const queue = useRef<Promise<void>>(Promise.resolve())
  const contextByVariables = useRef(new WeakMap<object, { api: ReturnType<typeof useSagaApi>; queryClient: ReturnType<typeof useQueryClient> }>())
  const mutation = useMutation<TrackingMutationResponse, Error, TrackingCommandInput & { itemId: string }>({
    retry: false,
    mutationFn: variables => {
      const context = contextByVariables.current.get(variables)
      if (!context) throw new Error('Missing initiating library runtime for tracking mutation')
      const run = async () => {
        const { itemId, ...command } = variables
        const key = queryKeys.tracking(itemId)
        let current = context.queryClient.getQueryData<TrackingResponse>(key)
        if (!current) current = await context.queryClient.fetchQuery<TrackingResponse>({ queryKey: key, queryFn: () => context.api.getTracking(itemId), staleTime: 0 })
        try {
          const result = await context.api.executeTrackingCommand(itemId, { ...command, expectedRevision: current.revision })
          context.queryClient.setQueryData(key, result.projection)
          context.queryClient.invalidateQueries({ queryKey: queryKeys.item(itemId) })
          context.queryClient.invalidateQueries({ queryKey: ['items'] })
          context.queryClient.invalidateQueries({ queryKey: ['activity-log'] })
          return result
        } catch (error) {
          try {
            const fresh = await context.api.getTracking(itemId)
            context.queryClient.setQueryData(key, fresh)
          } catch { /* keep the command identity for an explicit retry */ }
          throw error
        }
      }
      const result = queue.current.then(run, run)
      queue.current = result.then(() => undefined, () => undefined)
      return result
    },
  })
  const bind = (input: TrackingCommandInput & { itemId: string }) => {
    const variables = { ...input }
    contextByVariables.current.set(variables, { api, queryClient: qc })
    return variables
  }
  return {
    ...mutation,
    mutate: (input: TrackingCommandInput & { itemId: string }, options?: Parameters<typeof mutation.mutate>[1]) => mutation.mutate(bind(input), options),
    mutateAsync: (input: TrackingCommandInput & { itemId: string }) => mutation.mutateAsync(bind(input)),
  }
}

export function useTags() {
  const api = useSagaApi()
  return useQuery({
    queryKey: queryKeys.tags,
    queryFn: async () => {
      const data = await api.getTags()
      return data.tags
    },
    staleTime: Infinity,
  })
}

export function useSearch(q: string, category?: Category, categories?: Category[]) {
  const api = useSagaApi()
  return useQuery({
    queryKey: queryKeys.search(q, category, categories),
    queryFn: async () => {
      const data: SearchResponse = await api.searchItems({ q, ...(category ? { category } : {}), ...(categories?.length ? { categories: categories.join(',') } : {}) })
      return data.items
    },
    enabled: q.trim().length > 0,
    staleTime: 10_000,
  })
}

// ── Mutation Hooks ─────────────────────────────────────────────────────────────

export type CreateItemVariables = CreateItemRequest & { submissionToken?: string }

export function useCreateItem() {
  const api = useSagaApi()
  const qc = useQueryClient()
  const contextByVariables = useRef(new WeakMap<object, { api: ReturnType<typeof useSagaApi>; queryClient: ReturnType<typeof useQueryClient> }>())
  const mutation = useMutation({
    mutationFn: (input: CreateItemVariables) => {
      const context = contextByVariables.current.get(input)
      if (!context) throw new Error('Missing initiating library runtime for create mutation')
      const { submissionToken, ...payload } = input
      return context.api.createItem(payload, submissionToken)
    },
    onSuccess: (_data, input) => {
      const queryClient = contextByVariables.current.get(input)?.queryClient
      queryClient?.invalidateQueries({ queryKey: ['items'] })
      queryClient?.invalidateQueries({ queryKey: ['tags'] })
    },
  })
  const bindContext = (input: CreateItemVariables) => {
    const variables = { ...input }
    contextByVariables.current.set(variables, { api, queryClient: qc })
    return variables
  }
  return {
    ...mutation,
    mutate: (input: CreateItemVariables, options?: Parameters<typeof mutation.mutate>[1]) =>
      mutation.mutate(bindContext(input), options),
    mutateAsync: (input: CreateItemVariables) => mutation.mutateAsync(bindContext(input)),
  }
}

export function useUpdateItem() {
  const api = useSagaApi()
  const qc = useQueryClient()
  const contextByVariables = useRef(new WeakMap<object, { api: ReturnType<typeof useSagaApi>; queryClient: ReturnType<typeof useQueryClient> }>())
  const mutation = useMutation({
    mutationFn: (input: UpdateItemRequest & { id: string }) => {
      const context = contextByVariables.current.get(input)
      if (!context) throw new Error('Missing initiating library runtime for update mutation')
      const { id, ...fields } = input
      return context.api.updateItem(id, fields)
    },
    onSuccess: (_data, input) => {
      const context = contextByVariables.current.get(input)
      context?.queryClient.invalidateQueries({ queryKey: ['items'] })
      context?.queryClient.invalidateQueries({ queryKey: ['item', input.id] })
      context?.queryClient.invalidateQueries({ queryKey: ['activity-log'] })
    },
  })
  const bindContext = (input: UpdateItemRequest & { id: string }) => {
    const variables = { ...input }
    contextByVariables.current.set(variables, { api, queryClient: qc })
    return variables
  }
  return {
    ...mutation,
    mutate: (input: UpdateItemRequest & { id: string }, options?: Parameters<typeof mutation.mutate>[1]) =>
      mutation.mutate(bindContext(input), options),
    mutateAsync: (input: UpdateItemRequest & { id: string }) => mutation.mutateAsync(bindContext(input)),
  }
}

export function useAddExternalId() {
  const api = useSagaApi()
  const qc = useQueryClient()
  const contextByVariables = useRef(new WeakMap<object, { api: ReturnType<typeof useSagaApi>; queryClient: ReturnType<typeof useQueryClient> }>())
  const mutation = useMutation({
    mutationFn: (input: { id: string } & AddExternalIdRequest) => {
      const context = contextByVariables.current.get(input)
      if (!context) throw new Error('Missing initiating library runtime for external ID mutation')
      const { id, ...fields } = input
      return context.api.addExternalId(id, fields)
    },
    onSuccess: (_data, input) => {
      const queryClient = contextByVariables.current.get(input)?.queryClient
      queryClient?.invalidateQueries({ queryKey: ['items'] })
      queryClient?.invalidateQueries({ queryKey: queryKeys.item(input.id) })
    },
  })
  const bindContext = (input: { id: string } & AddExternalIdRequest) => {
    const variables = { ...input }
    contextByVariables.current.set(variables, { api, queryClient: qc })
    return variables
  }
  return {
    ...mutation,
    mutate: (input: { id: string } & AddExternalIdRequest, options?: Parameters<typeof mutation.mutate>[1]) =>
      mutation.mutate(bindContext(input), options),
    mutateAsync: (input: { id: string } & AddExternalIdRequest) => mutation.mutateAsync(bindContext(input)),
  }
}

/** Enrich one existing item using the library runtime captured at invocation. */
export function useEnrichItem(options?: { retry?: boolean }) {
  const api = useSagaApi()
  const qc = useQueryClient()
  const contextByVariables = useRef(new WeakMap<object, { api: ReturnType<typeof useSagaApi>; queryClient: ReturnType<typeof useQueryClient> }>())
  const mutation = useMutation({
    ...(options?.retry === undefined ? {} : { retry: options.retry }),
    mutationFn: (input: { id: string }) => {
      const context = contextByVariables.current.get(input)
      if (!context) throw new Error('Missing initiating library runtime for enrich mutation')
      return context.api.enrichItem(input.id)
    },
    onSuccess: (result, input) => {
      if (result.enriched === true && result.details && Object.keys(result.details).length > 0) {
        contextByVariables.current.get(input)?.queryClient.invalidateQueries({ queryKey: queryKeys.item(input.id) })
        contextByVariables.current.get(input)?.queryClient.invalidateQueries({ queryKey: ['items', 'activityOverview'] })
      }
    },
  })
  const bindContext = (input: { id: string }) => {
    const variables = { ...input }
    contextByVariables.current.set(variables, { api, queryClient: qc })
    return variables
  }
  return {
    ...mutation,
    mutate: (input: { id: string }, options?: Parameters<typeof mutation.mutate>[1]) => mutation.mutate(bindContext(input), options),
    mutateAsync: (input: { id: string }) => mutation.mutateAsync(bindContext(input)),
  }
}

export type SaveDetailsVariables =
  | { itemId: string; category: 'movies'; details: MovieDetailsRequest }
  | { itemId: string; category: 'books'; details: BookDetailsRequest }
  | { itemId: string; category: 'series'; details: SeriesDetailsRequest }
  | { itemId: string; category: 'anime'; details: AnimeDetailsRequest }
  | { itemId: string; category: 'games'; details: GameDetailsRequest }

export function useSaveDetails() {
  const api = useSagaApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: SaveDetailsVariables) => {
      switch (vars.category) {
        case 'movies': return api.saveMovieDetails(vars.itemId, vars.details)
        case 'books': return api.saveBookDetails(vars.itemId, vars.details)
        case 'series': return api.saveSeriesDetails(vars.itemId, vars.details)
        case 'anime': return api.saveAnimeDetails(vars.itemId, vars.details)
        case 'games': return api.saveGameDetails(vars.itemId, vars.details)
      }
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['items'] })
      qc.invalidateQueries({ queryKey: ['item', vars.itemId] })
    },
  })
}

export function useDeleteItem() {
  const api = useSagaApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.deleteItem(id)
    },
    onSuccess: (_data, itemId) => {
      qc.removeQueries({ queryKey: queryKeys.item(itemId) })
      qc.invalidateQueries({ queryKey: ['items'] })
      qc.invalidateQueries({ queryKey: queryKeys.tags })
      qc.invalidateQueries({ queryKey: ['activity-log'] })
    },
  })
}

type ProgressUpdateVariables =
  | ({ itemId: string; category: 'series' } & SeriesProgressRequest)
  | ({ itemId: string; category: 'books' } & BookProgressRequest)
  | ({ itemId: string; category: 'anime' } & AnimeProgressRequest)
type ProgressUpdateResponse = SeriesProgressResponse | BookProgressResponse | AnimeProgressResponse

export function useProgressUpdate() {
  const api = useSagaApi()
  const qc = useQueryClient()
  const contextByVariables = useRef(new WeakMap<object, { api: ReturnType<typeof useSagaApi>; queryClient: ReturnType<typeof useQueryClient> }>())
  const mutation = useMutation<ProgressUpdateResponse, Error, ProgressUpdateVariables>({
    mutationFn: (vars: ProgressUpdateVariables) => {
      const context = contextByVariables.current.get(vars)
      if (!context) throw new Error('Missing initiating library runtime for progress mutation')
      switch (vars.category) {
        case 'series':
          return context.api.updateSeriesProgress(vars.itemId, {
            season: vars.season,
            episode: vars.episode,
          })
        case 'books':
          return context.api.updateBookProgress(vars.itemId, {
            currentPage: vars.currentPage,
            totalPages: vars.totalPages,
            currentChapter: vars.currentChapter,
            totalChapters: vars.totalChapters,
          })
        case 'anime':
          return context.api.updateAnimeProgress(vars.itemId, { episode: vars.episode })
      }
    },
    onSuccess: (_data, vars) => {
      const queryClient = contextByVariables.current.get(vars)?.queryClient
      queryClient?.invalidateQueries({ queryKey: ['item', vars.itemId] })
      queryClient?.invalidateQueries({ queryKey: ['items'] })
      queryClient?.invalidateQueries({ queryKey: ['activity-log'] })
    },
  })
  const bindContext = (vars: ProgressUpdateVariables) => {
    const variables = { ...vars }
    contextByVariables.current.set(variables, { api, queryClient: qc })
    return variables
  }
  return {
    ...mutation,
    mutate: (vars: ProgressUpdateVariables, options?: Parameters<typeof mutation.mutate>[1]) =>
      mutation.mutate(bindContext(vars), options),
    mutateAsync: (vars: ProgressUpdateVariables) => mutation.mutateAsync(bindContext(vars)),
  }
}

export function useGameTrackingUpdate() {
  const api = useSagaApi()
  const qc = useQueryClient()
  const contextByVariables = useRef(new WeakMap<object, { api: ReturnType<typeof useSagaApi>; queryClient: ReturnType<typeof useQueryClient> }>())
  const mutation = useMutation<GameTrackingResponse, Error, { itemId: string } & GameTrackingRequest>({
    mutationFn: vars => {
      const context = contextByVariables.current.get(vars)
      if (!context) throw new Error('Missing initiating library runtime for game tracking mutation')
      const { itemId, ...input } = vars
      return context.api.updateGameTracking(itemId, input)
    },
    onSuccess: (_data, vars) => {
      const queryClient = contextByVariables.current.get(vars)?.queryClient
      queryClient?.invalidateQueries({ queryKey: ['item', vars.itemId] })
      queryClient?.invalidateQueries({ queryKey: ['items'] })
      queryClient?.invalidateQueries({ queryKey: ['activity-log'] })
    },
  })
  return {
    ...mutation,
    mutate: (vars: { itemId: string } & GameTrackingRequest, options?: Parameters<typeof mutation.mutate>[1]) => {
      const bound = { ...vars }
      contextByVariables.current.set(bound, { api, queryClient: qc })
      mutation.mutate(bound, options)
    },
    mutateAsync: (vars: { itemId: string } & GameTrackingRequest) => {
      const bound = { ...vars }
      contextByVariables.current.set(bound, { api, queryClient: qc })
      return mutation.mutateAsync(bound)
    },
  }
}

// ── Activity Log ──────────────────────────────────────────────────────────────

export type ActivityEvent = {
  id: string
  itemId: string
  eventType: string
  eventTime: string
  payload: Record<string, unknown> | null
  source: string
  sourceId: string | null
  createdAt: string
}

export type HeatMapEntry = {
  date: string
  count: number
  primaryCategory: string | null
  categories: Record<string, number>
}

export type ActivitySummary = {
  totalEvents: number
  byCategory: Record<string, number>
  byType: Record<string, number>
  streakDays: number
}

export type ActivityLogResponse = {
  events: ActivityEvent[]
  summary: ActivitySummary | null
}

export type HeatMapResponse = {
  group: string
  from: string
  to: string
  entries: HeatMapEntry[]
}

export function useActivityLog(opts: {
  itemId?: string
  category?: string
  eventType?: string
  from?: string
  to?: string
  limit?: number
} = {}) {
  const api = useSagaApi()
  return useQuery({
    queryKey: queryKeys.activityLog(opts),
    queryFn: async () => {
      const params = new URLSearchParams()
      if (opts.itemId) params.set('item_id', opts.itemId)
      if (opts.category) params.set('category', opts.category)
      if (opts.eventType) params.set('event_type', opts.eventType)
      if (opts.from) params.set('from', opts.from)
      if (opts.to) params.set('to', opts.to)
      if (opts.limit) params.set('limit', String(opts.limit))
      const r = await fetch(`${api.apiBase}/activity-log?${params}`)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<ActivityLogResponse>
    },
    staleTime: 30_000,
  })
}

export function useActivityHeatMap(opts: {
  from?: string
  to?: string
  group?: 'day' | 'week' | 'month'
  category?: string
} = {}) {
  const api = useSagaApi()
  const from = opts.from ?? new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const to = opts.to ?? new Date().toISOString().slice(0, 10)
  const group = opts.group ?? 'day'

  return useQuery({
    queryKey: ['activity-log', 'heatmap', group, from, to, opts.category],
    queryFn: async () => {
      const params = new URLSearchParams({ group, from, to })
      if (opts.category) params.set('category', opts.category)
      const r = await fetch(`${api.apiBase}/activity-log?${params}`)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<HeatMapResponse>
    },
    staleTime: 60_000,
  })
}
