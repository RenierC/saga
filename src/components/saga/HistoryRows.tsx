import type { ReactNode } from 'react'
import type { Category } from '@/lib/categories'
import { eventWording, type Change, type EventTone } from '@/lib/events'
import { eventDate, type Precision } from '@/lib/format'
import { STATUS_UI, isStatus } from '@/lib/status'
import { cn } from '@/lib/utils'

const toneClass = (tone: EventTone | undefined) =>
  tone === undefined
    ? undefined
    : isStatus(tone)
      ? STATUS_UI[tone].text
      : tone === 'rating'
        ? 'text-rating'
        : 'text-muted-foreground'

export type HistoryRow = { _id: string; at: number; precision?: Precision; change: Change }

/** The compact event rows: date (as far as it's known), kind in its color, what changed, and optionally a control at
 * the end of a row (`end`). Columns size to their widest entry. */
export function HistoryRows({
  rows,
  category,
  end,
}: {
  rows: HistoryRow[]
  category: Category
  end?: (row: HistoryRow) => ReactNode
}) {
  return (
    <ol
      className={cn(
        'grid items-baseline gap-x-4 gap-y-1.5',
        end
          ? 'grid-cols-[max-content_max-content_minmax(0,1fr)_max-content]'
          : 'grid-cols-[max-content_max-content_minmax(0,1fr)]',
      )}
    >
      {rows.map((row) => {
        const event = eventWording(row.change, category)
        return (
          <li key={row._id} className="contents">
            <time className="t-value text-muted-foreground" dateTime={new Date(row.at).toISOString()}>
              {eventDate(row.at, row.precision, { short: true })}
            </time>
            <span className={cn('t-label', toneClass(event.tone))}>{event.kind}</span>
            <span className="t-body min-w-0">
              {event.detail.map((part, index) => (
                <span key={index} className={toneClass(part.tone)}>
                  {part.text}
                </span>
              ))}
            </span>
            {end && <span className="flex justify-end self-center">{end(row)}</span>}
          </li>
        )
      })}
    </ol>
  )
}
