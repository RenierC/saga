import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ConfirmDialog'
import { useLibrarySession } from '@/lib/LibrarySession'

function useResetDemo() {
  const queryClient = useQueryClient()
  const otherWritesPending = () => queryClient.getMutationCache().getAll().some(mutation =>
    mutation.state.status === 'pending' && mutation.options.mutationKey?.[0] !== 'demo-reset',
  )
  const waitForOtherWrites = () => new Promise<void>(resolve => {
    if (!otherWritesPending()) { resolve(); return }
    const unsubscribe = queryClient.getMutationCache().subscribe(() => {
      if (!otherWritesPending()) { unsubscribe(); resolve() }
    })
  })
  return useMutation({
    mutationKey: ['demo-reset'],
    onMutate: async () => {
      await waitForOtherWrites()
      await queryClient.cancelQueries()
    },
    mutationFn: async () => {
      await waitForOtherWrites()
      const response = await fetch('/api/libraries/demo/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })
      if (response.status !== 200) throw new Error(`Demo reset failed (${response.status})`)
      return response.json()
    },
    retry: false,
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['item'] })
      await queryClient.invalidateQueries()
    },
  })
}

export function LibraryModeIndicator({ library, className = '' }: { library: 'demo' | 'personal'; className?: string }) {
  if (library !== 'demo') return null
  return <span className={`rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium leading-4 text-primary ${className}`} aria-label="Demo library">Demo</span>
}

export function LibraryControl({ compactShell = false }: { compactShell?: boolean } = {}) {
  const { library, switchLibrary } = useLibrarySession()
  const isMutating = useIsMutating() > 0
  const [blocked, setBlocked] = useState(false)
  useEffect(() => { if (!isMutating) setBlocked(false) }, [isMutating])
  const target = library === 'demo' ? 'personal' : 'demo'
  const label = library === 'demo' ? 'Open my library' : 'Try demo'
  return <>
    <Button type="button" variant="outline" size="sm" className={compactShell ? 'cmd-demo-switch' : undefined} aria-label={compactShell && !isMutating ? label : undefined} onClick={() => setBlocked(!switchLibrary(target))} disabled={isMutating}>
      {isMutating ? 'Saving…' : compactShell && library === 'demo' ? <><span className="cmd-demo-switch-full">{label}</span><span className="cmd-demo-switch-compact" aria-hidden="true">My library →</span></> : label}
    </Button>
    {blocked && <span role="status" className="text-xs text-muted-foreground">Saving…</span>}
  </>
}

export function DemoResetControl() {
  const { confirm } = useConfirm()
  const mutation = useResetDemo()
  const queryClient = useQueryClient()
  const writesPending = useIsMutating({ predicate: current => current.options.mutationKey?.[0] !== 'demo-reset' }) > 0
  const [blocked, setBlocked] = useState(false)
  useEffect(() => { if (!writesPending) setBlocked(false) }, [writesPending])

  const reset = async () => {
    if (writesPending || mutation.isPending) { setBlocked(true); return }
    const accepted = await confirm({
      title: 'Reset demo',
      description: 'This clears the demo library.',
      confirmationLabel: 'Reset demo',
    })
    if (!accepted) return
    const hasPendingWrites = queryClient.getMutationCache().getAll().some(current =>
      current.state.status === 'pending' && current.options.mutationKey?.[0] !== 'demo-reset',
    )
    if (hasPendingWrites) { setBlocked(true); return }
    setBlocked(false)
    mutation.mutate()
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" variant="outline" size="sm" onClick={reset} disabled={mutation.isPending || writesPending}>
        {mutation.isPending || writesPending ? 'Saving…' : 'Reset demo'}
      </Button>
      {blocked && <span role="status" className="text-xs text-muted-foreground">Saving…</span>}
      {mutation.isError && <p role="alert" className="text-xs text-destructive">{mutation.error.message}</p>}
      {mutation.isSuccess && <p role="status" className="text-xs text-muted-foreground">Demo reset.</p>}
    </div>
  )
}
