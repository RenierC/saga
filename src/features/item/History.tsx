import { usePaginatedQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import type { CategoryKey } from '@/lib/categories'
import { describeEvent } from '@/lib/format'

/** The item's events, newest first. */
export function History({ id, category }: { id: Id<'items'>; category: CategoryKey }) {
  const result = usePaginatedQuery(api.activity.history, { itemId: id }, { initialNumItems: 20 })
  if (result.status === 'LoadingFirstPage') return <p className="text-sm text-muted-foreground">Loading history…</p>
  return (
    <section aria-label="History">
      <h3 className="detail-section-label">History</h3>
      <ol className="mt-2 space-y-1.5 text-sm">
        {result.results.map((row) => (
          <li key={row._id} className="flex justify-between gap-4">
            <span>{describeEvent(row.change, category)}</span>
            <time className="shrink-0 text-muted-foreground" dateTime={new Date(row.at).toISOString()}>
              {new Date(row.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
            </time>
          </li>
        ))}
      </ol>
      {result.status === 'CanLoadMore' && (
        <button type="button" className="detail-disclosure mt-2" onClick={() => result.loadMore(20)}>
          Show older
        </button>
      )}
    </section>
  )
}
