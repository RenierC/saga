import { useEffect, useRef, useState } from 'react'
import { Clapperboard } from 'lucide-react'
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../../../..//convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { Layout, type ConvexBooksShellData } from '@/components/Layout'
import { AnimeProgressControls } from '@/components/AnimeProgressControls'
import { GalleryResultsView, type GalleryCardItem } from '@/components/GalleryPresentation'
import { DetailPageFrame } from '@/pages/BookDetailPresentation'
import { ActivityTimelineView } from '@/components/ui/ActivityTimelineView'
import { useHub } from '@/lib/HubContext'

type AnimeId = Id<'items'>
type AnimeCommandIntent = { type: 'mark_next'; seasonKey?: string } | { type: 'mark_only' | 'mark_through' | 'unmark'; episode: number; seasonKey?: string } | { type: 'log_completion' } | { type: 'start_new_run' } | { type: 'undo'; targetActionId: string }
function AnimeProgress({ id, totalEpisodes }: { id: AnimeId; totalEpisodes: number | null }) {
  const state = useQuery(api.anime.tracking, { id })
  const send = useMutation(api.anime.command)
  const revision = useRef(0)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pending = useRef(0)
  const [pendingCount, setPendingCount] = useState(0)
  const [error, setError] = useState('')
  const [retries, setRetries] = useState<Array<AnimeCommandIntent & { actionId: string; expectedRevision: number }>>([])
  useEffect(() => { if (state) revision.current = Math.max(revision.current, state.revision) }, [state?.revision])
  const perform = (input: AnimeCommandIntent & { actionId: string; expectedRevision?: number }) => {
    pending.current++
    setPendingCount(pending.current)
    const run = async () => {
      const expectedRevision = input.expectedRevision ?? revision.current
      try {
        const result = await send({ id, command: { ...input, expectedRevision } as typeof input & { expectedRevision: number } })
        revision.current = Math.max(revision.current, result.revision)
        setRetries(commands => commands.filter(command => command.actionId !== input.actionId))
        setError('')
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Could not save progress'
        setError(message); toast.error(message)
        setRetries(commands => commands.some(command => command.actionId === input.actionId)
          ? commands : [...commands, { ...input, expectedRevision }])
      } finally {
        pending.current = Math.max(0, pending.current - 1)
        setPendingCount(pending.current)
      }
    }
    const result = queue.current.then(run, run)
    queue.current = result.then(() => undefined, () => undefined)
  }
  const act = (input: AnimeCommandIntent) => {
    if (!state) return
    const scoped = input.type === 'mark_next' || input.type === 'mark_only' || input.type === 'mark_through' || input.type === 'unmark'
      ? { ...input, seasonKey: state.activeRun?.activeSeasonKey ?? 'anime:main' } : input
    perform({ ...scoped, actionId: crypto.randomUUID() })
  }
  if (state === undefined) return <div className="cmd-series-progress-compact">Loading progress…</div>
  if (!state) return null
  const retry = retries[retries.length - 1]
  return <><AnimeProgressControls itemId={String(id)} frontier={state.frontier} marks={state.marks.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, index) => from + index))} currentRevision={state.revision} episodeDisabled={Boolean(state.activeRun?.endedAt)}
    totalEpisodes={totalEpisodes} completionCount={state.completionCount} explicitCompletionCount={state.explicitCompletionCount}
    actions={state.actions} pending={pendingCount > 0} error={error || undefined}
    onMarkNext={() => act({ type: 'mark_next' })}
    onManualAction={(type, episode) => act({ type, episode })}
    onLogCompletion={() => act({ type: 'log_completion' })}
    onUndo={targetActionId => act({ type: 'undo', targetActionId })}
    onRetry={retry ? () => perform(retry) : undefined} />
    {state.activeRun?.endedAt && <button type="button" className="cmd-detail-edit" disabled={pendingCount > 0} onClick={() => act({ type: 'start_new_run' })}>New viewing</button>}</>
}

function AnimeHistory({ id }: { id: AnimeId }) {
  const result = usePaginatedQuery(api.anime.activityFor, { id }, { initialNumItems: 50 })
  const [expanded, setExpanded] = useState(true)
  const events = result.results.map(row => { const time = new Date(row._creationTime).toISOString(); return { id: row._id, itemId: String(id), eventType: row.meaning, eventTime: time, payload: { ...row.payload, category: row.category }, source: 'convex-anime', sourceId: null, createdAt: time } })
  return <ActivityTimelineView events={events} isLoading={result.status === 'LoadingFirstPage'} isError={false} onRetry={() => {}} expanded={expanded} onExpandedChange={setExpanded} hasMore={result.status === 'CanLoadMore'} onLoadMore={() => result.loadMore(50)} />
}

function AnimeDetail({ id }: { id: AnimeId }) {
  const item = useQuery(api.anime.get, { id })
  const navigate = useNavigate(); const location = useLocation()
  if (item === undefined) return <div className="p-5">Loading anime…</div>
  return <DetailPageFrame onBack={() => navigate(`/anime${location.search}`)} onEdit={() => {}} showEdit={false}>
    {!item ? <p role="status">Anime not found.</p> : <><header className="cmd-detail-hero"><div className="cmd-detail-identity"><div className="cmd-detail-cover-column"><div className="cmd-detail-cover" aria-label="Anime artwork unavailable"><Clapperboard aria-hidden="true" /></div></div><div className="cmd-detail-identity-text"><h1 className="cmd-detail-title">{item.title}</h1><div className="cmd-detail-meta">{item.year ? `${item.year} · ` : ''}Anime · {item.totalEpisodes ? `${item.totalEpisodes} episodes` : 'Episode total unknown'}</div></div></div></header><section className="cmd-detail-personal" aria-label="Personal tracking"><div className="cmd-detail-tracking"><AnimeProgress key={id} id={id} totalEpisodes={item.totalEpisodes ?? null} /></div></section><section className="cmd-detail-activity"><div className="cmd-detail-activity-scroll max-h-[320px] overflow-y-auto pt-2"><AnimeHistory id={id} /></div></section></>}
  </DetailPageFrame>
}

function AnimeGallery() {
  const rowsPage = usePaginatedQuery(api.anime.list, {}, { initialNumItems: 50 })
  const rows = rowsPage.results
  const create = useMutation(api.anime.create)
  const location = useLocation(); const navigate = useNavigate(); const { setSelectedItemId, selectedItemId, viewMode } = useHub()
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState(''); const [total, setTotal] = useState(''); const [year, setYear] = useState('')
  const retryIntentId = useRef<string | null>(null)
  const { id } = useParams()
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])
  const items: GalleryCardItem[] = (rows ?? []).map(row => ({ id: row._id, category: 'anime', title: row.title, year: row.year ?? null, status: row.status, rating: row.rating, coverImage: null }))
  const shell: ConvexBooksShellData = { itemCount: rows?.length ?? 0, categoryCounts: { books: 0, anime: rows?.length ?? 0, movies: 0, series: 0, games: 0 }, onAdd: () => setAdding(true), onSearch: () => setAdding(true) }
  const add = async () => { retryIntentId.current ??= crypto.randomUUID(); try { const result = await create({ title, year: year ? Number(year) : null, totalEpisodes: total ? Number(total) : null, intentId: retryIntentId.current }); retryIntentId.current = null; setAdding(false); setTitle(''); setTotal(''); setYear(''); navigate(`/anime/${result.id}${location.search}`) } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not add anime') } }
  return <><Layout convexBooks={shell} overrideContent={<div className="flex h-full min-h-0 flex-1 flex-col min-w-0"><GalleryResultsView items={items} isLoading={rowsPage.status === 'LoadingFirstPage'} isFetching={rowsPage.status === 'LoadingMore'} error={null} viewMode={viewMode} selectedItemId={selectedItemId} activeCategory="anime" showFilteredEmpty={false} imgErrors={new Set()} onOpen={item => navigate(`/anime/${item.id}${location.search}`)} onImgError={() => {}} onRetry={() => {}} onAdd={() => setAdding(true)} onClearFilter={() => {}} />{rowsPage.status === 'CanLoadMore' && <button type="button" className="cmd-detail-disclosure mx-auto my-3" onClick={() => rowsPage.loadMore(50)}>Load more anime</button>}</div>} detailContent={id ? <AnimeDetail id={id as AnimeId} /> : undefined} />
    {adding && <div className="fixed inset-0 z-50 grid place-items-center bg-background/70 p-4" role="presentation"><form className="w-full max-w-sm space-y-3 rounded-lg border border-border bg-background p-5 shadow-xl" onSubmit={event => { event.preventDefault(); void add() }}><h2 className="text-base font-semibold">Add anime</h2><label className="block text-sm">Title<input className="mt-1 w-full rounded border border-border bg-background p-2" value={title} onChange={event => { retryIntentId.current = null; setTitle(event.target.value) }} required maxLength={500} /></label><label className="block text-sm">Year<input type="number" min="1" max="9999" className="mt-1 w-full rounded border border-border bg-background p-2" value={year} onChange={event => { retryIntentId.current = null; setYear(event.target.value) }} /></label><label className="block text-sm">Episode total<input type="number" min="1" max="10000" className="mt-1 w-full rounded border border-border bg-background p-2" value={total} onChange={event => { retryIntentId.current = null; setTotal(event.target.value) }} /></label><div className="flex justify-end gap-2"><button type="button" className="cmd-detail-edit" onClick={() => { retryIntentId.current = null; setAdding(false) }}>Cancel</button><button type="submit" className="cmd-detail-edit" disabled={!title.trim()}>Add anime</button></div></form></div>}</>
}

export function AnimeRoute() { return <AnimeGallery /> }
