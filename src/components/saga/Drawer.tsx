import type { ReactNode } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

/** A side drawer on desktop and a bottom sheet on phones: a title, a scrolling body and a footer of actions.
 * While `busy`, Escape and outside clicks don't close it. */
export function Drawer({
  title,
  onClose,
  busy = false,
  footer,
  children,
}: {
  title: string
  onClose: () => void
  busy?: boolean
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent variant="drawer" aria-describedby={undefined}>
        <header className="border-b border-border px-5 py-4">
          <DialogTitle>{title}</DialogTitle>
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
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
      {hint && <small className="text-xs text-muted-foreground">{hint}</small>}
    </div>
  )
}
