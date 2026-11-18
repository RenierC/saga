import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { ChevronRight, Film } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getCategoryLabel } from '@/lib/categories'
import { useLibraryRuntime } from '@/lib/libraryRuntime'
import type { ActivityOverview, ActivityOverviewTransportQuery } from '@/lib/sagaApi'
import { PeriodPicker } from '@/components/activityOverview/PeriodPicker'
import { localKey, periodBounds, type PeriodMode } from '@/components/activityOverview/period'
import '@/styles/activityOverview.css'

type Identity = ActivityOverview['genreCoverage']['genres'][number]['titles'][number]
type Title = ActivityOverview['journal']['titles'][number]
const categories = ['movies', 'series', 'anime', 'books', 'games'] as const
const modes: { key: PeriodMode; label: string }[] = [{ key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }, { key: 'year', label: 'Year' }, { key: 'all', label: 'All time' }]

function Cover({ item }: { item: Identity }) {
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

function Records({ item, filters, scope = 'activity' }: { item: Identity; filters: ActivityOverviewTransportQuery; scope?: 'activity' | 'additions' }) {
  const { api } = useLibraryRuntime()
  const query = useInfiniteQuery({
    queryKey: ['items', 'activityOverview', 'records', item.itemId, scope, filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.getActivityOverviewRecords(item.itemId, { ...filters, scope, offset: String(pageParam), limit: '25' }),
    getNextPageParam: page => page.hasMore ? page.offset + page.records.length : undefined,
  })
  if (query.isPending) return <p className="activity-subtle">Loading records…</p>
  if (query.isError && !query.data) return <p role="alert">Could not load records. <button className="activity-link" onClick={() => query.refetch()}>Retry</button></p>
  return <div className="activity-records">
    {query.data?.pages.flatMap(page => page.records).map(record => <div className="activity-record" key={record.id}><time>{dateText(record.recordedAt)}</time><span>{record.description}{recordContext(record.context) && <small className="activity-record-context">{recordContext(record.context)}</small>}</span></div>)}
    {query.data?.pages[0].total === 0 && <p>No records in this period.</p>}
    {query.isFetchNextPageError && <p role="alert">Could not load more records. <button className="activity-link" onClick={() => query.fetchNextPage()}>Retry</button></p>}
    {query.hasNextPage && !query.isFetchNextPageError && <button className="activity-link" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>{query.isFetchingNextPage ? 'Loading…' : 'Load more records'}</button>}
    <Link className="activity-link" to={`/${item.category}/${item.itemId}`}>View title</Link>
  </div>
}

function JournalRow({ item, filters, scope = 'activity' }: { item: Title; filters: ActivityOverviewTransportQuery; scope?: 'activity' | 'additions' }) {
  const [open, setOpen] = useState(false)
  return <div className="activity-row-wrap"><button className="activity-journal-row" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} records for ${item.title}`} onClick={() => setOpen(!open)}>
    <Cover item={item} /><span className="activity-title"><strong>{item.title}</strong><small>{getCategoryLabel(item.category)}</small></span>
    <span className="activity-summary">{item.records[0]?.description}</span><span className="activity-dates">{dateText(item.latestRecordedAt)}<small>{item.recordCount} {item.recordCount === 1 ? 'record' : 'records'}</small></span><ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={15} />
  </button>{open && <Records item={item} filters={filters} scope={scope} />}</div>
}

function GenreTitle({ item, filters }: { item: Identity; filters: ActivityOverviewTransportQuery }) {
  const [open, setOpen] = useState(false)
  return <div className="activity-genre-title"><button aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} records for ${item.title}`} onClick={() => setOpen(!open)}><Cover item={item} /><span className="activity-title"><strong>{item.title}</strong><small>{getCategoryLabel(item.category)} · {item.rating === null ? 'Unrated' : `Saved rating ${item.rating}/10`}</small></span><ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={15} /></button>{open && <Records item={item} filters={filters} />}</div>
}

function GenreRow({ genre, filters }: { genre: ActivityOverview['genreCoverage']['genres'][number]; filters: ActivityOverviewTransportQuery }) {
  const [open, setOpen] = useState(false)
  const [visible, setVisible] = useState(10)
  const { appreciation } = genre
  return <div className="activity-genre"><button className="activity-genre-button" aria-expanded={open} onClick={() => setOpen(!open)}><span><strong>{genre.genre}</strong><small>{appreciation.meanRating === null ? 'No saved ratings' : `Current saved mean ${Number(appreciation.meanRating.toFixed(1))}/10`} · {appreciation.ratedCount} rated · {appreciation.unratedCount} unrated</small></span><span className="activity-genre-count">{genre.titleCount} {genre.titleCount === 1 ? 'title' : 'titles'} <ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={15} /></span></button>
    {open && <div className="activity-genre-titles">{genre.titles.slice(0, visible).map(item => <GenreTitle key={item.itemId} item={item} filters={filters} />)}{visible < genre.titles.length && <button className="activity-link" onClick={() => setVisible(visible + 10)}>Show more titles</button>}</div>}
  </div>
}

function Additions({ filters, count }: { filters: ActivityOverviewTransportQuery; count: number }) {
  const [open, setOpen] = useState(false)
  const { api } = useLibraryRuntime()
  const query = useInfiniteQuery({ queryKey: ['items', 'activityOverview', 'additions', filters], enabled: open, initialPageParam: 0,
    queryFn: ({ pageParam }) => api.getActivityOverview({ ...filters, offset: String(pageParam), limit: '10' }),
    getNextPageParam: page => page.additions.hasMore ? page.additions.offset + page.additions.titles.length : undefined,
  })
  return <section className="activity-additions"><button className="activity-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={16} /> Also added to library ({count})</button>
    {open && <div>{query.isPending ? <p>Loading additions…</p> : query.isError && !query.data ? <p role="alert">Could not load additions. <button className="activity-link" onClick={() => query.refetch()}>Retry</button></p> : <><p className="activity-subtle">{query.data?.pages[0].additions.total} titles added</p><div className="activity-panel">{query.data?.pages.flatMap(page => page.additions.titles).map(item => <JournalRow key={item.itemId} item={item} filters={filters} scope="additions" />)}</div>{query.isFetchNextPageError && <p role="alert">Could not load more additions.</p>}{query.hasNextPage && <button className="activity-link" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>{query.isFetchingNextPage ? 'Loading…' : query.isFetchNextPageError ? 'Retry' : 'Load more additions'}</button>}</>}</div>}
  </section>
}

export function ActivityOverviewPage() {
  const [mode, setMode] = useState<PeriodMode>('month')
  const [dateKey, setDateKey] = useState(() => localKey(new Date()))
  const [category, setCategory] = useState<(typeof categories)[number] | 'all'>('all')
  const { api } = useLibraryRuntime()
  const filters: ActivityOverviewTransportQuery = { ...periodBounds(mode, dateKey), ...(category === 'all' ? {} : { category }) }
  const query = useInfiniteQuery({ queryKey: ['items', 'activityOverview', 'journal', filters], staleTime: 0, initialPageParam: 0,
    queryFn: ({ pageParam }) => api.getActivityOverview({ ...filters, offset: String(pageParam), limit: '10' }),
    getNextPageParam: page => page.journal.hasMore ? page.journal.offset + page.journal.titles.length : undefined,
  })
  const overview = query.data?.pages[0]
  const titles = query.data?.pages.flatMap(page => page.journal.titles) ?? []
  return <div className="activity-scroll"><main className="activity-page">
    <header className="activity-header"><h1>Activity</h1></header>
    <div className="activity-filters"><div className="activity-period"><div className="activity-modes" role="group" aria-label="Period">{modes.map(option => <button key={option.key} aria-pressed={mode === option.key} onClick={() => setMode(option.key)}>{option.label}</button>)}</div><PeriodPicker mode={mode} dateKey={dateKey} onChange={setDateKey} /></div>
      <div className="activity-categories"><div role="group" aria-label="Media category"><button aria-pressed={category === 'all'} onClick={() => setCategory('all')}>All</button>{categories.map(key => <button key={key} aria-pressed={category === key} onClick={() => setCategory(key)}>{getCategoryLabel(key)}</button>)}</div></div></div>
    <a className="activity-jump" href="#genre-breakdown">Jump to genres ↓</a>
    {query.isPending ? <p className="activity-message">Loading activity…</p> : query.isError && !overview ? <p className="activity-message" role="alert">Could not load activity. <button className="activity-link" onClick={() => query.refetch()}>Retry</button></p> : overview && <>
      <div className="activity-totals"><span><strong>{overview.totals.episodeMarksAdded}</strong> retained episode marks</span><span><strong>{overview.totals.completionLogs}</strong> completion logs</span><span><strong>{overview.totals.completedStatusRecords}</strong> Completed status changes</span><span><strong>{overview.totals.progressRecords}</strong> progress changes</span></div>
      <div className="activity-columns"><section id="on-record" tabIndex={-1}><div className="activity-section-heading"><h2>On record</h2><small>{titles.length} of {overview.journal.total} titles</small></div><div className="activity-panel">{titles.length ? titles.map(item => <JournalRow key={item.itemId} item={item} filters={filters} />) : <p className="activity-empty">No records for these filters. Try another period or All time.</p>}</div>{query.isFetchNextPageError && <p role="alert">Could not load more titles.</p>}{query.hasNextPage && <button className="activity-link activity-more" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>{query.isFetchingNextPage ? 'Loading…' : query.isFetchNextPageError ? 'Retry' : 'Load more'}</button>}<Additions filters={filters} count={overview.additions.total} /></section>
      <section id="genre-breakdown" tabIndex={-1}><div className="activity-section-heading"><h2>Genre breakdown</h2><a className="activity-back" href="#on-record">Back to records ↑</a></div><div className="activity-genre-panel"><p className="activity-subtle">Distinct titles with recorded evidence · current saved ratings</p>{overview.genreCoverage.genres.length ? overview.genreCoverage.genres.map(genre => <GenreRow key={genre.genre} genre={genre} filters={filters} />) : <p className="activity-empty">{overview.genreCoverage.eligibleTitleCount ? "These titles have no saved genres yet." : "No genre breakdown for these filters yet."}</p>}<p className="activity-subtle">{overview.genreCoverage.missingGenreTitleCount} of {overview.genreCoverage.eligibleTitleCount} titles with recorded progress or completion have no saved genres.</p><details><summary>About these figures</summary><p>Genres include titles with retained episode marks, positive recorded positions or completion evidence; not every recorded change qualifies. A title can appear in more than one genre. Ratings are currently saved ratings; missing genres and unrated titles do not mean dislike.</p><p>Marks and positions record when an update was made, not necessarily when you experienced it. Page and hour totals are not available.</p></details></div></section></div>
    </>}
  </main></div>
}
