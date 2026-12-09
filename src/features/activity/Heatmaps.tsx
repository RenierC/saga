import { useLayoutEffect, useRef, useState } from 'react'
import { Chip } from '@/components/saga/Chip'
import { dayDate, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { localKey, periodStart, type PeriodMode } from './period'

/** Shading is relative to the busiest cell in view, on a log scale so one huge day (an import) doesn't wash out
 * the rest: 0 is empty, 1–4 the steps up to the maximum. */
const levelOf = (count: number, max: number) =>
  count === 0 ? 0 : Math.max(1, Math.ceil((Math.log(count + 1) / Math.log(max + 1)) * 4))
const SHADES = [
  'bg-foreground/5 text-muted-foreground',
  'bg-status-active/25',
  'bg-status-active/45',
  'bg-status-active/70',
  'bg-status-active text-status-active-foreground',
]
const cell =
  'rounded-[3px] transition-colors duration-fast ease-out enabled:hover:ring-1 enabled:hover:ring-foreground/40'

function Legend() {
  return (
    <div className="t-label flex items-center gap-1.5">
      Fewer
      {SHADES.map((shade) => (
        <span key={shade} className={cn('size-3 rounded-[2px]', shade)} />
      ))}
      More
    </div>
  )
}

export type Go = (mode: PeriodMode, date: Date) => void
const monthName = (date: Date) => date.toLocaleDateString(undefined, { month: 'short' })

/** Week and month: weekday columns with day numbers; a click shows that day's titles. */
export function MonthGrid({
  mode,
  start,
  perDay,
  day,
  onDay,
}: {
  mode: 'week' | 'month'
  start: Date
  perDay: Map<string, number>
  day: string | null
  onDay: (key: string | null) => void
}) {
  const first = periodStart('week', start)
  const length = mode === 'week' ? 7 : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  const lead = mode === 'week' ? 0 : Math.round((start.getTime() - first.getTime()) / 86_400_000)
  const days = Array.from({ length }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  const max = Math.max(1, ...days.map((date) => perDay.get(localKey(date)) ?? 0))
  return (
    <section aria-label="Days" className="space-y-2">
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="t-label text-center">
            {new Date(first.getFullYear(), first.getMonth(), first.getDate() + i).toLocaleDateString(undefined, {
              weekday: 'narrow',
            })}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {days.map((date) => {
          const key = localKey(date)
          const count = perDay.get(key) ?? 0
          return (
            <button
              key={key}
              type="button"
              disabled={count === 0}
              aria-pressed={day === key}
              aria-label={`${dayDate(date.getTime())}: ${plural(count, 'title')}`}
              onClick={() => onDay(day === key ? null : key)}
              className={cn(
                't-value grid h-8 place-items-center max-md:h-touch',
                cell,
                SHADES[levelOf(count, max)],
                day === key && 'ring-2 ring-foreground',
              )}
            >
              {date.getDate()}
            </button>
          )
        })}
      </div>
      <Legend />
    </section>
  )
}

/** Year: a contribution-style heatmap, one column per week and one row per weekday. A day shows its titles; a month
 * name opens that month. Wider than a phone, so it scrolls sideways there, with the current month in view. */
export function YearHeatmap({
  start,
  perDay,
  day,
  onDay,
  go,
  scale,
}: {
  start: Date
  perDay: Map<string, number>
  day: string | null
  onDay: (key: string | null) => void
  go: Go
  /** All time shades every year against the busiest day overall, so years compare. */
  scale?: number
}) {
  const year = start.getFullYear()
  const first = periodStart('week', start)
  const weeks = Math.ceil((new Date(year, 11, 31).getTime() - first.getTime()) / (7 * 86_400_000)) + 1
  const dates = Array.from(
    { length: weeks * 7 },
    (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i),
  )
  const max = scale ?? Math.max(1, ...dates.map((date) => perDay.get(localKey(date)) ?? 0))
  const columns = { gridTemplateColumns: `1.25rem repeat(${weeks}, minmax(0, 1fr))` }
  const weekOf = (date: Date) => Math.floor((date.getTime() - first.getTime()) / (7 * 86_400_000))
  const today = new Date()
  const currentMonth = today.getFullYear() === year ? today.getMonth() : null
  // On load the current month sits in the middle (another year: its end), so the scroll starts where you are.
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = scroller.current
    if (!node) return
    const month = node.querySelector<HTMLElement>('[data-current-month]')
    node.scrollLeft = month ? month.offsetLeft + month.offsetWidth / 2 - node.clientWidth / 2 : node.scrollWidth
  }, [year])
  return (
    <section aria-label={`Days of ${year}`} className="space-y-2">
      <div ref={scroller} className="relative overflow-x-auto pb-1">
        <div className="min-w-[44rem] space-y-1 max-md:min-w-[54rem]">
          <div className="grid gap-[3px]" style={columns}>
            {Array.from({ length: 12 }, (_, month) => {
              const date = new Date(year, month, 1)
              return (
                <button
                  key={month}
                  type="button"
                  data-current-month={month === currentMonth || undefined}
                  onClick={() => go('month', date)}
                  className="t-label text-left whitespace-nowrap hover:text-foreground hover:underline"
                  style={{ gridColumn: `${weekOf(date) + 2} / span 4` }}
                >
                  {monthName(date)}
                </button>
              )
            })}
          </div>
          <div className="grid grid-flow-col grid-rows-7 gap-[3px]" style={columns}>
            {['M', '', 'W', '', 'F', '', ''].map((name, i) => (
              <span key={`label-${i}`} className="t-micro leading-none text-muted-foreground">
                {name}
              </span>
            ))}
            {dates.map((date) => {
              const key = localKey(date)
              if (date.getFullYear() !== year) return <span key={key} />
              const count = perDay.get(key) ?? 0
              return (
                <button
                  key={key}
                  type="button"
                  disabled={count === 0}
                  aria-pressed={day === key}
                  aria-label={`${dayDate(date.getTime())}: ${plural(count, 'title')}`}
                  title={`${dayDate(date.getTime())}: ${plural(count, 'title')}`}
                  onClick={() => onDay(day === key ? null : key)}
                  className={cn(
                    'aspect-square',
                    cell,
                    SHADES[levelOf(count, max)],
                    day === key && 'ring-2 ring-foreground',
                  )}
                />
              )
            })}
          </div>
        </div>
      </div>
      <Legend />
    </section>
  )
}

/** All time (decided): the same year heatmap, one year at a time, picked in a bordered year control like the period's;
 * beside it, how many titles that year touched, in words. Every year is shaded on one scale, so switching compares honestly. */
export function AllTimeHeatmap({
  perDay,
  yearTitles,
  ...props
}: {
  perDay: Map<string, number>
  yearTitles: Map<number, number>
  day: string | null
  onDay: (key: string | null) => void
  go: Go
}) {
  const years = [...yearTitles.keys()].sort((a, b) => a - b)
  const [picked, setPicked] = useState<number | null>(null)
  if (!years.length) return null
  const year = picked !== null && yearTitles.has(picked) ? picked : years.at(-1)!
  const scale = Math.max(1, ...perDay.values())
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Year">
          {years.map((y) => (
            <Chip key={y} selected={y === year} onClick={() => setPicked(y)}>
              {y}
            </Chip>
          ))}
        </div>
        <p className="t-body text-muted-foreground">
          <span className="t-value text-foreground">{yearTitles.get(year)}</span>{' '}
          {yearTitles.get(year) === 1 ? 'title' : 'titles'} in {year}
        </p>
      </div>
      <YearHeatmap key={year} start={new Date(year, 0, 1)} scale={scale} perDay={perDay} {...props} />
    </div>
  )
}
