import { useMemo, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { ChevronRight, Film } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { useLibraryRuntime } from '@/lib/libraryRuntime'
import type { ActivityOverview, ActivityOverviewQuery } from '@saga/shared/types'
import { PeriodPicker } from '@/components/activityOverview/PeriodPicker'
import { localKey, periodBounds, type PeriodMode } from '@/components/activityOverview/period'
import '@/styles/activityOverview.css'

export type ActivityOverviewFilters = Pick<ActivityOverviewQuery, 'from' | 'to' | 'category'>
export type ActivityTitleIdentity = Pick<ActivityOverview['genreCoverage']['genres'][number]['titles'][number], 'itemId' | 'title' | 'category' | 'coverImage' | 'rating'>
export type ActivityJournalTitle = Pick<ActivityOverview['journal']['titles'][number], 'itemId' | 'title' | 'category' | 'coverImage' | 'records' | 'recordCount' | 'latestRecordedAt'>
export type ActivityAdditionTitle = ActivityJournalTitle
export type ActivityAppreciation = Pick<ActivityOverview['appreciation'], 'meanRating' | 'ratedCount' | 'unratedCount'>
export type ActivityGenreHeader = Omit<ActivityOverview['genreCoverage']['genres'][number], 'titles' | 'appreciation'> & { key?: string; appreciation: ActivityAppreciation; titles?: ActivityTitleIdentity[] }
export interface ActivityOverviewViewData {
  period: ActivityOverview['period']
  totals: ActivityOverview['totals']
  appreciation: ActivityAppreciation
  genreCoverage: Omit<ActivityOverview['genreCoverage'], 'genres'> & { genres?: ActivityGenreHeader[] }
  journal: { total: number; titles: ActivityJournalTitle[] }
  additions: { total: number; titles?: ActivityAdditionTitle[] }
}
export type ActivityFilterSelection = { mode: PeriodMode; dateKey: string; category: (typeof categories)[number] | 'all' }
type RecordsPage = { itemId: string; total: number; hasMore: boolean; records: Array<Pick<ActivityOverview['journal']['titles'][number]['records'][number], 'id' | 'recordedAt' | 'description' | 'context'>> }
type AdditionPage = { total: number; titles: ActivityAdditionTitle[]; hasMore?: boolean; cursor?: string | null }
type Scope = 'activity' | 'additions'

export interface ActivityOverviewQueryState<T> {
  pages: T[]
  isPending: boolean
  isError: boolean
  isFetchNextPageError: boolean
  hasNextPage: boolean
  isFetchingNextPage: boolean
  /** True when a revision-pinned result is being prepared; pages must not be displayed. */
  isPreparing?: boolean
  errorMessage?: string
  fetchNextPage: () => void
  refetch: () => void
}

/** Hook bindings isolate presentation from the owning backend/query lifecycle. */
export interface ActivityOverviewDataAdapter {
  /** Changes with the server job/revision and resets all nested disclosures. */
  scopeKey?: string
  useOverview: (filters: ActivityOverviewFilters) => ActivityOverviewQueryState<ActivityOverviewViewData>
  useAdditions: (filters: ActivityOverviewFilters, enabled: boolean) => ActivityOverviewQueryState<AdditionPage>
  useGenreHeaders: (filters: ActivityOverviewFilters, enabled: boolean, legacyHeaders?: ActivityGenreHeader[]) => ActivityOverviewQueryState<ActivityGenreHeader[]>
  useGenreTitles: (genre: ActivityGenreHeader, filters: ActivityOverviewFilters, enabled: boolean) => ActivityOverviewQueryState<ActivityTitleIdentity[]>
  useRecords: (itemId: string, filters: ActivityOverviewFilters, scope: Scope) => ActivityOverviewQueryState<RecordsPage>
}

const categories = ['movies', 'series', 'anime', 'books', 'games'] as const
const modes: { key: PeriodMode; label: string }[] = [{ key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }, { key: 'year', label: 'Year' }, { key: 'all', label: 'All time' }]

function Cover({ item }: { item: Pick<ActivityTitleIdentity, 'coverImage'> }) {
  const [failed, setFailed] = useState(false)
  return <span className="activity-cover">{item.coverImage && !failed ? <img src={item.coverImage} alt="" onError={() => setFailed(true)} /> : <Film size={18} aria-hidden="true" />}</span>
}

function dateText(date: string | null) {
  if (!date) return 'Unknown date'
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime()) ? 'Unknown date' : parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function recordContext(context: Record<string, unknown> | undefined) {
  if (!context) return null
  const parts: string[] = []
  for (const [key, label] of [['additions', 'Marked episodes'], ['removals', 'Unmarked episodes']] as const) {
    const value = context[key]
    if (Array.isArray(value) && value.length) parts.push(`${label}: ${value.join(', ')}`)
  }
  return parts.length ? parts.join(' · ') : null
}

function Records({ item, filters, scope = 'activity', adapter }: { item: Pick<ActivityTitleIdentity, 'itemId' | 'category'>; filters: ActivityOverviewFilters; scope?: Scope; adapter: ActivityOverviewDataAdapter }) {
  const query = adapter.useRecords(item.itemId, filters, scope)
  const first = query.pages[0]
  if (query.isPreparing || query.isPending) return <p className="activity-subtle">{query.isPreparing ? 'Preparing history…' : 'Loading records…'}</p>
  if (query.isError && !first) return <p role="alert">Could not load records. <button className="activity-link" onClick={query.refetch}>Retry</button></p>
  const records = query.pages.flatMap(page => page.records)
  return <div className="activity-records">
    {records.map(record => <div className="activity-record" key={record.id}><time>{dateText(record.recordedAt)}</time><span>{record.description}{recordContext(record.context) && <small className="activity-record-context">{recordContext(record.context)}</small>}</span></div>)}
    {first?.total === 0 && <p>No records in this period.</p>}
    {query.isFetchNextPageError && <p role="alert">Could not load more records. <button className="activity-link" onClick={query.fetchNextPage}>Retry</button></p>}
    {query.hasNextPage && !query.isFetchNextPageError && <button className="activity-link" disabled={query.isFetchingNextPage} onClick={query.fetchNextPage}>{query.isFetchingNextPage ? 'Loading…' : 'Load more records'}</button>}
    <Link className="activity-link" to={`/${item.category}/${item.itemId}`}>View title</Link>
  </div>
}

function JournalRow({ item, filters, scope = 'activity', adapter }: { item: ActivityJournalTitle; filters: ActivityOverviewFilters; scope?: Scope; adapter: ActivityOverviewDataAdapter }) {
  const [open, setOpen] = useState(false)
  return <div className="activity-row-wrap"><button className="activity-journal-row" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} records for ${item.title}`} onClick={() => setOpen(!open)}>
    <Cover item={item} /><span className="activity-title"><strong>{item.title}</strong><small>{getCategoryLabel(item.category)}</small></span>
    <span className="activity-summary">{item.records[0]?.description}</span><span className="activity-dates">{dateText(item.latestRecordedAt)}<small>{item.recordCount} {item.recordCount === 1 ? 'record' : 'records'}</small></span><ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={15} />
  </button>{open && <Records item={item} filters={filters} scope={scope} adapter={adapter} />}</div>
}

function GenreTitle({ item, filters, adapter }: { item: ActivityTitleIdentity; filters: ActivityOverviewFilters; adapter: ActivityOverviewDataAdapter }) {
  const [open, setOpen] = useState(false)
  return <div className="activity-genre-title"><button aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} records for ${item.title}`} onClick={() => setOpen(!open)}><Cover item={item} /><span className="activity-title"><strong>{item.title}</strong><small>{getCategoryLabel(item.category)} · {item.rating === null ? 'Unrated' : `Saved rating ${item.rating}/10`}</small></span><ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={15} /></button>{open && <Records item={item} filters={filters} adapter={adapter} />}</div>
}

function GenreRow({ genre, filters, adapter }: { genre: ActivityGenreHeader; filters: ActivityOverviewFilters; adapter: ActivityOverviewDataAdapter }) {
  const [open, setOpen] = useState(false)
  const [visible, setVisible] = useState(10)
  const query = adapter.useGenreTitles(genre, filters, open)
  const titles = query.pages.flatMap(page => page)
  const visibleTitles = titles.slice(0, visible)
  const { appreciation } = genre
  const showMore = () => {
    if (query.isFetchNextPageError) { query.fetchNextPage(); return }
    const nextVisible = visible + 10
    setVisible(nextVisible)
    if (nextVisible >= titles.length && query.hasNextPage) query.fetchNextPage()
  }
  return <div className="activity-genre"><button className="activity-genre-button" aria-expanded={open} onClick={() => setOpen(!open)}><span><strong>{genre.genre}</strong><small>{appreciation.meanRating === null ? 'No saved ratings' : `Current saved mean ${Number(appreciation.meanRating.toFixed(1))}/10`} · {appreciation.ratedCount} rated · {appreciation.unratedCount} unrated</small></span><span className="activity-genre-count">{genre.titleCount} {genre.titleCount === 1 ? 'title' : 'titles'} <ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={15} /></span></button>
    {open && <div className="activity-genre-titles">{query.isPreparing || query.isPending ? <p className="activity-subtle">{query.isPreparing ? 'Preparing genre titles…' : 'Loading genre titles…'}</p> : query.isError && !titles.length ? <p role="alert">Could not load titles for this genre. <button className="activity-link" onClick={query.refetch}>Retry titles</button></p> : <>{visibleTitles.map(item => <GenreTitle key={item.itemId} item={item} filters={filters} adapter={adapter} />)}{visible < genre.titleCount && <button className="activity-link" disabled={query.isFetchingNextPage} onClick={showMore}>{query.isFetchNextPageError ? 'Retry titles' : query.isFetchingNextPage ? 'Loading…' : 'Show more titles'}</button>}</>}</div>}
  </div>
}

function Additions({ filters, count, adapter }: { filters: ActivityOverviewFilters; count: number; adapter: ActivityOverviewDataAdapter }) {
  const [open, setOpen] = useState(false)
  const query = adapter.useAdditions(filters, open)
  const first = query.pages[0]
  return <section className="activity-additions"><button className="activity-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={16} /> Also added to library ({count})</button>
    {open && <div>{query.isPreparing || query.isPending ? <p>{query.isPreparing ? 'Preparing additions…' : 'Loading additions…'}</p> : query.isError && !first ? <p role="alert">Could not load additions. <button className="activity-link" onClick={query.refetch}>Retry</button></p> : <><p className="activity-subtle">{first?.total} titles added</p><div className="activity-panel">{query.pages.flatMap(page => page.titles).map(item => <JournalRow key={item.itemId} item={item} filters={filters} scope="additions" adapter={adapter} />)}</div>{query.isFetchNextPageError && <p role="alert">Could not load more additions.</p>}{query.hasNextPage && <button className="activity-link" disabled={query.isFetchingNextPage} onClick={query.fetchNextPage}>{query.isFetchingNextPage ? 'Loading…' : query.isFetchNextPageError ? 'Retry' : 'Load more additions'}</button>}</>}</div>}
  </section>
}

export function ActivityOverviewContent({ adapter, selection, onSelectionChange, visibleCategories = categories }: { adapter: ActivityOverviewDataAdapter; selection?: ActivityFilterSelection; onSelectionChange?: (selection: ActivityFilterSelection) => void; visibleCategories?: readonly CategoryKey[] }) {
  const [localMode, setLocalMode] = useState<PeriodMode>('month')
  const [localDateKey, setLocalDateKey] = useState(() => localKey(new Date()))
  const [localCategory, setLocalCategory] = useState<(typeof categories)[number] | 'all'>('all')
  const mode = selection?.mode ?? localMode
  const dateKey = selection?.dateKey ?? localDateKey
  const selectedCategory = selection?.category ?? localCategory
  const category = selectedCategory === 'all' || visibleCategories.includes(selectedCategory) ? selectedCategory : 'all'
  const changeSelection = (change: Partial<ActivityFilterSelection>) => {
    const next = { mode, dateKey, category, ...change }
    if (selection && onSelectionChange) onSelectionChange(next)
    else {
      if (change.mode !== undefined) setLocalMode(change.mode)
      if (change.dateKey !== undefined) setLocalDateKey(change.dateKey)
      if (change.category !== undefined) setLocalCategory(change.category)
    }
  }
  const filters: ActivityOverviewFilters = { ...periodBounds(mode, dateKey), ...(category === 'all' ? {} : { category }) }
  const query = adapter.useOverview(filters)
  const overview = query.isPreparing ? undefined : query.pages[0]
  const titles = query.pages.flatMap(page => page.journal.titles)
  const genreQuery = adapter.useGenreHeaders(filters, !!overview, overview?.genreCoverage.genres)
  const genres = genreQuery.pages.flatMap(page => page)
  return <div className="activity-scroll"><main className="activity-page">
    <header className="activity-header"><h1>Activity</h1></header>
    <div className="activity-filters"><div className="activity-period"><div className="activity-modes" role="group" aria-label="Period">{modes.map(option => <button key={option.key} aria-pressed={mode === option.key} onClick={() => changeSelection({ mode: option.key })}>{option.label}</button>)}</div><PeriodPicker mode={mode} dateKey={dateKey} onChange={value => changeSelection({ dateKey: value })} /></div>
      <div className="activity-categories"><div role="group" aria-label="Media category"><button aria-pressed={category === 'all'} onClick={() => changeSelection({ category: 'all' })}>All</button>{categories.filter(key => visibleCategories.includes(key)).map(key => <button key={key} aria-pressed={category === key} onClick={() => changeSelection({ category: key })}>{getCategoryLabel(key)}</button>)}</div></div></div>
    <a className="activity-jump" href="#genre-breakdown">Jump to genres ↓</a>
    {query.isPreparing || query.isPending ? <p className="activity-message">{query.isPreparing ? 'Preparing activity…' : 'Loading activity…'}</p> : query.isError && !overview ? <p className="activity-message" role="alert">{query.errorMessage ?? 'Could not load activity.'} <button className="activity-link" onClick={query.refetch}>Retry</button></p> : overview && <>
      <div className="activity-totals"><span><strong>{overview.totals.episodeMarksAdded}</strong> retained episode marks</span><span><strong>{overview.totals.completionLogs}</strong> completion logs</span><span><strong>{overview.totals.completedStatusRecords}</strong> Completed status changes</span><span><strong>{overview.totals.progressRecords}</strong> progress changes</span></div>
      <div key={`${adapter.scopeKey ?? ''}:${mode}:${dateKey}:${category}`} className="activity-columns"><section id="on-record" tabIndex={-1}><div className="activity-section-heading"><h2>On record</h2><small>{titles.length} of {overview.journal.total} titles</small></div><div className="activity-panel">{titles.length ? titles.map(item => <JournalRow key={item.itemId} item={item} filters={filters} adapter={adapter} />) : <p className="activity-empty">No records for these filters. Try another period or All time.</p>}</div>{query.isFetchNextPageError && <p role="alert">Could not load more titles.</p>}{query.hasNextPage && <button className="activity-link activity-more" disabled={query.isFetchingNextPage} onClick={query.fetchNextPage}>{query.isFetchingNextPage ? 'Loading…' : query.isFetchNextPageError ? 'Retry' : 'Load more'}</button>}<Additions filters={filters} count={overview.additions.total} adapter={adapter} /></section>
        <section id="genre-breakdown" tabIndex={-1}><div className="activity-section-heading"><h2>Genre breakdown</h2><a className="activity-back" href="#on-record">Back to records ↑</a></div><div className="activity-genre-panel"><p className="activity-subtle">Distinct titles with recorded evidence · current saved ratings</p>{genreQuery.isPreparing || genreQuery.isPending ? <p className="activity-subtle">{genreQuery.isPreparing ? 'Preparing genres…' : 'Loading genres…'}</p> : genreQuery.isError && !genres.length ? <p role="alert">{genreQuery.errorMessage ?? 'Could not load genres.'} <button className="activity-link" onClick={genreQuery.refetch}>Retry genres</button></p> : genres.length ? genres.map(genre => <GenreRow key={genre.genre} genre={genre} filters={filters} adapter={adapter} />) : <p className="activity-empty">{overview.genreCoverage.eligibleTitleCount ? "These titles have no saved genres yet." : "No genre breakdown for these filters yet."}</p>}{genreQuery.isFetchNextPageError && <p role="alert">Could not load more genres. <button className="activity-link" onClick={genreQuery.fetchNextPage}>Retry</button></p>}{genreQuery.hasNextPage && <button className="activity-link" disabled={genreQuery.isFetchingNextPage} onClick={genreQuery.fetchNextPage}>{genreQuery.isFetchingNextPage ? 'Loading…' : 'Load more genres'}</button>}<p className="activity-subtle">{overview.genreCoverage.missingGenreTitleCount} of {overview.genreCoverage.eligibleTitleCount} titles with recorded progress or completion have no saved genres.</p><details><summary>About these figures</summary><p>Genres include titles with retained episode marks, positive recorded positions or completion evidence; not every recorded change qualifies. A title can appear in more than one genre. Ratings are currently saved ratings; missing genres and unrated titles do not mean dislike.</p><p>Marks and positions record when an update was made, not necessarily when you experienced it. Page and hour totals are not available.</p></details></div></section></div>
    </>}
  </main></div>
}

function useLegacyActivityOverviewAdapter(): ActivityOverviewDataAdapter {
  const { api } = useLibraryRuntime()
  return useMemo(() => {
    const state = <T,>(query: { data?: { pages: T[] }; isPending: boolean; isError: boolean; isFetchNextPageError: boolean; hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown; refetch: () => unknown }): ActivityOverviewQueryState<T> => ({
      pages: query.data?.pages ?? [], isPending: query.isPending, isError: query.isError,
      isFetchNextPageError: query.isFetchNextPageError, hasNextPage: query.hasNextPage,
      isFetchingNextPage: query.isFetchingNextPage, fetchNextPage: () => { void query.fetchNextPage() }, refetch: () => { void query.refetch() },
    })
    const queryOverview = (filters: ActivityOverviewFilters, enabled = true) => useInfiniteQuery({
      queryKey: ['items', 'activityOverview', 'journal', filters], enabled, staleTime: 0, initialPageParam: 0,
      queryFn: ({ pageParam }) => api.getActivityOverview({ ...filters, offset: String(pageParam), limit: '10' }),
      getNextPageParam: page => page.journal.hasMore ? page.journal.offset + page.journal.titles.length : undefined,
    })
    return {
      useOverview(filters) {
        const query = queryOverview(filters)
        return state(query)
      },
      useAdditions(filters, enabled) {
        const query = useInfiniteQuery({ queryKey: ['items', 'activityOverview', 'additions', filters], enabled, initialPageParam: 0,
          queryFn: ({ pageParam }) => api.getActivityOverview({ ...filters, offset: String(pageParam), limit: '10' }),
          getNextPageParam: page => page.additions.hasMore ? page.additions.offset + page.additions.titles.length : undefined,
        })
        return { ...state(query), pages: (query.data?.pages ?? []).map(page => page.additions) }
      },
      useGenreHeaders(_filters, enabled, legacyHeaders = []) {
        return { pages: enabled ? [legacyHeaders] : [], isPending: false, isError: false, isFetchNextPageError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: () => {}, refetch: () => {} }
      },
      useGenreTitles(genre, _filters, enabled) {
        return { pages: enabled ? [genre.titles ?? []] : [], isPending: false, isError: false, isFetchNextPageError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: () => {}, refetch: () => {} }
      },
      useRecords(itemId, filters, scope) {
        const query = useInfiniteQuery({ queryKey: ['items', 'activityOverview', 'records', itemId, scope, filters], initialPageParam: 0,
          queryFn: ({ pageParam }) => api.getActivityOverviewRecords(itemId, { ...filters, scope, offset: String(pageParam), limit: '25' }),
          getNextPageParam: page => page.hasMore ? page.offset + page.records.length : undefined,
        })
        return state(query)
      },
    }
  }, [api])
}

export function ActivityOverviewPage() {
  const adapter = useLegacyActivityOverviewAdapter()
  return <ActivityOverviewContent adapter={adapter} />
}
