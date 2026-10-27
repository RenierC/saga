'use client'
import { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AlertTriangle } from 'lucide-react'

interface ConfirmOptions {
  title: string
  description: string
  confirmationLabel?: string
}

interface ConfirmDialogState extends ConfirmOptions {
  resolve: (value: boolean) => void
}

interface ConfirmContextType {
  confirm: (options: ConfirmOptions) => Promise<boolean>
}

const ConfirmContext = createContext<ConfirmContextType | null>(null)

export function useConfirm(): ConfirmContextType {
  const ctx = useContext(ConfirmContext)
  if (!ctx) throw new Error('useConfirm must be used within a <ConfirmDialogProvider>')
  return ctx
}

// ── Dialog component ────────────────────────────────────────────────────────

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmationLabel: string
  onConfirm: () => void
  onCancel: () => void
}

function ConfirmDialog({ open, title, description, confirmationLabel, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={nextOpen => !nextOpen && onCancel()}>
      <DialogContent
        role="alertdialog"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-description"
        showCloseButton={false}
        className="border-destructive/45 bg-card p-6 text-card-foreground sm:max-w-sm"
      >
        <DialogHeader className="flex-row items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
          <div className="space-y-2">
            <DialogTitle id="confirm-dialog-title" className="text-base font-semibold text-foreground">{title}</DialogTitle>
            <DialogDescription id="confirm-dialog-description">{description}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogFooter className="mt-2 flex-row justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
          <Button variant="destructive" size="sm" onClick={onConfirm}>{confirmationLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Provider ────────────────────────────────────────────────────────────────

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ConfirmDialogState | null>(null)
  const resolvingRef = useRef(false)
  const pendingResolveRef = useRef<((value: boolean) => void) | null>(null)

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      pendingResolveRef.current?.(false)
      pendingResolveRef.current = resolve
      resolvingRef.current = false
      setState({ ...options, resolve })
    })
  }, [])

  const handleConfirm = useCallback(() => {
    if (resolvingRef.current) return
    resolvingRef.current = true
    pendingResolveRef.current?.(true)
    pendingResolveRef.current = null
    setState(null)
  }, [])

  const handleCancel = useCallback(() => {
    if (resolvingRef.current) return
    resolvingRef.current = true
    pendingResolveRef.current?.(false)
    pendingResolveRef.current = null
    setState(null)
  }, [])

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <ConfirmDialog
        open={!!state}
        title={state?.title ?? ''}
        description={state?.description ?? ''}
        confirmationLabel={state?.confirmationLabel ?? 'Confirm'}
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    </ConfirmContext.Provider>
  )
}
