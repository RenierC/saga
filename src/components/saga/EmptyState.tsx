import type { ReactNode } from 'react'

/** A centred, calm statement for an empty or missing view, with an optional action. */
export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-center justify-center py-16 text-center">
      <p className="t-section">{title}</p>
      {hint && <p className="t-body mt-1 text-muted-foreground">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
