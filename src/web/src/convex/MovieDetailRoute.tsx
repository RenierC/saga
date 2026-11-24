import { useLibraryNavigate } from './useLibraryNavigate'
import { useEffect, useRef, useState } from 'react'
import { useAction, useMutation, usePaginatedQuery, useQuery } from 'convex/react'
import { useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { type FunctionReturnType } from 'convex/server'
import { api } from '../../../../convex/_generated/api'
import { type Id } from '../../../../convex/_generated/dataModel'
import { StarRating } from '@/components/StarRating'
import { StatusPopover } from '@/components/StatusPopover'
import { DetailNotesPresentation } from '@/components/DetailNotes'
import { ActivityTimelineView } from '@/components/ui/ActivityTimelineView'
import { ArtLightbox } from '@/components/ArtLightbox'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { AddDetailsModalView } from '@/components/AddDetailsModalView'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailPageFrame, type BookPresentationItem } from '@/pages/BookDetailPresentation'
import { MovieDetailPresentation, type MovieReferenceData } from '@/pages/MovieDetailPresentation'
import { useHub } from '@/lib/HubContext'
import { normalizeBookCover } from './normalizeBookCover'

type MovieId = Id<'items'>
const asMovieId = (id: string) => id as MovieId

type Movie = NonNullable<FunctionReturnType<typeof api.movies.get>>
type MovieEditableDetails = { year?: number | null; runtime?: number | null; director?: string | null; plot?: string | null; genres?: string[] | null }

function editableMovieDetails(values: Record<string, unknown>): MovieEditableDetails {
  const result: MovieEditableDetails = {}
  for (const key of ['year', 'runtime'] as const) {
    const value = values[key]
    if (value === null || typeof value === 'number') result[key] = value
  }
  for (const key of ['director', 'plot'] as const) {
    const value = values[key]
    if (value === null || typeof value === 'string') result[key] = value
  }
  const genres = values.genres
  if (genres === null || (Array.isArray(genres) && genres.every(value => typeof value === 'string'))) result.genres = genres
  return result
}

function MovieHistory({ id }: { id: MovieId }) {
  const result = usePaginatedQuery(api.movies.activityFor, { id }, { initialNumItems: 50 })
  const [expanded, setExpanded] = useState(false)
  const events = result.results.map(row => {
    const time = new Date(row._creationTime).toISOString()
    return { id: row._id, itemId: String(id), eventType: row.meaning, eventTime: time, payload: { ...row.payload, category: row.category }, source: 'convex-movies', sourceId: null, createdAt: time }
  })
  return <ActivityTimelineView events={events} isLoading={result.status === 'LoadingFirstPage'} isError={false} onRetry={() => {}} expanded={expanded} onExpandedChange={setExpanded} hasMore={result.status === 'CanLoadMore'} onLoadMore={() => result.loadMore(50)} />
}

type MovieArtworkChoice = { kind: 'remote'; url: string } | { kind: 'provider' } | { kind: 'removed' } | { kind: 'custom'; file: File }

function MovieArtworkEditor({ movie, onClose }: { movie: Movie; onClose: () => void }) {
  const setArtwork = useMutation(api.movies.setArtwork)
  const saveCustom = useAction(api.movieCovers.saveCustom)
  const [remoteUrl, setRemoteUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const owner = useRef(String(movie._id))
  owner.current = String(movie._id)
  const intents = useRef(new Map<string, string>())
  const lastAttempt = useRef<{ choice: MovieArtworkChoice; expectedRevision: number; intentId: string } | null>(null)
  const revision = movie.coverRevision ?? 0
  const submit = async (choice: MovieArtworkChoice, retry?: { choice: MovieArtworkChoice; expectedRevision: number; intentId: string }) => {
    if (busy) return
    const target = String(movie._id)
    const expectedRevision = retry?.expectedRevision ?? revision
    setBusy(true); setError('')
    try {
      let jpeg: ArrayBuffer | undefined
      if (choice.kind === 'custom') jpeg = await (await normalizeBookCover(choice.file)).arrayBuffer()
      const key = choice.kind === 'custom'
        ? `custom:${Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', jpeg!))).map(value => value.toString(16).padStart(2, '0')).join('')}`
        : JSON.stringify(choice)
      const intentKey = `${expectedRevision}:${key}`
      const intentId = retry?.intentId ?? intents.current.get(intentKey) ?? crypto.randomUUID()
      intents.current.set(intentKey, intentId)
      lastAttempt.current = { choice, expectedRevision, intentId }
      if (choice.kind === 'custom') {
        await saveCustom({ id: movie._id, intentId, expectedRevision, jpeg: jpeg! })
      } else {
        await setArtwork({ id: movie._id, intentId, expectedRevision, choice })
      }
      if (owner.current === target) { lastAttempt.current = null; onClose() }
    } catch {
      if (owner.current === target) setError('Could not save artwork. Check the image or URL, then retry.')
    } finally { if (owner.current === target) setBusy(false) }
  }
  const validRemote = (() => { try { return new URL(remoteUrl).protocol === 'https:' } catch { return false } })()
  const activeUrl = movie.coverUrl ?? movie.galleryCoverUrl ?? null
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>Change artwork</DialogTitle></header>
      <div className="saga-drawer-body">
        {activeUrl && <img src={activeUrl} alt="Current movie artwork" className="mx-auto max-h-48 max-w-full object-contain" />}
        <div className="saga-drawer-field"><label htmlFor="movie-artwork-url">HTTPS image URL</label><input id="movie-artwork-url" className="w-full rounded border border-border bg-background p-2" type="url" value={remoteUrl} onChange={event => setRemoteUrl(event.target.value)} placeholder="https://…" /><Button type="button" variant="outline" disabled={busy || !validRemote} onClick={() => void submit({ kind: 'remote', url: remoteUrl })}>Use image URL</Button></div>
        <div className="saga-drawer-field"><label htmlFor="movie-artwork-file">Upload image</label><input id="movie-artwork-file" className="block w-full text-sm" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => setFile(event.target.files?.[0] ?? null)} /><small>PNG, JPEG, or WebP · up to 20 MiB before optimization</small><Button type="button" variant="outline" disabled={busy || !file} onClick={() => file && void submit({ kind: 'custom', file })}>Save uploaded artwork</Button></div>
        {movie.source?.provider === 'cinemeta' && <Button type="button" variant="outline" disabled={busy} onClick={() => void submit({ kind: 'provider' })}>Use provider artwork</Button>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void submit({ kind: 'removed' })}>Remove artwork</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error} {lastAttempt.current && <button type="button" disabled={busy} onClick={() => void submit(lastAttempt.current!.choice, lastAttempt.current!)}>Retry artwork</button>}</p>}
      </div>
      <footer className="saga-drawer-footer"><div className="saga-drawer-actions"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></div></footer>
    </DialogContent>
  </Dialog>
}

export function MovieDetailRoute({ id }: { id: string }) {
  const movieId = asMovieId(id)
  const movie = useQuery(api.movies.get, { id: movieId })
  const enrich = useAction(api.movieProvider.enrich)
  const updatePersonal = useMutation(api.movies.updatePersonal)
  const updateCount = useMutation(api.movies.updateCount)
  const editDetails = useMutation(api.movies.editDetails)
  const remove = useMutation(api.movies.remove)
  const navigate = useLibraryNavigate()
  const location = useLocation()
  const { setSelectedItemId, setDetailLayout } = useHub()
  const owner = useRef<string | null>(id)
  useEffect(() => { owner.current = id; return () => { owner.current = null } }, [id])
  const enrichmentAttempted = useRef(false)
  const [enrichmentError, setEnrichmentError] = useState('')
  const [artworkOpen, setArtworkOpen] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)

  const [synopsisExpanded, setSynopsisExpanded] = useState(false)
  const [countEditing, setCountEditing] = useState(false)
  const [countDraft, setCountDraft] = useState('')
  const [countError, setCountError] = useState('')
  const [countBusy, setCountBusy] = useState(false)
  const [retryWatches, setRetryWatches] = useState<string[]>([])
  const watchInFlight = useRef(new Set<string>())
  const detailsEditorRevision = useRef(0)
  const expectedCount = useRef<number | null>(null)
  const coverButtonRef = useRef<HTMLButtonElement | null>(null)
  const intentIds = useRef(new Map<string, string>())
  const intentFor = (key: string) => { if (!intentIds.current.has(key)) intentIds.current.set(key, crypto.randomUUID()); return intentIds.current.get(key)! }
  const replayable = async <T,>(key: string, send: (intentId: string) => Promise<T>) => {
    const token = intentFor(key)
    const result = await send(token)
    if (intentIds.current.get(key) === token) intentIds.current.delete(key)
    return result
  }
  const details = movie && movie.details ? movie.details : null
  const missingEnrichment = Boolean(movie?.source?.provider === 'cinemeta' && (!details?.plot || details.runtime == null || !details.director || !details.genres?.length))
  useEffect(() => {
    if (!movie || movie._id !== movieId || !missingEnrichment || enrichmentAttempted.current) return
    enrichmentAttempted.current = true
    const visitOwner = id
    void enrich({ id: movieId }).then(() => { if (owner.current === visitOwner) setEnrichmentError('') }).catch(() => { if (owner.current === visitOwner) setEnrichmentError('Movie details could not be loaded.') })
  }, [movie, movieId, missingEnrichment, enrich, id])

  if (movie === undefined) return <div className="space-y-4 p-5"><Skeleton className="h-5 w-24" /><Skeleton className="h-8 w-48" /><Skeleton className="h-4 w-32" /></div>
  if (!movie || movie._id !== movieId) return <DetailPageFrame onBack={() => navigate(`/movies${location.search}`)} onEdit={() => {}} showEdit={false}><p role="status" className="py-12 text-center text-muted-foreground">Movie not found.</p></DetailPageFrame>
  const movieYear = details?.year ?? null
  const item: BookPresentationItem = { id: String(movie._id), title: movie.title, year: movieYear, coverImage: movie.coverUrl ?? movie.galleryCoverUrl ?? null, rating: movie.rating, status: movie.status, notes: movie.note, updatedAt: null, consumptionCount: movie.consumptionCount, revisit: movie.revisit === null ? null : movie.revisit ? 1 : 0 }
  const reference: MovieReferenceData = { runtime: details?.runtime ?? null, director: details?.director ?? null, plot: details?.plot ?? null, genres: details?.genres ?? null, imdbRating: details?.imdbRating ?? null }
  const providerHref = movie.source?.provider === 'cinemeta' ? movie.source.canonicalUrl ?? null : null
  const currentOwner = id
  const guarded = async (operation: () => Promise<unknown>, label: string) => {
    try { await operation() } catch { if (owner.current === currentOwner) toast.error(label) }
  }
  const personal = (change: Parameters<typeof updatePersonal>[0]['change']) => replayable(JSON.stringify(change), intentId => updatePersonal({ id: movie._id, intentId, change }))
  const logWatch = async (intentId: string = crypto.randomUUID()) => {
    if (watchInFlight.current.has(intentId)) return
    watchInFlight.current.add(intentId)
    try {
      await updateCount({ id: movie._id, intentId, change: { kind: 'increment' } })
      if (owner.current === id) setRetryWatches(items => items.filter(item => item !== intentId))
    } catch {
      if (owner.current === id) setRetryWatches(items => items.includes(intentId) ? items : [...items, intentId])
    } finally { watchInFlight.current.delete(intentId) }
  }
  const countControl = <div className="cmd-detail-history" aria-label="Total times">
    <button type="button" className="cmd-detail-count-value" aria-label="Correct completion count" disabled={countEditing} onClick={() => { expectedCount.current = movie.consumptionCount; setCountDraft(movie.consumptionCount == null ? '' : String(movie.consumptionCount)); setCountError(''); setCountEditing(true) }}>{movie.consumptionCount == null ? 'Unknown total' : movie.consumptionCount === 0 ? 'No completions logged' : `Watched ${movie.consumptionCount === 1 ? 'once' : movie.consumptionCount === 2 ? 'twice' : `${movie.consumptionCount} times`}`}</button>
    <button type="button" className="cmd-detail-completion-log" disabled={movie.consumptionCount == null} onClick={() => void logWatch()}><span aria-hidden="true">+</span> Log watch</button>
    {retryWatches.map(token => <button type="button" key={token} onClick={() => void logWatch(token)}>Watch not saved · Retry</button>)}
    {countEditing && <form className="cmd-detail-count-editor" noValidate onSubmit={event => { event.preventDefault(); if (countBusy) return; const value = Number(countDraft); if (!countDraft.trim() || !Number.isSafeInteger(value) || value < 0) { setCountError('Enter a whole number of zero or more.'); return } setCountBusy(true); const change = { kind: 'correct' as const, value, expected: expectedCount.current }; void replayable(JSON.stringify(change), intentId => updateCount({ id: movie._id, intentId, change })).then(() => { if (owner.current === id) { setCountEditing(false); setCountError('') } }).catch(() => { if (owner.current === id) setCountError('Could not save total. Retry or reopen the editor to use the current total.') }).finally(() => { if (owner.current === id) setCountBusy(false) }) }}>
      <label className="sr-only" htmlFor="movie-count">Total watches</label><input id="movie-count" type="number" min="0" step="1" value={countDraft} disabled={countBusy} onChange={event => setCountDraft(event.target.value)} aria-invalid={Boolean(countError)} />
      <button type="submit" disabled={countBusy}>Save</button><button type="button" disabled={countBusy} onClick={() => { setCountEditing(false); setCountError('') }}>Cancel</button>{countError && <span role="alert">{countError}</span>}
    </form>}
  </div>
  const existingDetails = { year: movieYear, runtime: details?.runtime, director: details?.director, plot: details?.plot, genres: details?.genres ?? [], imdbRating: details?.imdbRating }

  const overlays = <>
    <ArtLightbox src={item.coverImage} alt={item.title} open={lightboxOpen} onClose={() => setLightboxOpen(false)} returnFocusRef={coverButtonRef} />
    {artworkOpen && <MovieArtworkEditor movie={movie} onClose={() => setArtworkOpen(false)} />}
    {detailsOpen && <AddDetailsModalView itemId={id} itemTitle={movie.title} itemYear={movieYear} category="movies" existingDetails={existingDetails} itemTags={[]} coverImage={item.coverImage}
      onChangeCover={() => { setDetailsOpen(false); setArtworkOpen(true) }} onClose={() => { if (owner.current === currentOwner) setDetailsOpen(false) }} onSave={() => {}} onItemSave={() => {}}
      saveTogether={async input => {
        const changes = { expectedRevision: detailsEditorRevision.current, title: input.title, year: input.year, details: editableMovieDetails(input.details) }
        try { await replayable(JSON.stringify(changes), intentId => editDetails({ id: movie._id, intentId, ...changes })) }
        catch { throw new Error('Check the fields, or reopen Edit details if the movie changed elsewhere.') }
      }}
      onDelete={async () => { await remove({ id: movie._id, intentId: intentFor(`remove:${id}`) }); if (owner.current === id) { setDetailsOpen(false); navigate(`/movies${location.search}`, { replace: true }); setSelectedItemId(null); setDetailLayout('split') } }} />}
  </>
  const notes = <DetailNotesPresentation key={`convex-movie:${id}`} itemId={id} ownerKey={`convex-movie:${id}`} value={movie.note} send={async input => { await personal({ field: 'note', value: input.notes, expected: input.expectedNotes ?? movie.note }); return {} }} />
  const revisit = <label className="cmd-detail-revisit">Would watch again?
    <select value={movie.revisit === null ? 'unknown' : movie.revisit ? 'yes' : 'no'} onChange={event => { const value = event.target.value === 'unknown' ? null : event.target.value === 'yes'; void guarded(() => personal({ field: 'revisit', value, expected: movie.revisit }), 'Could not save revisit preference') }}><option value="yes">Yes</option><option value="no">No</option><option value="unknown">Undecided</option></select>
  </label>
  const countSafeHistory = <MovieHistory id={movieId} />
  const body = <>
    {enrichmentError && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">{enrichmentError}<button type="button" className="cmd-detail-disclosure" onClick={() => { setEnrichmentError(''); enrichmentAttempted.current = false; const visitOwner = id; enrichmentAttempted.current = true; void enrich({ id: movieId }).catch(() => { if (owner.current === visitOwner) setEnrichmentError('Movie details could not be loaded.') }) }}>Retry details</button></div>}

    <MovieDetailPresentation item={item} details={reference} providerHref={providerHref} coverButtonRef={coverButtonRef} onCoverClick={() => setLightboxOpen(true)} synopsisExpanded={synopsisExpanded} onSynopsisExpanded={setSynopsisExpanded}
      ratingControl={<div className="flex items-center gap-2"><StarRating className="cmd-detail-rating" value={movie.rating} onChange={value => void guarded(() => personal({ field: 'rating', value, expected: movie.rating }), 'Rating could not be saved')} size="md" showValue showScaleLabel /><button type="button" className="cmd-detail-disclosure" disabled={movie.rating === null} onClick={() => void guarded(() => personal({ field: 'rating', value: null, expected: movie.rating }), 'Rating could not be cleared')}>Clear rating</button></div>}
      statusControl={<StatusPopover value={movie.status} announceSelection={false} onSelect={value => {
        if (value === 'watchlist' || value === 'in_progress' || value === 'completed' || value === 'paused' || value === 'dropped') {
          void guarded(() => personal({ field: 'status', value, expected: movie.status }), 'Status could not be saved')
        }
      }} />} countControl={countControl} notesControl={notes} revisitControl={revisit} historyControl={countSafeHistory} />
  </>
  return <DetailPageFrame onBack={() => { navigate(`/movies${location.search}`); setSelectedItemId(null); setDetailLayout('split') }} onEdit={() => { detailsEditorRevision.current = movie.detailsRevision; setDetailsOpen(true) }} overlays={overlays}>{body}</DetailPageFrame>
}
