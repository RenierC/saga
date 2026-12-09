import { useEffect, useState } from 'react'
import { usePaginatedQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import type { CategoryKey } from '@/lib/categories'
import { HistoryRows, type HistoryRow } from '@/components/saga/HistoryRows'
import { Button } from '@/components/ui/button'

/** The item's events, newest first, and the dates derived from them: when you first started and last finished.
 * `settled` is true once every event has loaded, so a missing date can be told from one still on its way. */
export function useItemHistory(id: Id<'items'>) {
  const result = usePaginatedQuery(api.activity.history, { itemId: id }, { initialNumItems: 100 })
  const { status, loadMore } = result
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(100)
  }, [status, loadMore])
  let started: HistoryRow | null = null
  let finished: HistoryRow | null = null
  for (const row of result.results) {
    const change = row.change as { type: string; to?: unknown }
    if (change.type === 'started' || (change.type === 'status' && change.to === 'active')) started = row
    if ((change.type === 'status' && change.to === 'completed') || change.type === 'completed') finished ??= row
  }
  return { started, finished, settled: status === 'Exhausted', rows: result.results }
}

/** History: the item's events, eight at first, with "Log a past date". */
export function History({
  rows,
  category,
  onLogDate,
}: {
  rows: HistoryRow[]
  category: CategoryKey
  onLogDate: () => void
}) {
  const [all, setAll] = useState(false)
  return (
    <section aria-labelledby="item-history" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="item-history" className="t-section">
          History
        </h2>
        <Button variant="secondary" size="sm" onClick={onLogDate}>
          Log a past date
        </Button>
      </div>
      <HistoryRows rows={all ? rows : rows.slice(0, 8)} category={category} />
      {rows.length > 8 && (
        <button type="button" className="t-label hover:text-foreground" onClick={() => setAll((open) => !open)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  )
}
