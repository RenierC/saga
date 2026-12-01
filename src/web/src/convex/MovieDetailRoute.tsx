import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { type FunctionArgs, type FunctionReturnType } from 'convex/server'
import { api } from '../../../../convex/_generated/api'
import { type Id } from '../../../../convex/_generated/dataModel'
import { StarRating } from '@/components/StarRating'
import { StatusPopover } from '@/components/StatusPopover'
import { DetailNotesPresentation } from '@/components/DetailNotes'
import { ActivityTimelineView } from '@/components/ui/ActivityTimelineView'
import { ArtLightbox } from '@/components/ArtLightbox'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { AddDetailsModal } from '@/components/AddDetailsModal'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailPageFrame, type BookPresentationItem } from '@/pages/BookDetailPresentation'
import { MovieDetailPresentation, type MovieReferenceData } from '@/pages/MovieDetailPresentation'
import { useHub } from '@/lib/HubContext'
import { normalizeBookCover } from './normalizeBookCover'

type Movie = NonNullable<FunctionReturnType<typeof api.items.get>>
type Change = FunctionReturnType<typeof api.activity.history>['page'][number]['change']
type PersonalChange = FunctionArgs<typeof api.items.update>['change']

// The timeline still speaks the old event vocabulary; session 4 replaces it with lib/format.
function timelineEvent(change: Change): { eventType: string; payload: Record<string, unknown> } {
  switch (change.type) {
    case 'added': return { eventType: 'item_added', payload: {} }
    case 'status': return { eventType: 'status_changed', payload: { from: change.from, to: change.to } }
    case 'rating': return change.to === null ? { eventType: 'rating_cleared', payload: {} } : { eventType: 'rating_changed', payload: { rating: change.to } }
    case 'note': return { eventType: `note_${change.action}`, payload: {} }
    case 'details': return { eventType: 'details_edited', payload: {} }
    case 'completed': return { eventType: 'completion_logged', payload: { category: 'movies' } }
    default: return { eventType: change.type, payload: {} }
  }
}

function MovieHistory({ id }: { id: Id<'items'> }) {
  const result = usePaginatedQuery(api.activity.history, { itemId: id }, { initialNumItems: 50 })
  const [expanded, setExpanded] = useState(false)
  const events = result.results.map(row => {
    const time = new Date(row.at).toISOString()
    return { id: row._id, itemId: String(id), ...timelineEvent(row.change), eventTime: time, source: 'convex', sourceId: null, createdAt: time }
  })
  return <ActivityTimelineView events={events} isLoading={result.status === 'LoadingFirstPage'} isError={false} onRetry={() => {}} expanded={expanded} onExpandedChange={setExpanded} hasMore={result.status === 'CanLoadMore'} onLoadMore={() => result.loadMore(50)} />
}

function MovieArtworkEditor({ movie, onClose }: { movie: Movie; onClose: () => void }) {
  const setCover = useMutation(api.items.setCover)
  const uploadUrl = useMutation(api.items.generateCoverUploadUrl)
  const [remoteUrl, setRemoteUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (choose: () => Promise<FunctionArgs<typeof api.items.setCover>['choice']>) => {
    setBusy(true); setError('')
    try {
      await setCover({ id: movie._id, choice: await choose() })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error && !cause.message.includes('[CONVEX') ? cause.message : 'Could not save artwork. Check the image or URL, then retry.')
    } finally { setBusy(false) }
  }
  const upload = async (picked: File) => {
    const image = await normalizeBookCover(picked)
    const response = await fetch(await uploadUrl(), { method: 'POST', headers: { 'Content-Type': image.type }, body: image })
    if (!response.ok) throw new Error('Upload failed')
    const { storageId } = await response.json() as { storageId: Id<'_storage'> }
    return { kind: 'upload' as const, storageId }
  }
  const validRemote = (() => { try { return new URL(remoteUrl).protocol === 'https:' } catch { return false } })()
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>Change artwork</DialogTitle></header>
      <div className="saga-drawer-body">
        {movie.coverUrl && <img src={movie.coverUrl} alt="Current movie artwork" className="mx-auto max-h-48 max-w-full object-contain" />}
        <div className="saga-drawer-field"><label htmlFor="movie-artwork-url">HTTPS image URL</label><input id="movie-artwork-url" className="w-full rounded border border-border bg-background p-2" type="url" value={remoteUrl} onChange={event => setRemoteUrl(event.target.value)} placeholder="https://…" /><Button type="button" variant="outline" disabled={busy || !validRemote} onClick={() => void save(async () => ({ kind: 'url', url: remoteUrl }))}>Use image URL</Button></div>
        <div className="saga-drawer-field"><label htmlFor="movie-artwork-file">Upload image</label><input id="movie-artwork-file" className="block w-full text-sm" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => setFile(event.target.files?.[0] ?? null)} /><small>PNG, JPEG, or WebP · up to 20 MiB before optimization</small><Button type="button" variant="outline" disabled={busy || !file} onClick={() => file && void save(() => upload(file))}>Save uploaded artwork</Button></div>
        {movie.hasProviderCover && <Button type="button" variant="outline" disabled={busy} onClick={() => void save(async () => ({ kind: 'provider' }))}>Use provider artwork</Button>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void save(async () => ({ kind: 'none' }))}>Remove artwork</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <footer className="saga-drawer-footer"><div className="saga-drawer-actions"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></div></footer>
    </DialogContent>
  </Dialog>
}

function CompletionCount({ movie }: { movie: Movie }) {
  const logCompletion = useMutation(api.progress.logCompletion)
  const setCompletions = useMutation(api.progress.setCompletions)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const count = movie.completions
  const submit = async () => {
    const value = Number(draft)
    if (!draft.trim() || !Number.isSafeInteger(value) || value < 0) { setError('Enter a whole number of zero or more.'); return }
    setBusy(true)
    try { await setCompletions({ id: movie._id, count: value }); setEditing(false); setError('') }
    catch { setError('Could not save total. Retry.') }
    finally { setBusy(false) }
  }
  const log = async () => {
    setBusy(true)
    try { await logCompletion({ id: movie._id }) }
    catch { toast.error('Watch could not be logged') }
    finally { setBusy(false) }
  }
  return <div className="cmd-detail-history" aria-label="Total times">
    <button type="button" className="cmd-detail-count-value" aria-label="Correct completion count" disabled={editing} onClick={() => { setDraft(String(count)); setError(''); setEditing(true) }}>{count === 0 ? 'No completions logged' : `Watched ${count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`}`}</button>
    <button type="button" className="cmd-detail-completion-log" disabled={busy} onClick={() => void log()}><span aria-hidden="true">+</span> Log watch</button>
    {editing && <form className="cmd-detail-count-editor" noValidate onSubmit={event => { event.preventDefault(); if (!busy) void submit() }}>
      <label className="sr-only" htmlFor="movie-count">Total watches</label><input id="movie-count" type="number" min="0" step="1" value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} aria-invalid={Boolean(error)} />
      <button type="submit" disabled={busy}>Save</button><button type="button" disabled={busy} onClick={() => { setEditing(false); setError('') }}>Cancel</button>{error && <span role="alert">{error}</span>}
    </form>}
  </div>
}

export function MovieDetailRoute({ id }: { id: string }) {
  const movie = useQuery(api.items.get, { id })
  const update = useMutation(api.items.update)
  const editDetails = useMutation(api.items.editDetails)
  const remove = useMutation(api.items.remove)
  const navigate = useNavigate()
  const location = useLocation()
  const { setSelectedItemId, setDetailLayout } = useHub()
  const [artworkOpen, setArtworkOpen] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [synopsisExpanded, setSynopsisExpanded] = useState(false)
  const coverButtonRef = useRef<HTMLButtonElement | null>(null)

  if (movie === undefined) return <div className="space-y-4 p-5"><Skeleton className="h-5 w-24" /><Skeleton className="h-8 w-48" /><Skeleton className="h-4 w-32" /></div>
  const back = () => { navigate(`/movies${location.search}`); setSelectedItemId(null); setDetailLayout('split') }
  if (!movie || movie.details.category !== 'movies') return <DetailPageFrame onBack={back} onEdit={() => {}} showEdit={false}><p role="status" className="py-12 text-center text-muted-foreground">Movie not found.</p></DetailPageFrame>
  const details = movie.details
  const item: BookPresentationItem = { id: movie._id, title: movie.title, year: movie.year, coverImage: movie.coverUrl, rating: movie.rating, status: movie.status, notes: movie.note, updatedAt: null, consumptionCount: movie.completions, revisit: movie.revisit === null ? null : movie.revisit ? 1 : 0 }
  const reference: MovieReferenceData = { runtime: details.runtime ?? null, director: details.director ?? null, plot: movie.description, genres: movie.genres, imdbRating: details.imdbRating ?? null }
  const personal = (change: PersonalChange, failure: string) => update({ id: movie._id, change }).catch(() => { toast.error(failure) })
  const existingDetails = { year: movie.year, runtime: details.runtime, director: details.director, plot: movie.description, genres: movie.genres, imdbRating: details.imdbRating }

  const overlays = <>
    <ArtLightbox src={item.coverImage} alt={item.title} open={lightboxOpen} onClose={() => setLightboxOpen(false)} returnFocusRef={coverButtonRef} />
    {artworkOpen && <MovieArtworkEditor movie={movie} onClose={() => setArtworkOpen(false)} />}
    {detailsOpen && <AddDetailsModal itemId={id} itemTitle={movie.title} itemYear={movie.year} category="movies" existingDetails={existingDetails} itemTags={[]} coverImage={item.coverImage}
      onChangeCover={() => { setDetailsOpen(false); setArtworkOpen(true) }} onClose={() => setDetailsOpen(false)} onSave={() => {}} onItemSave={() => {}}
      saveTogether={async input => {
        // The editor sends every movie field; an absent or null value means the field is empty.
        const edited = input.details
        try {
          await editDetails({
            id: movie._id, title: input.title, year: input.year === undefined ? movie.year : input.year,
            description: typeof edited.plot === 'string' ? edited.plot : null,
            genres: Array.isArray(edited.genres) ? edited.genres.filter((genre): genre is string => typeof genre === 'string') : [],
            details: {
              category: 'movies',
              ...(typeof edited.runtime === 'number' ? { runtime: edited.runtime } : {}),
              ...(typeof edited.director === 'string' ? { director: edited.director } : {}),
              ...(details.imdbRating === undefined ? {} : { imdbRating: details.imdbRating }),
            },
          })
        } catch { throw new Error('Check the fields and try again.') }
      }}
      onDelete={async () => { await remove({ id: movie._id }); setDetailsOpen(false); navigate(`/movies${location.search}`, { replace: true }); setSelectedItemId(null); setDetailLayout('split') }} />}
  </>
  const notes = <DetailNotesPresentation key={`movie:${id}`} itemId={id} ownerKey={`movie:${id}`} value={movie.note} send={async input => { await update({ id: movie._id, change: { field: 'note', value: input.notes } }); return {} }} />
  const revisit = <label className="cmd-detail-revisit">Would watch again?
    <select value={movie.revisit === null ? 'unknown' : movie.revisit ? 'yes' : 'no'} onChange={event => { const value = event.target.value === 'unknown' ? null : event.target.value === 'yes'; void personal({ field: 'revisit', value }, 'Could not save revisit preference') }}><option value="yes">Yes</option><option value="no">No</option><option value="unknown">Undecided</option></select>
  </label>
  return <DetailPageFrame onBack={back} onEdit={() => setDetailsOpen(true)} overlays={overlays}>
    <MovieDetailPresentation item={item} details={reference} providerHref={movie.source?.url ?? null} coverButtonRef={coverButtonRef} onCoverClick={() => setLightboxOpen(true)} synopsisExpanded={synopsisExpanded} onSynopsisExpanded={setSynopsisExpanded}
      ratingControl={<div className="flex items-center gap-2"><StarRating className="cmd-detail-rating" value={movie.rating} onChange={value => void personal({ field: 'rating', value }, 'Rating could not be saved')} size="md" showValue showScaleLabel />{movie.rating !== null && <button type="button" className="cmd-detail-disclosure" onClick={() => void personal({ field: 'rating', value: null }, 'Rating could not be cleared')}>Clear rating</button>}</div>}
      statusControl={<StatusPopover value={movie.status} announceSelection={false} onSelect={value => {
        if (value === 'queued' || value === 'active' || value === 'completed' || value === 'paused' || value === 'dropped') void personal({ field: 'status', value }, 'Status could not be saved')
      }} />}
      countControl={<CompletionCount movie={movie} />} notesControl={notes} revisitControl={revisit} historyControl={<MovieHistory id={movie._id} />} />
  </DetailPageFrame>
}
