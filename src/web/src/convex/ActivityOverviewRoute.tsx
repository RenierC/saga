import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import type { Id } from '../../../../convex/_generated/dataModel'
import { api } from '../../../../convex/_generated/api'
import { useLibrarySession } from '@/lib/LibrarySession'
import { useCategoryPreferences } from '@/lib/CategoryPreferences'
import type { CategoryKey } from '@/lib/categories'
import { useBooksPort } from './BooksContext'
import { ConvexLayout as Layout } from './ConvexLayout'
import type { ConvexBooksShellData } from '@/components/Layout'
import { ActivityOverviewContent, type ActivityFilterSelection, type ActivityOverviewDataAdapter, type ActivityOverviewFilters, type ActivityOverviewQueryState, type ActivityOverviewViewData, type ActivityGenreHeader, type ActivityTitleIdentity, type ActivityJournalTitle, type ActivityAdditionTitle } from '@/pages/ActivityOverviewPage'
import { localKey, periodBounds } from '@/components/activityOverview/period'

type ActivityJobId = Id<'activityOverviewJobs'>
type StartedJob = { jobId: ActivityJobId; revision: number; status: 'preparing' | 'ready' }
type Job = StartedJob & { key: string }
type JobStatus = { status: 'preparing' | 'ready' | 'retryable_error'; revision: number; current: boolean; retryable: boolean }
type PageKind = 'journal' | 'additions' | 'genres'
type ReadyPage<T> = { status: 'ready'; revision: number; period: ActivityOverviewViewData['period']; totals: ActivityOverviewViewData['totals']; appreciation: ActivityOverviewViewData['appreciation']; genreCoverage: ActivityOverviewViewData['genreCoverage']; page: { kind: PageKind; total: number; items: T[]; hasMore: boolean; cursor: string | null } }
type Preparing = { status: 'preparing'; revision: number }
type CursorResponse<T> = ReadyPage<T> | Preparing
type CursorCache<T> = { key: string; pages: Array<ReadyPage<T>>; seen: Set<string> }
type CursorBinding = { job: Job | null; status?: JobStatus; ready: boolean; key: string; enabled: boolean; starting: boolean; startFailed: boolean; onRetry: () => void }

const CATEGORY_SCOPE_ORDER: CategoryKey[] = ['anime', 'movies', 'series', 'books', 'games']
function filterKey(library: string, filters: ActivityOverviewFilters, categories: CategoryKey[]) {
  const scope = CATEGORY_SCOPE_ORDER.filter(category => categories.includes(category))
  return JSON.stringify([library, filters.category ?? null, filters.from ?? null, filters.to ?? null, scope])
}

function useJob(filters: ActivityOverviewFilters, visibleCategories: CategoryKey[]): CursorBinding {
  const session = useLibrarySession()
  const start = useMutation(api.activityOverview.start)
  const key = filterKey(session.library, filters, visibleCategories)
  const categories = useMemo(() => CATEGORY_SCOPE_ORDER.filter(category => visibleCategories.includes(category)), [key])
  const requestArgs = useMemo(() => ({ categories, ...(filters.category ? { category: filters.category } : {}), ...(filters.from ? { from: filters.from } : {}), ...(filters.to ? { to: filters.to } : {}) }), [key, categories])
  const generation = useRef(0)
  const [attempt, setAttempt] = useState(0)
  const [job, setJob] = useState<Job | null>(null)
  const [startingKey, setStartingKey] = useState<string | null>(null)
  const [startFailed, setStartFailed] = useState(false)
  useEffect(() => {
    const owner = ++generation.current
    let active = true
    setJob(null)
    setStartingKey(key)
    setStartFailed(false)
    if (!session.isCurrent()) { setStartingKey(null); return }
    void start(requestArgs)
      .then((result: StartedJob) => {
        if (active && generation.current === owner && session.isCurrent()) setJob({ ...result, key })
      })
      .catch(() => {
        if (active && generation.current === owner && session.isCurrent()) setStartFailed(true)
      })
      .finally(() => {
        if (active && generation.current === owner && session.isCurrent()) setStartingKey(null)
      })
    return () => { active = false; if (generation.current === owner) generation.current++ }
  }, [key, attempt, session, start, requestArgs])
  const currentJob = job?.key === key && session.isCurrent() ? job : null
  const status = useQuery(api.activityOverview.status, currentJob ? { jobId: currentJob.jobId } : 'skip') as JobStatus | undefined
  useEffect(() => {
    if (!currentJob || !status || status.current) return
    setJob(null)
    setAttempt(value => value + 1)
  }, [currentJob?.jobId, status?.current])
  const ready = !!currentJob && !!status?.current && status.status === 'ready'
  const retry = () => {
    if (!session.isCurrent()) return
    if (startFailed || status?.status === 'retryable_error') {
      setJob(null)
      setAttempt(value => value + 1)
    }
  }
  return { job: currentJob, status, ready, key: `${key}:${currentJob?.jobId ?? 'pending'}:${currentJob?.revision ?? 'pending'}`, enabled: ready, starting: startingKey === key, startFailed, onRetry: retry }
}

function useCursorPages<T>(binding: CursorBinding, page: PageKind, extra: Record<string, unknown> = {}, enabled = true) {
  const active = binding.enabled && enabled && !!binding.job
  const cacheKey = `${binding.key}:${page}:${JSON.stringify(extra)}`
  const [cursorState, setCursorState] = useState<{ key: string; cursor: string | null }>({ key: cacheKey, cursor: null })
  const cursor = cursorState.key === cacheKey ? cursorState.cursor : null
  const response = useQuery(api.activityOverview.overview, active ? { jobId: binding.job!.jobId, page, ...(cursor ? { cursor } : {}) } : 'skip') as CursorResponse<T> | undefined
  const [cache, setCache] = useState<CursorCache<T>>({ key: cacheKey, pages: [], seen: new Set() })
  useEffect(() => {
    if (!active || !response || response.status !== 'ready' || response.revision !== binding.job?.revision) return
    const cursorKey = cursor ?? '<first>'
    setCache(previous => {
      const current = previous.key === cacheKey ? previous : { key: cacheKey, pages: [], seen: new Set<string>() }
      if (current.seen.has(cursorKey)) return current
      return { key: cacheKey, pages: [...current.pages, response], seen: new Set([...current.seen, cursorKey]) }
    })
  }, [active, response, binding.job?.revision, cursor, cacheKey])
  const pages = cache.key === cacheKey && active && response?.status !== 'preparing' ? cache.pages : []
  const last = pages[pages.length - 1]
  const loading = active && ((!!response && response.status === 'ready' && response.revision === binding.job?.revision && pages.length === 0) || (!response && pages.length === 0))
  const preparing = !binding.job || !binding.enabled || response?.status === 'preparing' || (response?.status === 'ready' && response.revision !== binding.job?.revision)
  const fetchNextPage = () => {
    if (!active || !last?.page.hasMore || !last.page.cursor) return
    setCursorState({ key: cacheKey, cursor: last.page.cursor })
  }
  return { pages, isPending: loading || (!binding.job && binding.starting), isPreparing: preparing && !binding.startFailed && binding.status?.status !== 'retryable_error', isError: binding.startFailed || binding.status?.status === 'retryable_error', isFetchNextPageError: false, hasNextPage: !!last?.page.hasMore, isFetchingNextPage: active && !!cursor && !response, fetchNextPage, refetch: binding.onRetry, errorMessage: binding.status?.status === 'retryable_error' ? 'Activity preparation failed and can be retried.' : 'Could not start Activity.' }
}

type RecordsResponse = Extract<FunctionReturnType<typeof api.activityOverview.titleRecords>, { status: 'ready' }>
type RecordsPage = Omit<RecordsResponse, 'itemId' | 'status' | 'cursor'> & { itemId: string }
type AdditionPage = { total: number; titles: ActivityAdditionTitle[] }

type SimpleCursorReady<T> = { status: 'ready'; total?: number; titleCount?: number; hasMore: boolean; cursor: string | null; titles?: T[]; records?: T[] }
type SimpleCursorResponse<T> = SimpleCursorReady<T> | Preparing
type SimpleCursorCache<T> = { key: string; pages: Array<SimpleCursorReady<T>>; seen: Set<string> }
function useCursorQuery<T>(ref: any, args: Record<string, unknown> | 'skip', key: string): ActivityOverviewQueryState<SimpleCursorReady<T>> {
  const [cursorState, setCursorState] = useState<{ key: string; cursor: string | null }>({ key, cursor: null })
  const cursor = cursorState.key === key ? cursorState.cursor : null
  const response = useQuery(ref, args === 'skip' ? 'skip' : { ...args, ...(cursor ? { cursor } : {}) }) as SimpleCursorResponse<T> | undefined
  const [cache, setCache] = useState<SimpleCursorCache<T>>({ key, pages: [], seen: new Set() })
  useEffect(() => {
    if (args === 'skip' || !response || response.status !== 'ready') return
    const cursorKey = cursor ?? '<first>'
    setCache(previous => {
      const current = previous.key === key ? previous : { key, pages: [], seen: new Set<string>() }
      if (current.seen.has(cursorKey)) return current
      return { key, pages: [...current.pages, response as SimpleCursorReady<T>], seen: new Set([...current.seen, cursorKey]) }
    })
  }, [args, response, cursor, key])
  const pages = args !== 'skip' && cache.key === key && response?.status !== 'preparing' ? cache.pages : []
  const last = pages[pages.length - 1]
  const fetchNextPage = () => { if (last?.hasMore && last.cursor) setCursorState({ key, cursor: last.cursor }) }
  return { pages, isPending: args !== 'skip' && ((response?.status === 'ready' && pages.length === 0) || (!response && pages.length === 0)), isPreparing: args !== 'skip' && response?.status === 'preparing', isError: false, isFetchNextPageError: false, hasNextPage: !!last?.hasMore, isFetchingNextPage: args !== 'skip' && !!cursor && !response, fetchNextPage, refetch: () => setCursorState({ key, cursor: null }) }
}

function useConvexActivityAdapter(binding: CursorBinding): ActivityOverviewDataAdapter {
  const journal = useCursorPages<ActivityJournalTitle>(binding, 'journal')
  // The additions first page supplies the exact distinct-title count shown on its disclosure control.
  const additionsSummary = useQuery(api.activityOverview.overview, binding.enabled && binding.job ? { jobId: binding.job.jobId, page: 'additions' } : 'skip') as CursorResponse<ActivityAdditionTitle> | undefined
  return useMemo(() => ({
    scopeKey: binding.key,
    useOverview: () => {
      const additionReady = additionsSummary?.status === 'ready' && additionsSummary.revision === binding.job?.revision
      const count = additionReady ? additionsSummary.page.total : 0
      const failed = binding.startFailed || binding.status?.status === 'retryable_error'
      return {
        pages: journal.pages.map(page => ({ period: page.period, totals: page.totals, appreciation: page.appreciation, genreCoverage: page.genreCoverage, journal: { total: page.page.total, titles: page.page.items }, additions: { total: count } })),
        isPending: journal.isPending || (binding.enabled && !additionReady), isPreparing: journal.isPreparing || additionsSummary?.status === 'preparing', isError: failed,
        errorMessage: binding.status?.status === 'retryable_error' ? 'Activity preparation failed and can be retried.' : 'Could not start Activity.',
        isFetchNextPageError: journal.isFetchNextPageError, hasNextPage: journal.hasNextPage, isFetchingNextPage: journal.isFetchingNextPage, fetchNextPage: journal.fetchNextPage, refetch: binding.onRetry,
      }
    },
    useAdditions: (_filters, enabled) => {
      const state = useCursorPages<ActivityAdditionTitle>(binding, 'additions', {}, enabled)
      return { ...state, pages: state.pages.map(p => ({ total: p.page.total, titles: p.page.items } as AdditionPage)), isPending: enabled && state.isPending, isPreparing: enabled && state.isPreparing }
    },
    useGenreHeaders: (_filters, enabled) => {
      const state = useCursorPages<ActivityGenreHeader>(binding, 'genres', {}, enabled)
      return { ...state, pages: state.pages.map(p => p.page.items), isPending: enabled && state.isPending, isPreparing: enabled && state.isPreparing, isError: enabled && state.isError }
    },
    useGenreTitles: (genre, _filters, enabled) => {
      const key = `${binding.key}:genre:${genre.key ?? genre.genre}`
      const args = binding.enabled && enabled && binding.job ? { jobId: binding.job.jobId, genreKey: genre.key ?? genre.genre } : 'skip'
      const state = useCursorQuery<ActivityTitleIdentity>(api.activityOverview.genreTitles, args, key)
      return { ...state, pages: state.pages.map(p => p.titles ?? []), isPending: enabled && state.isPending, isPreparing: enabled && state.isPreparing, isError: enabled && state.isError, errorMessage: 'Could not load titles for this genre.' }
    },
    useRecords: (itemId, _filters, scope) => {
      const key = `${binding.key}:records:${itemId}:${scope}`
      const args = binding.enabled && binding.job ? { jobId: binding.job.jobId, itemId: itemId as Id<'items'>, scope } : 'skip'
      const state = useCursorQuery<RecordsPage['records'][number]>(api.activityOverview.titleRecords, args, key)
      return { ...state, pages: state.pages.map(p => {
        if (p.total === undefined || !p.records) throw new Error('Activity history response is missing exact page data.')
        return { itemId, total: p.total, hasMore: p.hasMore, records: p.records }
      }) }
    },
  }), [binding, journal, additionsSummary])
}

class ActivityQueryBoundary extends Component<{ children: ReactNode }, { error: Error | null; reset: number }> {
  state = { error: null as Error | null, reset: 0 }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(_error: Error, _info: ErrorInfo) {}
  retry = () => this.setState(state => ({ error: null, reset: state.reset + 1 }))
  render() {
    if (this.state.error) return <div className="activity-scroll"><main className="activity-page"><h1>Activity</h1><p role="alert">Could not load Activity data. <button className="activity-link" onClick={this.retry}>Retry</button></p></main></div>
    return <div key={this.state.reset}>{this.props.children}</div>
  }
}

function ActivityOverviewRouteContent({ selection, onSelectionChange, visibleCategories }: { selection: ActivityFilterSelection; onSelectionChange: (selection: ActivityFilterSelection) => void; visibleCategories: CategoryKey[] }) {
  const safeSelection = useMemo(() => selection.category === 'all' || visibleCategories.includes(selection.category as CategoryKey)
    ? selection
    : { ...selection, category: 'all' as const }, [selection, visibleCategories])
  useEffect(() => {
    if (safeSelection.category !== selection.category) onSelectionChange(safeSelection)
  }, [safeSelection, selection.category, onSelectionChange])
  const filters = useMemo<ActivityOverviewFilters>(() => ({ ...periodBounds(safeSelection.mode, safeSelection.dateKey), ...(safeSelection.category === 'all' ? {} : { category: safeSelection.category }) }), [safeSelection])
  const binding = useJob(filters, visibleCategories)
  const adapter = useConvexActivityAdapter(binding)
  return <ActivityOverviewContent adapter={adapter} selection={safeSelection} onSelectionChange={onSelectionChange} visibleCategories={visibleCategories} />
}

export function ActivityOverviewRoute() {
  const port = useBooksPort()
  const { visibleCategories } = useCategoryPreferences()
  const [selection, setSelection] = useState<ActivityFilterSelection>(() => ({ mode: 'month', dateKey: localKey(new Date()), category: 'all' }))
  const shell: ConvexBooksShellData = { itemCount: port.books?.length ?? 0, categoryCounts: { books: port.books?.length ?? 0, anime: 0, movies: 0, series: 0, games: 0 }, onAdd: () => {}, onSearch: () => {}, enableEntry: false }
  return <Layout convexBooks={shell} overrideContent={<ActivityQueryBoundary><ActivityOverviewRouteContent selection={selection} onSelectionChange={setSelection} visibleCategories={visibleCategories} /></ActivityQueryBoundary>} />
}
