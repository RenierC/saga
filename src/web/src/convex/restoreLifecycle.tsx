import { createContext, useContext, type ReactNode } from 'react'

/** Public, UI-safe subset of the demo restore lifecycle query. */
export type RestoreLifecycle = {
  generation: number
  status: string
  isBusy: boolean
}

const RestoreLifecycleContext = createContext<RestoreLifecycle>({ generation: 0, status: 'ready', isBusy: false })

export function RestoreLifecycleProvider({ value, children }: { value: RestoreLifecycle; children: ReactNode }) {
  return <RestoreLifecycleContext.Provider value={value}>{children}</RestoreLifecycleContext.Provider>
}

export function useRestoreLifecycle(): RestoreLifecycle {
  return useContext(RestoreLifecycleContext)
}

export function useExpectedGeneration() {
  return useRestoreLifecycle().generation
}

/**
 * Bind a create callback to the generation captured when its owning form/hook
 * rendered. Do not replace this with a ref to the newest lifecycle value: an
 * async callback begun before restore must retain its old generation.
 */
export function bindCreateGeneration<Args extends object, Result>(
  create: (args: Args & { expectedGeneration: number }) => Promise<Result>,
  generation: number,
): (args: Args) => Promise<Result> {
  return args => create({ ...args, expectedGeneration: generation })
}

/** Attach a captured generation to a create payload without mutating the input. */
export function withExpectedGeneration<Args extends object>(args: Args, generation: number): Args & { expectedGeneration: number } {
  return { ...args, expectedGeneration: generation }
}

/** Hide partial graph reads and all write surfaces during a restore operation. */
export function RestoreLifecycleGate({ lifecycle, children }: { lifecycle: RestoreLifecycle | undefined; children: ReactNode }) {
  if (!lifecycle) return <main role="alert" className="p-6 text-sm text-foreground">Library recovery status is unavailable. <button type="button" className="underline" onClick={() => window.location.reload()}>Retry</button></main>
  if (lifecycle.isBusy) {
    const message = lifecycle.status === 'capturing'
      ? 'Preparing the demo restore baseline…'
      : lifecycle.status === 'failed'
        ? 'Demo library recovery is required. Use the local demo restore operator to retry.'
        : 'Restoring the demo library…'
    return <main role="status" aria-live="polite" className="p-6 text-sm text-foreground">{message}</main>
  }
  return <RestoreLifecycleProvider value={lifecycle}>{children}</RestoreLifecycleProvider>
}
