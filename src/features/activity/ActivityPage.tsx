import { useState } from 'react'
import { RowsSkeleton } from '@/components/saga/RowsSkeleton'
import { useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import { LibraryBig } from 'lucide-react'
import { Chip, ChipRow } from '@/components/saga/Chip'
import { categoryOf, getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { dayDate } from '@/lib/format'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { AllTimeHeatmap, MonthGrid, YearHeatmap, type Go } from './Heatmaps'
import { GenreSection } from './Genres'
import { PeriodPicker } from './PeriodPicker'
import { MonthGroups, PeriodTitles } from './PeriodTitles'
import { localDate, localKey, periodBounds, periodLabel, periodStart, type PeriodMode } from './period'
import { daySpan, monthGroups, perDay, titlesPerYear, totals } from './rollup'

const MODES: [PeriodMode, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
  ['all', 'All time'],
]

/** The counts in one line, non-zero only: "12 titles · 23 episodes · 11 finished · 14 added". */
export function Counts({ counts }: { counts: ReturnType<typeof totals> }) {
  const parts = [
    [counts.titles, counts.titles === 1 ? 'title' : 'titles'],
    [counts.episodes, counts.episodes === 1 ? 'episode' : 'episodes'],
    [counts.finished, 'finished'],
    [counts.added, 'added'],
  ] as const
  const shown = parts.filter(([count]) => count > 0)
  if (!shown.length) return null
  return (
    <p className="t-body text-muted-foreground">
      {shown.map(([count, word], i) => (
        <span key={word}>
          {i > 0 && ' · '}
          <span className="t-value text-foreground">{count}</span> {word}
        </span>
      ))}
    </p>
  )
}

/** `/activity`: what you did, read from the per-day rollup; a period's titles load only for the span on screen. */
export function ActivityPage() {
  useDocumentTitle('Activity')
  const [mode, setMode] = useState<PeriodMode>('month')
  const [dateKey, setDateKey] = useState(() => localKey(new Date()))
  const [category, setCategory] = useState<CategoryKey | 'all'>('all')
  const [day, setDay] = useState<string | null>(null)
  const { visibleCategories } = useCategoryPreferences()
  const bounds = periodBounds(mode, dateKey)
  const period = { ...bounds, ...(category === 'all' ? {} : { category }) }
  const days = useQuery(api.activity.days, period)
  const genres = useQuery(api.activity.genres, period)
  const label = mode === 'all' ? 'all time' : periodLabel(mode, dateKey)
  const change = (next: () => void) => {
    setDay(null)
    next()
  }
  const go: Go = (nextMode, date) =>
    change(() => {
      setMode(nextMode)
      setDateKey(localKey(date))
    })

  const counts = days ? perDay(days) : new Map<string, number>()
  const start = periodStart(mode === 'all' ? 'month' : mode, localDate(dateKey))
  const calendar = !days ? null : mode === 'year' ? (
    <YearHeatmap start={start} perDay={counts} day={day} onDay={setDay} go={go} />
  ) : mode === 'all' ? (
    <AllTimeHeatmap perDay={counts} yearTitles={titlesPerYear(days)} day={day} onDay={setDay} go={go} />
  ) : (
    <MonthGrid mode={mode} start={start} perDay={counts} day={day} onDay={setDay} />
  )
  const wide = mode === 'year' || mode === 'all'
  const nothing = days?.length === 0

  return (
    <div className="@container min-h-full px-4 py-6 @3xl:px-8 @3xl:py-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="space-y-4">
          <h1 className="t-display max-md:hidden">Activity</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex gap-1.5 py-1.5" role="group" aria-label="Period">
              {MODES.map(([key, text]) => (
                <Chip key={key} selected={mode === key} onClick={() => change(() => setMode(key))}>
                  {text}
                </Chip>
              ))}
            </div>
            <PeriodPicker mode={mode} dateKey={dateKey} onChange={(key) => change(() => setDateKey(key))} />
          </div>
          <ChipRow role="group" aria-label="Category" className="-mx-4 px-4 @3xl:-mx-8 @3xl:px-8">
            {(['all', ...visibleCategories] as const).map((key) => {
              const Icon = key === 'all' ? LibraryBig : categoryOf(key).icon
              return (
                <Chip key={key} selected={category === key} onClick={() => change(() => setCategory(key))}>
                  <Icon size={14} aria-hidden="true" />
                  {key === 'all' ? 'All' : getCategoryLabel(key)}
                </Chip>
              )
            })}
          </ChipRow>
          {days && <Counts counts={totals(days)} />}
          {wide && calendar}
        </header>
        <div className="grid gap-x-12 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_17rem] @4xl:grid-rows-[auto_1fr]">
          {calendar && !wide && <div className="@4xl:col-start-2 @4xl:row-start-1">{calendar}</div>}
          <section className="min-w-0 space-y-3 @4xl:col-start-1 @4xl:row-span-2 @4xl:row-start-1">
            <div className="flex items-baseline gap-3">
              <h2 className="t-section">{day ? `Titles on ${dayDate(localDate(day).getTime())}` : 'Titles'}</h2>
              {day && (
                <button type="button" className="t-label hover:text-foreground" onClick={() => setDay(null)}>
                  Show all of {label}
                </button>
              )}
            </div>
            {!days ? (
              <RowsSkeleton rows={4} />
            ) : nothing ? (
              <p className="t-body text-muted-foreground">Nothing logged in {label}.</p>
            ) : day ? (
              <PeriodTitles key={`${day}:${category}`} span={daySpan(day)} category={category} empty="Nothing here." />
            ) : wide ? (
              <MonthGroups key={`${mode}:${dateKey}:${category}`} months={monthGroups(days)} category={category} />
            ) : (
              <PeriodTitles
                key={`${mode}:${dateKey}:${category}`}
                span={{ from: bounds.from!, to: bounds.to! }}
                category={category}
                empty={`Nothing logged in ${label}.`}
              />
            )}
          </section>
          <GenreSection genres={genres} label={label} />
        </div>
      </div>
    </div>
  )
}
