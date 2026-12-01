import { useState } from 'react'
import { useMutation } from 'convex/react'
import type { FunctionArgs } from 'convex/server'
import { api } from '../../../../../convex/_generated/api'
import type { Id } from '../../../../../convex/_generated/dataModel'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { normalizeBookCover } from '@/convex/normalizeBookCover'

type Choice = FunctionArgs<typeof api.items.setCover>['choice']

/** Change an item's cover: a pasted HTTPS URL, an uploaded image, the provider's artwork, or none. */
export function CoverDrawer({ id, coverUrl, hasProviderCover, onClose }: { id: Id<'items'>; coverUrl: string | null; hasProviderCover: boolean; onClose: () => void }) {
  const setCover = useMutation(api.items.setCover)
  const uploadUrl = useMutation(api.items.generateCoverUploadUrl)
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (choose: () => Promise<Choice>) => {
    setBusy(true); setError('')
    try { await setCover({ id, choice: await choose() }); onClose() }
    catch (cause) { setError(cause instanceof Error && !cause.message.includes('[CONVEX') ? cause.message : 'Could not save artwork. Check the image or URL, then retry.') }
    finally { setBusy(false) }
  }
  const upload = async (picked: File): Promise<Choice> => {
    const image = await normalizeBookCover(picked)
    const response = await fetch(await uploadUrl(), { method: 'POST', headers: { 'Content-Type': image.type }, body: image })
    if (!response.ok) throw new Error('Upload failed')
    const { storageId } = await response.json() as { storageId: Id<'_storage'> }
    return { kind: 'upload', storageId }
  }
  const validUrl = (() => { try { return new URL(url).protocol === 'https:' } catch { return false } })()
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>Change artwork</DialogTitle></header>
      <div className="saga-drawer-body">
        {coverUrl && <img src={coverUrl} alt="Current artwork" className="mx-auto max-h-48 max-w-full object-contain" />}
        <div className="saga-drawer-field"><label htmlFor="cover-url">HTTPS image URL</label><input id="cover-url" className="w-full rounded border border-border bg-background p-2" type="url" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://…" />
          <Button type="button" variant="outline" disabled={busy || !validUrl} onClick={() => void save(async () => ({ kind: 'url', url }))}>Use image URL</Button></div>
        <div className="saga-drawer-field"><label htmlFor="cover-file">Upload image</label><input id="cover-file" className="block w-full text-sm" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => setFile(event.target.files?.[0] ?? null)} />
          <small>PNG, JPEG, or WebP · resized in your browser before upload</small>
          <Button type="button" variant="outline" disabled={busy || !file} onClick={() => file && void save(() => upload(file))}>Save uploaded artwork</Button></div>
        {hasProviderCover && <Button type="button" variant="outline" disabled={busy} onClick={() => void save(async () => ({ kind: 'provider' }))}>Use provider artwork</Button>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void save(async () => ({ kind: 'none' }))}>Remove artwork</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <footer className="saga-drawer-footer"><div className="saga-drawer-actions"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></div></footer>
    </DialogContent>
  </Dialog>
}
