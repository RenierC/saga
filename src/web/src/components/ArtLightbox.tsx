import { X } from 'lucide-react'
import type { RefObject } from 'react'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

interface ArtLightboxProps {
  src: string | null
  alt: string
  open: boolean
  onClose: () => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
}

export function ArtLightbox({ src, alt, open, onClose, returnFocusRef }: ArtLightboxProps) {
  if (!src) return null

  return (
    <Dialog open={open} onOpenChange={nextOpen => !nextOpen && onClose()}>
      <DialogContent
        variant="lightbox"
        className="art-lightbox-content"
        showCloseButton={false}
        onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          returnFocusRef.current?.focus()
        }}
      >
        <DialogTitle className="sr-only">{alt}</DialogTitle>
        <DialogDescription className="sr-only">Full-size cover artwork for {alt}</DialogDescription>
        <div className="art-lightbox-stage" onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}>
          <img src={src} alt={alt} className="art-lightbox-image" />
          <DialogClose asChild>
            <button type="button" className="art-lightbox-close" aria-label="Close lightbox">
              <X size={20} aria-hidden="true" />
            </button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
