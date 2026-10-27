import { useEffect, useCallback } from 'react'
import { X } from 'lucide-react'
import { Dialog, DialogContent } from '@/components/ui/dialog'

interface ArtLightboxProps {
  src: string | null
  alt: string
  open: boolean
  onClose: () => void
}

export function ArtLightbox({ src, alt, open, onClose }: ArtLightboxProps) {
  // Esc to close
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    },
    [onClose]
  )

  useEffect(() => {
    if (!open) return
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, handleKeyDown])

  if (!src) return null

  return (
    <Dialog open={open} onOpenChange={open => !open && onClose()}>
      <DialogContent
        className="art-lightbox-content p-0 border-0 bg-transparent shadow-none max-w-none w-auto h-auto"
        showCloseButton={false}
      >
        {/* Backdrop — clicking it triggers Dialog's onOpenChange (since no radix overlay is rendered) */}
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <div
          className="fixed inset-0 z-0 cursor-pointer"
          onClick={onClose}
          aria-hidden="true"
        />
        {/* Image */}
        <div className="relative z-10 flex items-center justify-center min-w-screen min-h-screen">
          <img
            src={src}
            alt={alt}
            className="max-w-[95vw] max-h-[95vh] object-contain rounded-lg shadow-2xl"
          />
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 rounded-full p-2 bg-black/60 text-white/80 hover:text-white hover:bg-black/80 transition-colors cursor-pointer"
            aria-label="Close lightbox"
          >
            <X size={20} />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
