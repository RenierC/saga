import { useEffect, useState } from 'react'
import { useMutation, usePaginatedQuery } from 'convex/react'
import { X } from 'lucide-react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import type { CategoryKey } from '@/lib/categories'
import { HistoryRows, type HistoryRow } from '@/components/saga/HistoryRows'
import { Button } from '@/components/ui/button'
import { eventDate } from '@/lib/format'
import { saveFailed } from '@/lib/toasts'
import { cn } from '@/lib/utils'

/** Which date an event is: a start (Started, or a move to Active) or a finish (Finished, or a move to Completed). */
function dateOf(row: HistoryRow): 'started' | 'finished' | null {
  const change = row.change as { type: string; to?: unknown }
  if (change.type === 'started' || (change.type === 'status' && change.to === 'active')) return 'started'
  if (change.type === 'completed' || (change.type === 'status' && change.to === 'completed')) return 'finished'
  return null
}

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
    const date = dateOf(row)
    if (date === 'started') started = row
    if (date === 'finished') finished ??= row
  }
  return { started, finished, settled: status === 'Exhausted', rows: result.results }
}

/** Removes a start or a finish in two taps: × turns into "Remove", which removes it. Leaving it puts × back. */
function RemoveDate({ itemId, row }: { itemId: Id<'items'>; row: HistoryRow }) {
  const removeDate = useMutation(api.progress.removeDate)
  const [armed, setArmed] = useState(false)
  const date = dateOf(row) === 'started' ? 'start' : 'finish'
  return (
    <Button
      variant="secondary"
      size="sm"
      aria-label={armed ? undefined : `Remove the ${date} on ${eventDate(row.at, row.precision)}`}
      className={cn(
        'h-6 px-1.5 text-muted-foreground hover:text-foreground max-md:-my-3 max-md:h-touch max-md:min-w-touch',
        armed && 'border-destructive text-destructive hover:border-destructive hover:text-destructive',
      )}
      onBlur={() => setArmed(false)}
      onKeyDown={(event) => event.key === 'Escape' && setArmed(false)}
      onClick={() => {
        if (!armed) return setArmed(true)
        removeDate({ id: itemId, eventId: row._id as Id<'events'> }).catch(() =>
          saveFailed(`Couldn’t remove this ${date}.`),
        )
      }}
    >
      {armed ? 'Remove' : <X aria-hidden />}
    </Button>
  )
}

/** History: the item's events, eight at first, with "Log a past date". A start or a finish can be removed. */
export function History({
  itemId,
  rows,
  category,
  onLogDate,
}: {
  itemId: Id<'items'>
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
      <HistoryRows
        rows={all ? rows : rows.slice(0, 8)}
        category={category}
        end={(row) => (dateOf(row) ? <RemoveDate key={row._id} itemId={itemId} row={row} /> : null)}
      />
      {rows.length > 8 && (
        <button type="button" className="t-label hover:text-foreground" onClick={() => setAll((open) => !open)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  )
}
