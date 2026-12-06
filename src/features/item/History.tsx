import { useEffect, useState } from 'react'
import { usePaginatedQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import type { CategoryKey } from '@/lib/categories'
import { HistoryRows } from '@/components/saga/HistoryRows'

/** The item's events, newest first, and the dates derived from them: when you started and last finished. `settled`
 * is true once every event has loaded, so a missing date can be told from one still on its way. */
export function useItemHistory(id: Id<'items'>) {
  const result = usePaginatedQuery(api.activity.history, { itemId: id }, { initialNumItems: 100 })
  const { status, loadMore } = result
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(100)
  }, [status, loadMore])
  let started: number | null = null
  let finished: number | null = null
  for (const row of result.results) {
    const change = row.change as { type: string; to?: unknown }
    if (change.type === 'status' && change.to === 'active') started = row.at
    if ((change.type === 'status' && change.to === 'completed') || change.type === 'completed') finished ??= row.at
  }
  return { started, finished, settled: status === 'Exhausted', rows: result.results }
}

type Row = { _id: string; at: number; change: unknown }

/** History: the item's events, eight at first. */
export function History({ rows, category }: { rows: Row[]; category: CategoryKey }) {
  const [all, setAll] = useState(false)
  return (
    <section aria-labelledby="item-history" className="space-y-3">
      <h2 id="item-history" className="t-section">
        History
      </h2>
      <HistoryRows rows={all ? rows : rows.slice(0, 8)} category={category} />
      {rows.length > 8 && (
        <button type="button" className="t-label hover:text-foreground" onClick={() => setAll((open) => !open)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  )
}
