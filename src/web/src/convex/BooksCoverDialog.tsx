import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useBooksPort } from './BooksContext'
import { bookId } from './BooksContext'

function providerError(cause: unknown, fallback: string) {
  const message = cause instanceof Error ? cause.message : ''
  if (message.includes('Provider cover was superseded')) return 'A newer artwork choice was saved. Open Library artwork was not applied.'
  if (message.includes('Open Library cover request failed (HTTP') || message.includes('Open Library cover could not be reached') || message.includes('Open Library cover request timed out')) {
    return 'Open Library artwork could not be loaded. Your current artwork choice is unchanged. Retry when you’re ready.'
  }
  return fallback
}

export function BooksCoverDialog({ id, open, coverImage, coverMode, coverState, providerCoverAvailable, providerRetryAvailable, hasProviderSource, onClose }: {
  id: string; open: boolean; coverImage: string | null; coverMode?: 'provider' | 'custom' | 'removed' | null
  coverState?: 'none' | 'loading' | 'failed' | 'absent' | 'ready' | 'custom_loading' | 'custom_failed'; providerCoverAvailable?: boolean; providerRetryAvailable?: boolean; hasProviderSource?: boolean; onClose: () => void
}) {
  const port = useBooksPort()
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [removed, setRemoved] = useState(false)
  const owner = useRef(id)
  const mounted = useRef(true)
  if (owner.current !== id) owner.current = id
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { setFile(null); setError(''); setRemoved(false) }, [id, open, coverImage])
  const close = () => { if (!busy) onClose() }
  const save = async () => {
    if (!file) { setError('Choose an image first.'); return }
    setBusy(true); setError('')
    const target = id
    try { await port.saveCover(bookId(id), file); if (mounted.current && owner.current === target) onClose() }
    catch (cause) { if (mounted.current && owner.current === target) setError(cause instanceof Error ? cause.message : 'Could not save cover. Retry.') }
    finally { if (mounted.current && owner.current === target) setBusy(false) }
  }
  const remove = async () => {
    setBusy(true); setError('')
    const target = id
    try { await port.removeCover({ id: bookId(id) }); if (mounted.current && owner.current === target) setRemoved(true) }
    catch (cause) { if (mounted.current && owner.current === target) setError(cause instanceof Error ? cause.message : 'Could not remove cover. Retry.') }
    finally { if (mounted.current && owner.current === target) setBusy(false) }
  }
  const restoreProvider = async () => {
    setBusy(true); setError(''); setRemoved(false)
    const target = id
    try { await port.restoreProviderCover({ id: bookId(id) }) }
    catch (cause) { if (mounted.current && owner.current === target) setError(providerError(cause, 'Could not restore Open Library artwork. Retry.')) }
    finally { if (mounted.current && owner.current === target) setBusy(false) }
  }
  const retryProvider = async () => {
    setBusy(true); setError('')
    const target = id
    try { await port.loadProviderCover({ id: bookId(id), retry: true }) }
    catch (cause) { if (mounted.current && owner.current === target) setError(providerError(cause, 'Open Library artwork could not be loaded. Retry once.')) }
    finally { if (mounted.current && owner.current === target) setBusy(false) }
  }
  const mode = coverMode ?? null
  const state = coverState ?? 'none'
  const status = removed || mode === 'removed' ? 'Artwork removed. This choice is saved.'
    : state === 'custom_loading' ? 'Optimizing and saving custom artwork…'
      : state === 'custom_failed' ? 'Custom artwork could not be saved. Your previous artwork is unchanged.'
        : state === 'loading' ? 'Loading selected Open Library artwork…'
      : state === 'failed' ? 'Open Library artwork could not be loaded.'
        : state === 'absent' ? 'Open Library did not provide artwork for this selected result.'
          : mode === 'custom' ? 'Custom artwork is active.'
            : providerCoverAvailable ? 'Open Library artwork is active.' : 'No artwork is attached.'
  return <Dialog open={open} onOpenChange={next => !next && close()}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>Change artwork</DialogTitle></header>
      <div className="saga-drawer-body">
        {coverImage && !removed && <img className="max-h-48 w-auto rounded-md object-contain" src={coverImage} alt="Current book cover" />}
        <p role="status" className="text-sm text-muted-foreground">{status}</p>
        <div className="saga-drawer-field"><label htmlFor="convex-book-cover">Cover image</label><input id="convex-book-cover" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => { setFile(event.target.files?.[0] ?? null); setError('') }} /><small>PNG, JPEG, or WebP · original up to 20 MiB · optimized JPEG renditions</small></div>
        {hasProviderSource && mode !== 'provider' && <Button type="button" variant="outline" disabled={busy} aria-label="Restore Open Library artwork" onClick={() => void restoreProvider()}>Restore Open Library artwork</Button>}
        {hasProviderSource && mode === 'provider' && state === 'failed' && providerRetryAvailable !== false && <Button type="button" variant="outline" disabled={busy} aria-label="Retry Open Library artwork" onClick={() => void retryProvider()}>{busy ? 'Retrying…' : 'Retry Open Library artwork'}</Button>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <footer className="saga-drawer-footer"><div className="saga-drawer-actions"><Button type="button" variant="outline" disabled={busy} aria-label={coverImage && !removed ? 'Remove cover' : 'Remove all artwork'} onClick={() => void remove()}>{busy ? 'Saving…' : coverImage && !removed ? 'Remove cover' : 'Remove all artwork'}</Button><Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button><Button type="button" disabled={busy || !file} aria-label={error ? 'Retry' : 'Save artwork'} onClick={() => void save()}>{busy ? 'Saving…' : error ? 'Retry' : 'Save artwork'}</Button></div></footer>
    </DialogContent>
  </Dialog>
}
