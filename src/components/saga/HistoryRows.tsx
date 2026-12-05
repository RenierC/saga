import type { CategoryKey } from '@/lib/categories'
import { dayDate, eventParts, shortDate, type EventTone } from '@/lib/format'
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
