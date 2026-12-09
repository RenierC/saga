import { useState } from 'react'
import { RowsSkeleton } from '@/components/saga/RowsSkeleton'
import { ChevronDown } from 'lucide-react'
import { useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { CategoryKey } from '@/lib/categories'
import { cn } from '@/lib/utils'
import { quietButton, TitleList } from './TitleRows'

export type Span = { from: number; to: number }

/** The titles of one bounded span (a week, a month or a day), with the titles only added kept in a fold. Their
 * events are read only while this is on screen. */
export function PeriodTitles({
  span,
  category,
  empty,
  yearOnly,
}: {
  span: Span
  category: CategoryKey | 'all'
  empty: string
  yearOnly?: boolean
}) {
  const titles = useQuery(api.activity.titles, {
    ...span,
    ...(category === 'all' ? {} : { category }),
    ...(yearOnly ? { yearOnly } : {}),
  })
  const [addedOpen, setAddedOpen] = useState(false)
  if (!titles) return <RowsSkeleton />
  return (
    <>
      {titles.journal.length ? (
        <TitleList titles={titles.journal} words={category} />
      ) : (
        <p className="t-body text-muted-foreground">{empty}</p>
      )}
      {titles.additions.length > 0 && (
        <div className="space-y-2 pt-2">
          <button
            type="button"
            aria-expanded={addedOpen}
            onClick={() => setAddedOpen((value) => !value)}
            className={quietButton}
          >
            Added, not started yet · {titles.additions.length}
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={cn('transition-transform', addedOpen && 'rotate-180')}
            />
          </button>
          {addedOpen && <TitleList titles={titles.additions} words={category} />}
        </div>
      )}
    </>
  )
}

export type MonthGroup = { key: string; label: string; count: number; span: Span; yearOnly?: boolean }

/** Year and all time: the months, newest first and the newest open; a month loads its titles only when open. */
export function MonthGroups({ months, category }: { months: MonthGroup[]; category: CategoryKey | 'all' }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(months.slice(0, 1).map((month) => month.key)))
  return (
    <div className="space-y-1">
      {months.map((month) => (
        <section key={month.key} className="space-y-1">
          <button
            type="button"
            aria-expanded={open.has(month.key)}
            onClick={() =>
              setOpen((current) => {
                const next = new Set(current)
                if (!next.delete(month.key)) next.add(month.key)
                return next
              })
            }
            className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover max-md:min-h-touch"
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={cn('text-muted-foreground transition-transform', !open.has(month.key) && '-rotate-90')}
            />
            <span className="t-caption">{month.label}</span>
            <span className="t-value text-muted-foreground">{month.count}</span>
          </button>
          {open.has(month.key) && (
            <PeriodTitles
              span={month.span}
              yearOnly={month.yearOnly}
              category={category}
              empty="Nothing but additions this month."
            />
          )}
        </section>
      ))}
    </div>
  )
}
