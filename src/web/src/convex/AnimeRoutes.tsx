import { SafeSelection } from './SafeSelection'
import { useGalleryParams } from './galleryParams'
import { useLibraryNavigate } from './useLibraryNavigate'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Clapperboard } from 'lucide-react'
import { ArtLightbox } from '@/components/ArtLightbox'
import { Button } from '@/components/ui/button'
import { normalizeBookCover } from './normalizeBookCover'
import { useAction, useMutation, usePaginatedQuery, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useLocation, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../../../..//convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { type ConvexBooksShellData } from '@/components/Layout'
import { ConvexLayout as Layout } from './ConvexLayout'
import { AnimeProgressControls } from './AnimeProgressControls'
import { GalleryResultsView, type GalleryCardItem } from '@/components/GalleryPresentation'
import { DetailPageFrame } from '@/pages/BookDetailPresentation'
import { ActivityTimelineView } from '@/components/ui/ActivityTimelineView'
import { useHub } from '@/lib/HubContext'
import { DetailNotesPresentation } from '@/components/DetailNotes'
import { AddDetailsModalView } from '@/components/AddDetailsModalView'
import { StarRating } from '@/components/StarRating'
import { StatusPopover } from '@/components/StatusPopover'
import { useExpectedGeneration, withExpectedGeneration } from './restoreLifecycle'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

type AnimeId = Id<'items'>
type AnimeCommandIntent = { type: 'mark_next'; seasonKey?: string } | { type: 'mark_only' | 'mark_through' | 'unmark'; episode: number; seasonKey?: string } | { type: 'log_completion' } | { type: 'correct_count'; value: number | null } | { type: 'start_new_run' } | { type: 'undo'; targetActionId: string }
function AnimeProgress({ id, totalEpisodes, movie }: { id: AnimeId; totalEpisodes: number | null; movie: boolean }) {
  const state = useQuery(api.anime.tracking, { id })
  const send = useMutation(api.anime.command)
  const revision = useRef(0)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pending = useRef(0)
  const [pendingCount, setPendingCount] = useState(0)
  const [completionUndoPending, setCompletionUndoPending] = useState(false)
  const completionUndoInFlight = useRef(false)
  const [sessionCompletions, setSessionCompletions] = useState<string[]>([])
  const [error, setError] = useState('')
  const [countEditing, setCountEditing] = useState(false); const [countDraft, setCountDraft] = useState(''); const [countError, setCountError] = useState('')
  const [retries, setRetries] = useState<Array<AnimeCommandIntent & { actionId: string; expectedRevision: number }>>([])
  useEffect(() => { if (state) revision.current = Math.max(revision.current, state.revision) }, [state?.revision])
  const perform = (input: AnimeCommandIntent & { actionId: string; expectedRevision?: number }) => {
    const isCompletionUndo = input.type === 'undo' && sessionCompletions.includes(input.targetActionId)
    if (isCompletionUndo) {
      if (completionUndoInFlight.current) return
      completionUndoInFlight.current = true
      setCompletionUndoPending(true)
    }
    pending.current++
    setPendingCount(pending.current)
    const run = async () => {
      const expectedRevision = input.expectedRevision ?? revision.current
      try {
        const result = await send({ id, command: { ...input, expectedRevision } as typeof input & { expectedRevision: number } })
        revision.current = Math.max(revision.current, result.revision)
        setRetries(commands => commands.filter(command => command.actionId !== input.actionId))
        if (input.type === 'correct_count') setCountEditing(false)
        if (input.type === 'log_completion') setSessionCompletions(ids => ids.includes(input.actionId) ? ids : [...ids, input.actionId])
        setError('')
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Could not save progress'
        setError(message); toast.error(message)
        setRetries(commands => commands.some(command => command.actionId === input.actionId)
          ? commands : [...commands, { ...input, expectedRevision }])
      } finally {
        if (isCompletionUndo) { completionUndoInFlight.current = false; setCompletionUndoPending(false) }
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
  return <><AnimeProgressControls itemId={String(id)} frontier={state.frontier} marks={state.marks.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, index) => from + index))} currentRevision={state.revision} movie={movie} tracked={state.tracked} onNewViewing={() => act({ type: 'start_new_run' })}
    totalEpisodes={totalEpisodes} completionCount={state.completionCount} explicitCompletionCount={state.explicitCompletionCount}
    actions={state.actions} sessionCompletions={sessionCompletions} pending={pendingCount > 0} completionUndoPending={completionUndoPending} error={error || undefined} countControl={<>{countEditing ? <form className="cmd-detail-count-editor" onSubmit={event => { event.preventDefault(); if (pendingCount > 0 || retries.length > 0) return; if (!/^\d+$/.test(countDraft.trim()) || !Number.isSafeInteger(Number(countDraft))) { setCountError('Enter a whole number of zero or more.'); return } act({ type: 'correct_count', value: Number(countDraft) }); setCountError('') }}><label className="sr-only" htmlFor={`anime-count-${id}`}>Total times</label><Input id={`anime-count-${id}`} type="number" min="0" value={countDraft} disabled={pendingCount > 0 || retries.length > 0} onChange={event => setCountDraft(event.target.value)} /><button type="submit" disabled={pendingCount > 0 || retries.length > 0}>Save</button><button type="button" disabled={pendingCount > 0 || retries.length > 0} onClick={() => setCountEditing(false)}>Cancel</button>{countError && <span role="alert">{countError}</span>}</form> : <button type="button" className="cmd-detail-count-value" aria-label="Correct completion count" disabled={pendingCount > 0} onClick={() => { setCountDraft(state.completionCount == null ? '' : String(state.completionCount)); setCountEditing(true) }}>{state.completionCount === null ? `Unknown total · ${state.explicitCompletionCount} explicit logs` : state.completionCount === 0 ? 'No completions logged' : state.completionCount === 1 ? 'Watched once' : state.completionCount === 2 ? 'Watched twice' : `Watched ${state.completionCount} times`}</button>}</>}
    onMarkNext={() => act({ type: 'mark_next' })}
    onManualAction={(type, episode) => act({ type, episode })}
    onLogCompletion={() => act({ type: 'log_completion' })}
    onUndo={targetActionId => act({ type: 'undo', targetActionId })}
    onRetry={retry ? () => perform(retry) : undefined} />
    </>
}

function AnimeHistory({ id }: { id: AnimeId }) {
  const result = usePaginatedQuery(api.anime.activityFor, { id }, { initialNumItems: 50 })
  const [expanded, setExpanded] = useState(true)
  const events = result.results.map(row => { const time = new Date(row._creationTime).toISOString(); return { id: row._id, itemId: String(id), eventType: row.meaning, eventTime: time, payload: { ...row.payload, category: row.category }, source: 'convex-anime', sourceId: null, createdAt: time } })
  return <ActivityTimelineView events={events} isLoading={result.status === 'LoadingFirstPage'} isError={false} onRetry={() => {}} expanded={expanded} onExpandedChange={setExpanded} hasMore={result.status === 'CanLoadMore'} onLoadMore={() => result.loadMore(50)} />
}

function AnimeArtwork({ item, onClose }: { item: NonNullable<FunctionReturnType<typeof api.anime.get>>; onClose: () => void }) {
  const removeArtwork = useMutation(api.animeArtwork.setArtwork)
  const saveCustom = useAction(api.animeCovers.saveCustom)
  const replaceRemote = useAction(api.animeCovers.replaceRemote)
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const intents = useRef(new Map<string, { id: string; revision: number }>())
  const token = (key: string) => {
    const existing = intents.current.get(key)
    if (existing) return existing
    const created = { id: crypto.randomUUID(), revision: item.coverRevision }
    intents.current.set(key, created)
    return created
  }
  const submit = async (choice: { kind: 'remote'; url: string } | { kind: 'provider' } | { kind: 'removed' } | { kind: 'custom'; file: File }) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (choice.kind === 'custom') {
        const jpeg = await normalizeBookCover(choice.file)
        const bytes = await jpeg.arrayBuffer()
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(byte => byte.toString(16).padStart(2, '0')).join('')
        const attempt = token(`custom:${digest}`)
        await saveCustom({ id: item._id, intentId: attempt.id, expectedRevision: attempt.revision, jpeg: bytes })
      } else {
        const attempt = token(JSON.stringify(choice))
        if (choice.kind === 'removed') await removeArtwork({ id: item._id, intentId: attempt.id, expectedRevision: attempt.revision, choice })
        else await replaceRemote({ id: item._id, intentId: attempt.id, expectedRevision: attempt.revision, choice })
      }
      onClose()
    } catch {
      setError('Artwork could not be saved. The previous artwork remains available; check the source and retry.')
    } finally {
      setBusy(false)
    }
  }
  let validUrl = false
  try { const parsed = new URL(url); validUrl = parsed.protocol === 'https:' && !parsed.username && !parsed.password } catch { /* incomplete URL */ }
  return <Dialog open onOpenChange={open => !open && !busy && onClose()}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>Change anime artwork</DialogTitle></header>
      <div className="saga-drawer-body">
        {item.coverUrl && <img src={item.coverUrl} alt="Current anime artwork" className="mx-auto max-h-48 max-w-full object-contain" />}
        <div className="saga-drawer-field"><label htmlFor="anime-art-url">HTTPS image URL</label><Input id="anime-art-url" type="url" value={url} disabled={busy} onChange={event => setUrl(event.target.value)} placeholder="https://…" /><Button type="button" variant="outline" disabled={busy || !validUrl} onClick={() => void submit({ kind: 'remote', url })}>Use image URL</Button></div>
        <div className="saga-drawer-field"><label htmlFor="anime-art-file">Upload image</label><Input id="anime-art-file" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => setFile(event.target.files?.[0] ?? null)} /><Button type="button" variant="outline" disabled={busy || !file} onClick={() => file && void submit({ kind: 'custom', file })}>Save uploaded artwork</Button></div>
        {item.source?.provider === 'kitsu' && <Button type="button" variant="outline" disabled={busy} onClick={() => void submit({ kind: 'provider' })}>Use Kitsu artwork</Button>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void submit({ kind: 'removed' })}>Remove artwork</Button>
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="saga-drawer-footer"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></footer>
    </DialogContent>
  </Dialog>
}


function AnimeDetail({ id }: { id: AnimeId }) {
  const item = useQuery(api.anime.get, { id })
  const enrich = useAction(api.animeEnrichment.enrich); const attempted = useRef<string | null>(null); const [enrichmentError, setEnrichmentError] = useState(false)
  useEffect(() => { if (item?.source?.provider !== 'kitsu' || attempted.current === String(id)) return; attempted.current = String(id); void enrich({ id }).catch(() => setEnrichmentError(true)) }, [id, item?.source?.provider, enrich])
  const update = useMutation(api.anime.updatePersonal); const edit = useMutation(api.anime.editDetails); const remove = useMutation(api.anime.remove)
  const navigate = useLibraryNavigate(); const location = useLocation(); const { setSelectedItemId, setDetailLayout } = useHub()
  const [editing, setEditing] = useState(false); const [artworkOpen, setArtworkOpen] = useState(false); const [lightbox, setLightbox] = useState(false); const coverButton = useRef<HTMLButtonElement>(null); const [error, setError] = useState(''); const revision = useRef(0)
  const owner = useRef<string | null>(null); useLayoutEffect(() => { owner.current = location.key; return () => { owner.current = null } }, [location.key])
  const intents = useRef(new Map<string, string>()); const intent = (key: string) => { if (!intents.current.has(key)) intents.current.set(key, crypto.randomUUID()); return intents.current.get(key)! }
  if (item === undefined) return <div className="p-5">Loading anime…</div>
  if (!item) return <DetailPageFrame onBack={() => navigate(`/anime${location.search}`)} onEdit={() => {}} showEdit={false}><p role="status">Anime not found.</p></DetailPageFrame>
  const personal = async (change: Parameters<typeof update>[0]['change']) => { try { await update({ id, intentId: intent(JSON.stringify(change)), change }); intents.current.delete(JSON.stringify(change)); setError(''); return true } catch { setError('Could not save this personal change. Check the current value and retry.'); return false } }
  return <DetailPageFrame onBack={() => { navigate(`/anime${location.search}`); setSelectedItemId(null); setDetailLayout('split') }} onEdit={() => { revision.current = item.detailsRevision; setEditing(true) }} overlays={<><ArtLightbox src={item.coverUrl} alt={item.title} open={lightbox} onClose={() => setLightbox(false)} returnFocusRef={coverButton} />{artworkOpen && <AnimeArtwork item={item} onClose={() => setArtworkOpen(false)} />}{editing && <AddDetailsModalView itemId={id} itemTitle={item.title} itemYear={item.year} category="anime" existingDetails={{ ...item.details, totalEpisodes: item.totalEpisodes }} itemTags={[]} coverImage={item.coverUrl} onChangeCover={() => { setEditing(false); setArtworkOpen(true) }} onClose={() => setEditing(false)} onSave={() => {}} onItemSave={() => {}} saveTogether={async input => {
    const d = input.details; const str = (key: string) => d[key] === null || typeof d[key] === 'string' ? d[key] as string | null : undefined
    const patch = { id, expectedRevision: revision.current, title: input.title, year: input.year, totalEpisodes: d.totalEpisodes === null || typeof d.totalEpisodes === 'number' ? d.totalEpisodes : undefined, details: { description: str('description'), studio: str('studio'), animeType: str('animeType'), sourceMaterial: str('sourceMaterial'), airingStatus: str('airingStatus') } }
    await edit({ ...patch, intentId: intent(JSON.stringify(patch)) })
  }} onDelete={async () => { await remove({ id }); if (owner.current === location.key) { setEditing(false); navigate(`/anime${location.search}`, { replace: true }); setSelectedItemId(null); setDetailLayout('split') } }} />}</>}>
    {error && <p role="alert">{error}</p>}{enrichmentError && <p role="status">Kitsu details unavailable. <button type="button" onClick={() => { setEnrichmentError(false); void enrich({ id }).catch(() => setEnrichmentError(true)) }}>Retry</button></p>}<header className="cmd-detail-hero"><div className="cmd-detail-identity"><div className="cmd-detail-cover-column"><button ref={coverButton} type="button" className="cmd-detail-cover" onClick={() => item.coverUrl && setLightbox(true)} disabled={!item.coverUrl} aria-label={item.coverUrl ? `View full-size cover for ${item.title}` : 'No cover artwork available'}>{item.coverUrl ? <><img src={item.coverUrl} alt="" /><span className="cmd-detail-cover-enlarge-cue" aria-hidden="true">⌕</span></> : <Clapperboard aria-hidden="true" />}</button></div><div className="cmd-detail-identity-text"><h1 className="cmd-detail-title">{item.title}</h1><div className="cmd-detail-meta">{item.year ? `${item.year} · ` : ''}Anime{item.totalEpisodes != null ? ` · ${item.totalEpisodes} episodes` : ''}</div><div className="cmd-detail-hero-controls"><StarRating className="cmd-detail-rating" value={item.rating} onChange={value => void personal({ field: 'rating', value, expected: item.rating })} size="md" showValue /><StatusPopover value={item.status} announceSelection={false} onSelect={value => { const status = (['watchlist', 'in_progress', 'completed', 'paused', 'dropped'] as const).find(candidate => candidate === value); if (status) void personal({ field: 'status', value: status, expected: item.status }) }} /></div></div></div></header>
    <details className="cmd-detail-reference"><summary>About</summary><div className="cmd-detail-about-content">{item.source?.canonicalUrl && <a className="cmd-detail-provider" href={item.source.canonicalUrl} target="_blank" rel="noopener noreferrer">{item.source.provider} ↗</a>}{item.details.description && <section><h3 className="cmd-detail-section-label">Synopsis</h3><p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed">{item.details.description}</p></section>}<details className="cmd-detail-subordinate"><summary>Anime facts</summary><dl className="grid grid-cols-[118px_1fr] gap-x-[18px] gap-y-[6px]">{[['Studio', item.details.studio], ['Type', item.details.animeType], ['Episodes', item.totalEpisodes], ['Source material', item.details.sourceMaterial], ['Airing status', item.details.airingStatus]].filter(([, value]) => value != null).map(([label, value]) => <div className="contents" key={String(label)}><dt className="cmd-detail-fact-label">{label}</dt><dd className="cmd-detail-fact-value">{String(value)}</dd></div>)}</dl></details></div></details>
    <section className="cmd-detail-personal" aria-label="Personal tracking"><div className="cmd-detail-tracking"><AnimeProgress key={id} id={id} totalEpisodes={item.totalEpisodes ?? null} movie={item.details.animeType?.toLowerCase() === 'movie'} /></div><DetailNotesPresentation key={`convex-anime:${id}`} itemId={id} ownerKey={`convex-anime:${id}`} value={item.note} send={async input => { if (!await personal({ field: 'note', value: input.notes, expected: input.expectedNotes ?? item.note })) throw new Error('Could not save personal notes.'); return {} }} /><label className="cmd-detail-revisit">Would watch again?<select value={item.revisit === null ? 'unknown' : item.revisit ? 'yes' : 'no'} onChange={event => void personal({ field: 'revisit', value: event.target.value === 'unknown' ? null : event.target.value === 'yes', expected: item.revisit })}><option value="yes">Yes</option><option value="no">No</option><option value="unknown">Undecided</option></select></label></section><section className="cmd-detail-activity"><div className="cmd-detail-activity-scroll max-h-[320px] overflow-y-auto pt-2"><AnimeHistory id={id} /></div></section>
  </DetailPageFrame>
}

function AnimeGallery() {
  const expectedGeneration = useExpectedGeneration()
  const gallery = useGalleryParams()
  const rowsPage = usePaginatedQuery(api.anime.list, gallery, { initialNumItems: 50 })
  const rows = rowsPage.results
  const create = useMutation(api.anime.create)
  const location = useLocation(); const navigate = useLibraryNavigate(); const { setSelectedItemId, selectedItemId, viewMode } = useHub()
  const [adding, setAdding] = useState(false)
  const [providerOpen, setProviderOpen] = useState(false)
  const [finding, setFinding] = useState(false); const [find, setFind] = useState('')
  const [imageErrors, setImageErrors] = useState<Set<string>>(new Set())
  const matches = useQuery(api.anime.search, finding && find.trim() ? { text: find.trim() } : 'skip')
  const [title, setTitle] = useState(''); const [total, setTotal] = useState(''); const [year, setYear] = useState(''); const [addingBusy, setAddingBusy] = useState(false)
  const routeOwner = useRef<string | null>(null); useLayoutEffect(() => { routeOwner.current = location.key; setAdding(false); setFinding(false); setProviderOpen(false); setAddingBusy(false); return () => { routeOwner.current = null } }, [location.key])
  const retryIntentId = useRef<string | null>(null)
  const { id } = useParams()
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])
  const hasItems = useQuery(api.runtime.categoryHasItems, gallery.status ? {category:'anime'} : 'skip')
  const items: GalleryCardItem[] = (rows ?? []).map(row => ({ id: row._id, category: 'anime', title: row.title, year: row.year ?? null, status: row.status, rating: row.rating, coverImage: row.galleryCoverUrl ?? null, galleryProgress: row.galleryProgress }))
  const shell: ConvexBooksShellData = { itemCount: rows?.length ?? 0, categoryCounts: { books: 0, anime: rows?.length ?? 0, movies: 0, series: 0, games: 0 }, onAdd: () => setProviderOpen(true), addLabel: 'Search Kitsu', onSearch: () => setFinding(true), findLabel: 'Find in anime', manualLabel: 'Add manually', onManualAdd: () => setAdding(true) }
  const add = async () => { if (addingBusy) return; const owner = location.key; retryIntentId.current ??= crypto.randomUUID(); setAddingBusy(true); try { const result = await create(withExpectedGeneration({ title, year: year ? Number(year) : null, totalEpisodes: total ? Number(total) : null, intentId: retryIntentId.current }, expectedGeneration)); if (routeOwner.current === owner) { retryIntentId.current = null; setAdding(false); setTitle(''); setTotal(''); setYear(''); navigate(`/anime/${result.id}${location.search}`) } } catch (error) { if (routeOwner.current === owner) toast.error(error instanceof Error ? error.message : 'Could not add anime') } finally { if (routeOwner.current === owner) setAddingBusy(false) } }
  return <><Layout convexBooks={shell} overrideContent={<div className="flex h-full min-h-0 flex-1 flex-col min-w-0"><div className="flex flex-wrap items-center gap-2 px-3 pt-2 md:px-5" aria-label="Anime actions"><div className="ml-auto flex flex-wrap gap-2"><button type="button" className="cmd-detail-disclosure" onClick={() => setFinding(true)}>Find in anime</button><button type="button" className="cmd-detail-disclosure" onClick={() => setProviderOpen(true)}>Search Kitsu</button><button type="button" className="cmd-detail-disclosure" onClick={() => setAdding(true)}>Add manually</button></div></div><GalleryResultsView items={items} isLoading={rowsPage.status === 'LoadingFirstPage' || (Boolean(gallery.status) && hasItems === undefined)} isFetching={rowsPage.status === 'LoadingMore'} error={null} viewMode={viewMode} selectedItemId={selectedItemId} activeCategory="anime" showFilteredEmpty={Boolean(gallery.status) && hasItems === true} imgErrors={imageErrors} onOpen={item => navigate(`/anime/${item.id}${location.search}`)} onImgError={itemId => setImageErrors(current => new Set(current).add(itemId))} onRetry={() => {}} onAdd={() => setAdding(true)} onClearFilter={() => { const params = new URLSearchParams(location.search); params.delete('status'); navigate({ pathname: '/anime', search: params.toString() ? `?${params}` : '' }, { replace: true }) }} />{rowsPage.status === 'CanLoadMore' && <button type="button" className="cmd-detail-disclosure mx-auto my-3" onClick={() => rowsPage.loadMore(50)}>Load more anime</button>}</div>} detailContent={id ? <SafeSelection key={id} id={id} category="anime"><AnimeDetail id={id as AnimeId} /></SafeSelection> : undefined} />
    {providerOpen && <AnimeProviderDialog key={location.key} onClose={() => setProviderOpen(false)} onManual={() => { setProviderOpen(false); setAdding(true) }} onOpen={itemId => { setProviderOpen(false); navigate(`/anime/${itemId}${location.search}`) }} />}
    {finding && <Dialog open onOpenChange={open => { if (!open) { setFinding(false); setFind('') } }}><DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground"><header className="saga-drawer-head"><DialogTitle>Find in your anime</DialogTitle></header><div className="saga-drawer-body"><label htmlFor="anime-find">Find a title in your library</label><Input id="anime-find" maxLength={120} value={find} onChange={event => setFind(event.target.value)} autoFocus />{matches?.map(row => <button key={row._id} type="button" className="w-full rounded-md border border-border p-3 text-left" onClick={() => { setFinding(false); setFind(''); navigate(`/anime/${row._id}${location.search}`) }}><strong>{row.title}</strong><span className="ml-2 text-xs text-muted-foreground">{row.year ?? 'Year unknown'} · {row.status} · {row.source?.provider === 'manual' || !row.source?.id ? 'Manual entry' : `${row.source.provider} ${row.source.id}`}</span></button>)}{matches?.length === 0 && find.trim() && <p role="status">No matching anime. You can add one manually.</p>}</div></DialogContent></Dialog>}
    {adding && <div className="fixed inset-0 z-50 grid place-items-center bg-background/70 p-4" role="presentation"><form className="w-full max-w-sm space-y-3 rounded-lg border border-border bg-background p-5 text-foreground shadow-xl" onSubmit={event => { event.preventDefault(); void add() }}><h2 className="text-base font-semibold">Add anime</h2><label className="block text-sm">Title<input className="mt-1 w-full rounded border border-border bg-background p-2 text-foreground" value={title} disabled={addingBusy} onChange={event => { retryIntentId.current = null; setTitle(event.target.value) }} required maxLength={500} /></label><label className="block text-sm">Year<input type="number" min="1" max="9999" className="mt-1 w-full rounded border border-border bg-background p-2 text-foreground" value={year} disabled={addingBusy} onChange={event => { retryIntentId.current = null; setYear(event.target.value) }} /></label><label className="block text-sm">Episode total<input type="number" min="1" max="10000" className="mt-1 w-full rounded border border-border bg-background p-2 text-foreground" value={total} disabled={addingBusy} onChange={event => { retryIntentId.current = null; setTotal(event.target.value) }} /></label><div className="flex justify-end gap-2"><button type="button" className="cmd-detail-edit" disabled={addingBusy} onClick={() => { retryIntentId.current = null; setAdding(false) }}>Cancel</button><button type="submit" className="cmd-detail-edit" disabled={addingBusy || !title.trim()}>Add anime</button></div></form></div>}</>
}

function AnimeProviderDialog({ onClose, onManual, onOpen }: { onClose: () => void; onManual: () => void; onOpen: (id: string) => void }) {
  const expectedGeneration = useExpectedGeneration()
  const [text, setText] = useState(''); const [results, setResults] = useState<FunctionReturnType<typeof api.animeProvider.search>>([]); const [busy, setBusy] = useState(false); const [searched, setSearched] = useState(false); const [error, setError] = useState('')
  const search = useAction(api.animeProvider.search); const create = useMutation(api.anime.create); const matches = useQuery(api.anime.providerMatches, { ids: results.map(row => row.id) }); const sequence = useRef(0); const intents = useRef(new Map<string, string>())
  useLayoutEffect(() => () => { sequence.current++ }, [])
  const runSearch = async () => { const owner = ++sequence.current; setBusy(true); setError(''); try { const rows = await search({ text: text.trim() }); if (owner === sequence.current) { setResults(rows); setSearched(true) } } catch { if (owner === sequence.current) setError('Kitsu search failed. Retry or enter manually.') } finally { if (owner === sequence.current) setBusy(false) } }
  const select = async (row: FunctionReturnType<typeof api.animeProvider.search>[number]) => { const existing = matches?.find(match => match.id === row.id); if (existing) { onOpen(String(existing.itemId)); return } const owner = sequence.current; const intentId = intents.current.get(row.id) ?? crypto.randomUUID(); intents.current.set(row.id, intentId); setBusy(true); setError(''); try { const result = await create(withExpectedGeneration({ title: row.title, year: row.year, totalEpisodes: row.details.totalEpisodes, intentId, provider: { id: row.id, canonicalUrl: row.canonicalUrl, ...(row.posterUrl ? { posterUrl: row.posterUrl } : {}), details: row.details } }, expectedGeneration)); if (owner === sequence.current) onOpen(String(result.id)) } catch { if (owner === sequence.current) setError('Could not add this anime. Retry or enter manually.') } finally { if (owner === sequence.current) setBusy(false) } }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}><DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground"><header className="saga-drawer-head"><DialogTitle>Search Kitsu</DialogTitle></header><div className="saga-drawer-body"><div className="saga-drawer-field"><label htmlFor="anime-provider-search">Search Kitsu</label><div className="flex gap-2"><Input id="anime-provider-search" maxLength={120} value={text} disabled={busy} onChange={event => { sequence.current++; setText(event.target.value); setResults([]); setSearched(false); setError('') }} onKeyDown={event => { if (event.key === 'Enter' && text.trim() && !busy) { event.preventDefault(); void runSearch() } }} /><button type="button" className="cmd-detail-edit" disabled={busy || !text.trim()} onClick={() => void runSearch()}>{busy ? 'Working…' : 'Search'}</button></div></div>{results.map(row => <button key={row.id} type="button" disabled={busy} className="w-full rounded-md border border-border p-3 text-left" onClick={() => void select(row)}><strong className="block">{row.title}</strong><span className="block text-xs text-muted-foreground">{row.year ?? 'Year unavailable'} · Kitsu · {row.id}</span>{matches?.some(match => match.id === row.id) && <span className="block text-xs text-muted-foreground">In your library · Open item</span>}</button>)}{searched && !results.length && <p role="status">No Kitsu results. Try another search or add manually.</p>}{error && <p role="alert">{error}</p>}</div><footer className="saga-drawer-footer"><button type="button" className="cmd-detail-edit" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="cmd-detail-edit" disabled={busy} onClick={onManual}>Enter manually</button></footer></DialogContent></Dialog>
}

export function AnimeRoute() { return <AnimeGallery /> }
