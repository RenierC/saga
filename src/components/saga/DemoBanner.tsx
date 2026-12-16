import { useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'

const REPO = 'https://github.com/RenierC/saga'

/** Whether this is the public demo deployment: it resets every night and takes no uploads. */
export function useDemo() {
  return useQuery(api.demo.mode) === true
}

/** One quiet line across the top of the demo. */
export function DemoBanner() {
  return (
    <p className="t-label flex flex-wrap items-center justify-center gap-x-1 border-b border-border bg-surface px-4 py-2 text-center text-muted-foreground">
      <span>This is a demo. Changes reset every night.</span>
      <a
        href={REPO}
        target="_blank"
        rel="noreferrer"
        className="text-foreground underline underline-offset-2 hover:text-primary"
      >
        Run your own
      </a>
    </p>
  )
}
