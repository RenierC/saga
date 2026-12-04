import type { RefObject } from 'react'
import { X } from 'lucide-react'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

/** Full-size cover art over the page; a click outside the image or Escape closes it. */
export function Lightbox({
  src,
  alt,
  open,
  onClose,
  returnFocusRef,
}: {
  src: string | null
  alt: string
  open: boolean
  onClose: () => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
}) {
  if (!src) return null
  const closeOnBackdrop = (event: React.PointerEvent) => {
    if (event.target === event.currentTarget) onClose()
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        variant="lightbox"
        showCloseButton={false}
        className="overflow-visible"
        onPointerDown={closeOnBackdrop}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef.current?.focus()
        }}
      >
        <DialogTitle className="sr-only">{alt}</DialogTitle>
        <DialogDescription className="sr-only">Full-size cover artwork for {alt}</DialogDescription>
        <div
          className="relative flex size-full min-h-0 min-w-0 cursor-zoom-out items-center justify-center p-[clamp(1rem,3vw,3rem)]"
          onPointerDown={closeOnBackdrop}
        >
          <img src={src} alt={alt} className="block max-h-full max-w-full cursor-default object-contain shadow-2xl" />
          <DialogClose asChild>
            <button
              type="button"
              aria-label="Close lightbox"
              className="absolute top-4 right-4 grid size-touch place-items-center rounded-full border border-border bg-popover/90 text-foreground hover:bg-secondary active:bg-secondary/70 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ring"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
