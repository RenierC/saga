import { useState, useEffect, useRef } from 'react'
import { ImageIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LocalCoverInput } from '@/components/LocalCoverInput'
import type { LocalCoverInput as LocalCoverPayload } from '@/lib/localCover'
import { useUpdateItem } from '@/lib/queryhooks'
import { useSagaApi } from '@/lib/libraryRuntime'

interface ArtPickerProps {
  itemId: string
  currentCover: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave?: (newCover: string | null) => void
}

export function ArtPicker({ itemId, currentCover, open, onOpenChange, onSave }: ArtPickerProps) {
  const [preview, setPreview] = useState<string | null>(currentCover)
  const [localCover, setLocalCover] = useState<LocalCoverPayload | null | undefined>(undefined)
  const [coverProcessing, setCoverProcessing] = useState(false)
  const [alternates, setAlternates] = useState<string[]>([])
  const [loadingAlternates, setLoadingAlternates] = useState(false)
  const lifecycle = useRef(0)
  const updateMutation = useUpdateItem()
  const api = useSagaApi()

  useEffect(() => {
    if (!open) return
    let active = true
    const session = ++lifecycle.current
    setPreview(currentCover); setLocalCover(undefined); setCoverProcessing(false); setAlternates([]); setLoadingAlternates(true)
    api.getCoverAlternates(itemId).then(data => { if (active) setAlternates(data.alternates) })
      .catch(() => { if (active) setAlternates([]) }).finally(() => { if (active) setLoadingAlternates(false) })
    return () => { active = false; if (lifecycle.current === session) lifecycle.current++ }
  }, [open, itemId, currentCover, api.getCoverAlternates])

  const handleSelectAlternate = (url: string) => { setPreview(url); setLocalCover(undefined) }
  const handleSave = () => {
    if (coverProcessing) return
    const session = lifecycle.current
    const update = localCover !== undefined ? { id: itemId, localCover } : preview === currentCover ? null : { id: itemId, coverImage: preview }
    if (!update) { onOpenChange(false); return }
    updateMutation.mutate(update, {
      onSuccess: data => {
        if (lifecycle.current !== session) return
        const updated = (data as { item?: { coverImage: string | null } } | null)?.item
        onSave?.(updated?.coverImage ?? null); onOpenChange(false); toast.success('Cover updated')
      },
      onError: () => { if (lifecycle.current === session) toast.error('Could not save cover') },
    })
  }
  const handleCancel = () => { setPreview(currentCover); setLocalCover(undefined); onOpenChange(false) }
  const inputSession = lifecycle.current

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
      <DialogHeader><DialogTitle>Change cover</DialogTitle></DialogHeader>
      <div className="flex-1 overflow-y-auto space-y-5">
        <div className="space-y-2"><p className="text-xs font-medium text-muted-foreground uppercase tracking-widest">Preview</p>
          <div className="w-full aspect-[2/3] max-w-[180px] mx-auto rounded-xl overflow-hidden border border-border/70 bg-muted flex items-center justify-center">
            {preview ? <img src={preview} alt="Cover preview" className="w-full h-full object-contain" onError={event => { (event.target as HTMLImageElement).style.display = 'none' }} /> : <div className="flex flex-col items-center gap-2 text-muted-foreground/50"><ImageIcon className="w-8 h-8" /><span className="text-xs">No cover</span></div>}
          </div>
        </div>
        <LocalCoverInput key={`${open}:${itemId}`} value={preview} onProcessing={processing => { if (lifecycle.current === inputSession) setCoverProcessing(processing) }} onChange={(remoteUrl, bytes) => { if (lifecycle.current === inputSession) { setPreview(remoteUrl); setLocalCover(bytes) } }} />
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-widest">{loadingAlternates ? 'Loading alternates…' : alternates.length ? `${alternates.length} alternate${alternates.length !== 1 ? 's' : ''} found` : 'Alternates'}</p>
          {alternates.length ? <div className="flex gap-2 overflow-x-auto pb-1">{alternates.map((url, index) => <button key={index} type="button" onClick={() => handleSelectAlternate(url)} className="shrink-0 w-16 aspect-[2/3] rounded-lg overflow-hidden border-2 border-transparent hover:border-border" title="Use this cover"><img src={url} alt={`Alternate ${index + 1}`} className="w-full h-full object-cover" loading="lazy" onError={event => { (event.target as HTMLImageElement).style.display = 'none' }} /></button>)}</div> : !loadingAlternates && <p className="text-xs text-muted-foreground italic">No alternate art found.</p>}
        </div>
      </div>
      <DialogFooter><Button variant="outline" size="sm" onClick={handleCancel}>Cancel</Button><Button size="sm" onClick={handleSave} disabled={updateMutation.isPending || coverProcessing}>{updateMutation.isPending ? 'Saving…' : 'Save'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
