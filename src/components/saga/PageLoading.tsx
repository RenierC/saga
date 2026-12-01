import { Loader2 } from 'lucide-react'

/** Centered spinner with a label, for whole-page and whole-pane loading states. */
export function PageLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex h-full min-h-[50vh] w-full flex-col items-center justify-center gap-3 text-muted-foreground"
    >
      <Loader2 className="size-6 animate-spin" aria-hidden="true" />
      <span className="text-sm">{label}</span>
    </div>
  )
}
