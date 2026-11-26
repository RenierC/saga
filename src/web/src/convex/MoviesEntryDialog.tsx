import { useEffect, useRef, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { useLocation } from 'react-router-dom'
import type { FunctionReturnType } from 'convex/server'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { normalizeBookCover } from './normalizeBookCover'
import { useExpectedGeneration, withExpectedGeneration } from './restoreLifecycle'

export type MovieStatus = 'watchlist' | 'in_progress' | 'completed' | 'dropped' | 'paused'
type Mode = 'find' | 'provider' | 'manual'
type Props = { mode: Mode; open: boolean; onClose: () => void; onManualEntry: () => void; onCreated: (id: string) => void }
type ProviderResult = FunctionReturnType<typeof api.movieProvider.search>[number]

const statuses: Array<{ value: MovieStatus; label: string }> = [
  { value: 'watchlist', label: 'Watchlist' }, { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' }, { value: 'dropped', label: 'Dropped' }, { value: 'paused', label: 'Paused' },
]

export function MoviesEntryDialog({ mode, open, onClose, onManualEntry, onCreated }: Props) {
  const expectedGeneration = useExpectedGeneration()
  const [findText, setFindText] = useState('')
  const [providerText, setProviderText] = useState('')
  const [manualTitle, setManualTitle] = useState('')
  const [year, setYear] = useState('')
  const [status, setStatus] = useState<MovieStatus>('watchlist')
  const [note, setNote] = useState('')
  const [coverUrl, setCoverUrl] = useState('')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [providerRows, setProviderRows] = useState<ProviderResult[]>([])
  const [providerState, setProviderState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [createdId, setCreatedId] = useState<Id<'items'> | null>(null)
  const [attachmentError, setAttachmentError] = useState('')
  const [attachmentComplete, setAttachmentComplete] = useState(false)
  const manualIntent = useRef<{ key: string; id: string } | null>(null)
  const providerIntents = useRef(new Map<string, { intentId: string; input: { title: string; year?: number; status: MovieStatus; provider: { id: string; posterUrl?: string } } }>())
  const artworkIntent = useRef<{ key: string; intentId: string; expectedRevision: number } | null>(null)
  const attachmentAutoAttempted = useRef(false)
  const sequence = useRef(0)
  const mounted = useRef(true)
  const location = useLocation()
  const locationAtRender = useRef(location)
  locationAtRender.current = location
  const ownerAtSubmit = useRef<{ locationKey: string; pathname: string; search: string; hash: string; sequence: number } | null>(null)

  const localMatches = useQuery(api.movies.search, findText.trim() ? { text: findText.trim() } : 'skip')
  const providerSearch = useAction(api.movieProvider.search)
  const create = useMutation(api.movies.create)
  const matchRows = useQuery(api.movies.providerMatches, providerRows.length ? { ids: providerRows.map(row => row.id) } : 'skip')
  const setArtwork = useMutation(api.movies.setArtwork)
  const saveCustom = useAction(api.movieCovers.saveCustom)
  const movieForArtwork = useQuery(api.movies.get, createdId ? { id: createdId } : 'skip')
  const matches = matchRows ?? []

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; sequence.current++ } }, [])
  useEffect(() => {
    sequence.current++
    setProviderState('idle')
    setProviderRows([])
  }, [location.key, location.pathname, location.search, location.hash])
  useEffect(() => {
    if (!open) { sequence.current++; ownerAtSubmit.current = null; setError(''); setAttachmentError(''); setCreatedId(null); setCoverFile(null); setAttachmentComplete(false); setProviderState('idle'); setProviderRows([]); artworkIntent.current = null; attachmentAutoAttempted.current = false }
  }, [open])

  const close = () => { if (!pending) onClose() }
  const searchProvider = async () => {
    const current = ++sequence.current
    if (!providerText.trim() || pending) return
    setProviderState('loading'); setProviderRows([]); setError('')
    try {
      const results = await providerSearch({ text: providerText.trim() })
      if (mounted.current && current === sequence.current) { setProviderRows(results); setProviderState('success') }
    } catch (cause) {
      if (mounted.current && current === sequence.current) { setProviderState('error'); setError('Movie search failed. Check your connection and retry.') }
    }
  }
  const navigateIfCurrent = (id: string) => {
    const submitted = ownerAtSubmit.current
    const current = locationAtRender.current
    if (mounted.current && submitted && open && submitted.sequence === sequence.current && submitted.locationKey === current.key && submitted.pathname === current.pathname && submitted.search === current.search && submitted.hash === current.hash) onCreated(id)
  }
  const createMovie = async (input: { title: string; year?: number; status: MovieStatus; note?: string; provider?: { id: string; posterUrl?: string } }, intentId: string) => {
    setPending(true); setError('')
    const currentLocation = locationAtRender.current
    ownerAtSubmit.current = { locationKey: currentLocation.key, pathname: currentLocation.pathname, search: currentLocation.search, hash: currentLocation.hash, sequence: sequence.current }
    try {
      const result = await create(withExpectedGeneration({ ...input, intentId }, expectedGeneration))
      if (!mounted.current) return
      if (result.created || (mode === 'manual' && (coverUrl.trim() || coverFile))) {
        if ((coverUrl.trim() || coverFile) && mode === 'manual') {
          setCreatedId(result.id); setAttachmentComplete(false)
          setAttachmentError('')
        } else if (result.created) navigateIfCurrent(String(result.id))
      } else navigateIfCurrent(String(result.id))
    } catch {
      if (mounted.current) setError('Could not add the movie. Check the details and retry.')
    } finally { if (mounted.current) setPending(false) }
  }
  const runProviderAdd = (row: ProviderResult) => {
    const known = matches.find(match => match.id === row.id)?.itemId
    if (known) { onCreated(String(known)); return }
    let intent = providerIntents.current.get(row.id)
    if (!intent) {
      intent = { intentId: crypto.randomUUID(), input: { title: row.title, ...(row.year != null ? { year: row.year } : {}), status: 'watchlist', provider: { id: row.id, ...(row.posterUrl ? { posterUrl: row.posterUrl } : {}) } } }
      providerIntents.current.set(row.id, intent)
    }
    void createMovie(intent.input, intent.intentId)
  }
  const submitManual = () => {
    if (!manualTitle.trim()) { setError('Title is required.'); return }
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1800 || Number(year) > 2100)) { setError('Enter a year from 1800 to 2100.'); return }
    if (coverUrl.trim() && !/^https:\/\//i.test(coverUrl.trim())) { setError('Cover URL must use HTTPS.'); return }
    const fingerprint = JSON.stringify([manualTitle.trim(), year, status, note.trim()])
    if (manualIntent.current?.key !== fingerprint) manualIntent.current = { key: fingerprint, id: crypto.randomUUID() }
    void createMovie({ title: manualTitle.trim(), ...(year ? { year: Number(year) } : {}), status, ...(note.trim() ? { note: note.trim() } : {}) }, manualIntent.current.id)
  }
  const retryAttachment = async () => {
    if (!createdId || attachmentComplete || movieForArtwork === undefined || !movieForArtwork || pending) return
    setPending(true); setAttachmentError('')
    try {
      const currentRevision = movieForArtwork.coverRevision
      const jpeg = coverFile ? await normalizeBookCover(coverFile) : null
      const fileHash = jpeg ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await jpeg.arrayBuffer()))).map(value => value.toString(16).padStart(2, '0')).join('') : null
      const key = fileHash ? `file:${fileHash}` : `url:${coverUrl.trim()}`
      if (!artworkIntent.current || artworkIntent.current.key !== key) artworkIntent.current = { key, expectedRevision: currentRevision, intentId: crypto.randomUUID() }
      const { intentId, expectedRevision } = artworkIntent.current
      if (coverFile) {
        if (!jpeg) throw new Error('Choose a cover image first.')
        await saveCustom({ id: createdId, intentId, expectedRevision, jpeg: await jpeg.arrayBuffer() })
      } else {
        const url = coverUrl.trim()
        if (!/^https:\/\//i.test(url)) throw new Error('Cover URL must use HTTPS.')
        await setArtwork({ id: createdId, intentId, expectedRevision, choice: { kind: 'remote', url } })
      }
      if (mounted.current) { const target = String(createdId); setAttachmentComplete(true); setAttachmentError(''); navigateIfCurrent(target) }
    } catch { if (mounted.current) setAttachmentError('Movie was created, but artwork could not be attached. Retry the same artwork or continue to the movie.') }
    finally { if (mounted.current) setPending(false) }
  }
  useEffect(() => {
    if (!createdId || attachmentComplete || pending || attachmentAutoAttempted.current || (!coverUrl.trim() && !coverFile) || movieForArtwork === undefined || !movieForArtwork) return
    attachmentAutoAttempted.current = true
    void retryAttachment()
  }, [createdId, attachmentComplete, pending, coverUrl, coverFile, movieForArtwork])

  return <Dialog open={open} onOpenChange={next => !next && close()}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>{mode === 'find' ? 'Find in your movies' : mode === 'provider' ? 'Search Cinemeta' : 'Add movie manually'}</DialogTitle></header>
      {mode === 'find' ? <div className="saga-drawer-body"><div className="saga-drawer-field"><label htmlFor="movies-find">Find a title in your library</label><Input id="movies-find" maxLength={120} value={findText} onChange={event => setFindText(event.target.value)} autoFocus /></div>
        {localMatches === undefined && findText.trim() && <p role="status" className="text-sm text-muted-foreground">Searching your movies…</p>}
        {localMatches?.map(item => <button key={item._id} type="button" className="w-full rounded-md border border-border p-3 text-left hover:bg-secondary/40" onClick={() => onCreated(String(item._id))}><strong>{item.title}</strong><span className="ml-2 text-xs text-muted-foreground">{item.details?.year ?? ''} · {item.status}</span></button>)}
        {localMatches && localMatches.length === 0 && findText.trim() && <p role="status" className="text-sm text-muted-foreground">No matching movies in your library.</p>}
      </div> : mode === 'provider' ? <div className="saga-drawer-body"><p className="text-xs text-muted-foreground">Search Cinemeta to add a movie. Existing exact provider matches open instead of creating another item.</p><div className="saga-drawer-field"><label htmlFor="cinemeta-query">Search movies</label><div className="flex gap-2"><Input id="cinemeta-query" value={providerText} disabled={pending} onChange={event => { sequence.current++; setProviderText(event.target.value); setProviderRows([]); setProviderState('idle'); setError('') }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void searchProvider() } }} /><Button type="button" variant="outline" disabled={pending || providerState === 'loading' || !providerText.trim()} onClick={() => void searchProvider()}>{providerState === 'loading' ? 'Searching…' : 'Search'}</Button></div></div>
        {providerRows.map(row => { const existing = matches.find(match => match.id === row.id)?.itemId; return <button key={row.id} type="button" disabled={pending} className="w-full rounded-md border border-border p-3 text-left hover:bg-secondary/40" onClick={() => existing ? onCreated(String(existing)) : runProviderAdd(row)}><strong className="block">{row.title}</strong><span className="block text-xs text-muted-foreground">{row.year ?? 'Year unavailable'} · Cinemeta</span>{existing && <span className="mt-1 block text-xs text-muted-foreground">In your library · Open item</span>}</button> })}
        {providerState === 'success' && providerRows.length === 0 && <p role="status" className="text-sm text-muted-foreground">No Cinemeta results. Try another search or add the movie manually.</p>}
      </div> : <div className="saga-drawer-body"><div className="saga-drawer-field"><label htmlFor="movie-title">Title</label><Input id="movie-title" value={manualTitle} disabled={pending || Boolean(createdId)} onChange={event => setManualTitle(event.target.value)} autoFocus /></div>
        <div className="saga-drawer-field"><label htmlFor="movie-year">Year</label><Input id="movie-year" type="number" min="1800" max="2100" step="1" value={year} disabled={pending || Boolean(createdId)} onChange={event => setYear(event.target.value)} /></div>
        <div className="saga-drawer-field"><label htmlFor="movie-status">Status</label><select id="movie-status" disabled={pending || Boolean(createdId)} className="w-full rounded-md border border-border bg-background p-2 text-sm" value={status} onChange={event => setStatus(event.target.value as MovieStatus)}>{statuses.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>
        <div className="saga-drawer-field"><label htmlFor="movie-note">Personal note</label><textarea id="movie-note" disabled={pending || Boolean(createdId)} className="min-h-24 w-full rounded-md border border-border bg-background p-2 text-sm" value={note} onChange={event => setNote(event.target.value)} /></div>
        <div className="saga-drawer-field"><label htmlFor="movie-cover-url">Cover URL (HTTPS)</label><Input id="movie-cover-url" type="url" disabled={pending || attachmentComplete} value={coverUrl} onChange={event => { setCoverUrl(event.target.value); setAttachmentError('') }} placeholder="https://…" /></div>
        <div className="saga-drawer-field local-cover-field"><label className="local-cover-label" htmlFor="movie-cover-file">Custom cover <span>(optional)</span></label><label className="local-cover-picker local-cover-picker-prominent"><span className="local-cover-prominent-empty local-cover-browse">{coverFile ? `Selected: ${coverFile.name}` : 'Choose an image'}</span><input id="movie-cover-file" className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" disabled={pending || attachmentComplete} onChange={event => { setCoverFile(event.target.files?.[0] ?? null); setAttachmentError('') }} /></label><span className="local-cover-help">PNG, JPEG, or WebP</span></div>
        {createdId && <div className="space-y-2"><p role="status" className="text-sm text-muted-foreground">Movie was created. {attachmentComplete ? 'Artwork was attached.' : 'Attach the artwork separately.'}</p>{attachmentError && <p role="alert" className="text-sm text-destructive">{attachmentError}</p>}{!attachmentComplete && <Button type="button" disabled={pending || movieForArtwork === undefined || !movieForArtwork} onClick={() => { attachmentAutoAttempted.current = true; void retryAttachment() }}>{pending ? 'Saving artwork…' : attachmentError ? 'Retry artwork attachment' : 'Attach artwork'}</Button>}<Button type="button" variant="outline" disabled={pending} onClick={() => navigateIfCurrent(String(createdId))}>Continue to movie</Button></div>}
      </div>}
      <footer className="saga-drawer-footer">{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="saga-drawer-actions"><Button type="button" variant="outline" disabled={pending} onClick={close}>Cancel</Button>{mode === 'provider' && <Button type="button" variant="outline" disabled={pending} onClick={() => { sequence.current++; setProviderState('idle'); if (!manualTitle.trim()) setManualTitle(providerText.trim()); onManualEntry() }}>Enter manually</Button>}{mode === 'manual' && !createdId && <Button type="button" disabled={pending || !manualTitle.trim()} onClick={submitManual}>{pending ? 'Adding…' : error ? 'Retry add' : 'Add movie'}</Button>}</div></footer>
    </DialogContent>
  </Dialog>
}
