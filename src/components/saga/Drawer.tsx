import { useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'

/** A side drawer on desktop and a bottom sheet on phones: a title, a scrolling body and a footer of actions.
 * While `busy`, Escape and outside clicks don't close it. Closing returns focus to whatever had it when it opened
 * (the control that opened it), as a Radix trigger would. */
export function Drawer({
  title,
  open = true,
  onClose,
  busy = false,
  footer,
  onEscapeKeyDown,
  children,
}: {
  title: string
  /** Callers that mount it only while open can leave this out; keep it mounted to let the sheet slide away. */
  open?: boolean
  onClose: () => void
  busy?: boolean
  footer?: ReactNode
  /** Call `event.preventDefault()` to keep the drawer open (a step inside it going back instead). */
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  children: ReactNode
}) {
  const opener = useRef<HTMLElement | null>(null)
  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        variant="drawer"
        showCloseButton={false}
        aria-describedby={undefined}
        onEscapeKeyDown={onEscapeKeyDown}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          // A drawer that opened as this one closed (⋯ → Edit details) keeps the focus.
          if (document.querySelector('[role="dialog"][data-state="open"]')) return
          if (opener.current?.isConnected) opener.current.focus()
        }}
      >
        <header className="border-b border-border px-5 py-3">
          <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-border md:hidden" />
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="t-section">{title}</DialogTitle>
            <DialogClose asChild>
              <Button variant="quiet" size="icon-sm" className="shrink-0 bg-secondary">
                <XIcon />
                <span className="sr-only">Close</span>
              </Button>
            </DialogClose>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
            {footer}
          </footer>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** A labelled field inside a drawer. */
export function DrawerField({
  id,
  label,
  hint,
  children,
}: {
  id: string
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="t-label">
        {label}
      </label>
      {children}
      {hint && <small className="t-label">{hint}</small>}
    </div>
  )
}

/** A choice in a sheet: a 44 px row on phones, the chosen one filled. */
export const sheetRow = (selected: boolean) =>
  cn(
    't-body flex h-touch w-full items-center justify-between rounded-md px-3 text-left transition-colors duration-fast',
    selected ? 'bg-selected text-foreground' : 'text-foreground/70 hover:bg-hover hover:text-foreground',
  )
