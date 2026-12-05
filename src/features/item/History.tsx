import { useEffect, useState } from 'react'
import { usePaginatedQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import type { CategoryKey } from '@/lib/categories'
import { dayDate, eventParts, shortDate, type EventTone } from '@/lib/format'
import { STATUS_UI, isStatus } from '@/lib/status'
import { cn } from '@/lib/utils'

/** The item's events, newest first, and the dates derived from them: when you started and last finished. */
export function useItemHistory(id: Id<'items'>) {
  const result = usePaginatedQuery(api.activity.history, { itemId: id }, { initialNumItems: 100 })
  const { status, loadMore } = result
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(200)
  }, [status, loadMore])
  let started: number | null = null
  let finished: number | null = null
  for (const row of result.results) {
    const change = row.change as { type: string; to?: unknown }
    if (change.type === 'status' && change.to === 'active') started = row.at
    if ((change.type === 'status' && change.to === 'completed') || change.type === 'completed') finished ??= row.at
  }
  return { started, finished, rows: result.results }
}

const toneClass = (tone: EventTone | undefined) =>
  tone === undefined
    ? undefined
    : isStatus(tone)
      ? STATUS_UI[tone].text
      : tone === 'rating'
        ? 'text-rating'
        : 'text-muted-foreground'

type Row = { _id: string; at: number; change: unknown }

/** The compact event rows: date, kind in its color, what changed. Columns size to their widest entry. */
export function HistoryRows({ rows, category }: { rows: Row[]; category: CategoryKey }) {
  const thisYear = new Date().getFullYear()
  const date = (at: number) => (new Date(at).getFullYear() === thisYear ? dayDate(at) : shortDate(at))
  return (
    <ol className="grid grid-cols-[max-content_max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5">
      {rows.map((row) => {
        const event = eventParts(row.change as Parameters<typeof eventParts>[0], category)
        return (
          <li key={row._id} className="contents">
            <time className="t-value text-muted-foreground" dateTime={new Date(row.at).toISOString()}>
              {date(row.at)}
            </time>
            <span className={cn('t-label font-semibold', toneClass(event.tone))}>{event.kind}</span>
            <span className="t-body min-w-0">
              {event.detail.map((part, index) => (
                <span key={index} className={toneClass(part.tone)}>
                  {part.text}
                </span>
              ))}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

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
