/** Marks the disposable scratch library (`bun dev`) so it is never mistaken for the owner's real one. */
export function ScratchLabel() {
  if (import.meta.env.VITE_SAGA_SCRATCH !== '1') return null
  return <span className="t-micro rounded-sm border border-border px-1 text-muted-foreground">Scratch</span>
}
