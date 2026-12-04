import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@convex/_generated/api'
import { CoverImage } from '@/components/saga/CoverImage'
import { PeriodPicker } from '@/features/activity/PeriodPicker'
import {
  localDate,
  localKey,
  periodBounds,
  periodLabel,
  periodStart,
  type PeriodMode,
} from '@/features/activity/period'
import '@/features/activity/activity.css'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import { describeEvent, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { HistoryRows, playtimeText } from './parts'

export type ActivityOptions = {
  /** The heatmaps on your scratch library, or on made-up years to see how a long history looks. */
  sample: 'mine' | 'demo'
}

type Overview = FunctionReturnType<typeof api.activity.overview>
type Genres = FunctionReturnType<typeof api.activity.genres>
type Title = Overview['journal'][number]
type Change = Title['records'][number]['change']
type Range = { from: number; to: number }

const MODES: [PeriodMode, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
  ['all', 'All time'],
]
const dayKey = (at: number) => new Date(at).toDateString()
const dayText = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** "S4 E1–8", "E3, E5–6": what was watched, merged across the period's events. */
function episodeRanges(numbers: number[]) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b)
  const out: Range[] = []
  for (const n of sorted) {
    const last = out.at(-1)
    if (last && n === last.to + 1) last.to = n
    else out.push({ from: n, to: n })
  }
  return out.map(({ from, to }) => (from === to ? `E${from}` : `E${from}–${to}`)).join(', ')
}

/** What one title saw in the period, as one phrase: "Watched S4 E1–8, finished, rated 8". */
function periodSummary(title: Title) {
  const changes = title.records.map((record) => record.change)
  const has = (test: (change: Change) => boolean) => changes.some(test)
  const latest = <T extends Change['type']>(type: T) =>
    changes.find((change) => change.type === type) as Extract<Change, { type: T }> | undefined
  const watched = new Map<number, number[]>()
  for (const change of changes)
    if (change.type === 'episodes')
      for (const range of change.added)
        for (let n = range.from; n <= range.to; n++)
          watched.set(change.season, [...(watched.get(change.season) ?? []), n])
  const finished = has(
    (change) => change.type === 'completed' || (change.type === 'status' && change.to === 'completed'),
  )
  const parts: string[] = []
  if (!finished && has((change) => change.type === 'status' && change.to === 'active')) parts.push('started')
  if (watched.size)
    parts.push(
      `watched ${[...watched]
        .sort((a, b) => a[0] - b[0])
        .map(([season, numbers]) => `${title.category === 'series' ? `S${season} ` : ''}${episodeRanges(numbers)}`)
        .join(', ')}`,
    )
  if (finished) parts.push('finished')
  const rating = latest('rating')
  if (rating?.to != null) parts.push(`rated ${rating.to}`)
  const progress = latest('progress')
  if (progress?.playtimeHours != null) parts.push(`${playtimeText(progress.playtimeHours)} played in all`)
  if (progress?.page != null) parts.push(`on p. ${progress.page}`)
  if (has((change) => change.type === 'note')) parts.push('wrote in the note')
  if (!parts.length && has((change) => change.type === 'added')) parts.push('added')
  const text = parts.join(', ') || describeEvent(changes[0]!, title.category)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** One title (decided): cover, title, what you did with it in the period, and the date range. A click opens it as a
 * card (row and events in one filled frame) with its events in the period, like the item page's History. */
function TitleRow({ title }: { title: Title }) {
  const [open, setOpen] = useState(false)
  const first = title.records.at(-1)!.at
  const last = title.latestAt
  const date =
    dayKey(first) === dayKey(last)
      ? dayText(last)
      : `${dayText(first)} – ${new Date(first).getMonth() === new Date(last).getMonth() ? new Date(last).getDate() : dayText(last)}`
  return (
    <li
      className={cn('rounded-md transition-colors duration-150 ease-out', open && 'my-2 bg-surface ring-1 ring-border')}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'grid w-full grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-150 ease-out @3xl:grid-cols-[3rem_minmax(0,1fr)_auto] @3xl:gap-4',
          open ? 'hover:bg-hover/60' : 'hover:bg-hover',
        )}
      >
        <span className="relative block aspect-[2/3] w-full overflow-hidden rounded-sm bg-surface">
          <CoverImage
            src={title.coverUrl}
            alt=""
            category={title.category}
            iconSize={16}
            className="absolute inset-0 size-full object-cover"
          />
        </span>
        <span className="min-w-0">
          <span className="t-caption block truncate">{title.title}</span>
          <span className="t-body line-clamp-2 text-muted-foreground">{periodSummary(title)}</span>
        </span>
        <span className="t-value text-right text-muted-foreground">{date}</span>
      </button>
      {open && (
        <div className="mx-2 space-y-2 border-t border-border py-3 pl-[3.5rem] @3xl:pl-[4rem]">
          <HistoryRows
            rows={title.records.map((record) => ({ _id: record.id, at: record.at, change: record.change }))}
            category={title.category}
          />
          <Link to={`/${title.category}/${title.itemId}`} className="t-label inline-block hover:text-foreground">
            Open {title.title} →
          </Link>
        </div>
      )}
    </li>
  )
}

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
  'rounded-[3px] transition-colors duration-150 ease-out enabled:hover:ring-1 enabled:hover:ring-foreground/40'

function Legend() {
  return (
    <div className="t-label flex items-center gap-1.5 font-normal">
      Fewer
      {SHADES.map((shade) => (
        <span key={shade} className={cn('size-3 rounded-[2px]', shade)} />
      ))}
      More
    </div>
  )
}

type Go = (mode: PeriodMode, date: Date) => void
const monthName = (date: Date, month: 'short' | 'long' | 'narrow' = 'short') =>
  date.toLocaleDateString(undefined, { month })

/** Week and month: weekday columns with day numbers; a click shows that day's titles. */
function MonthGrid({
  mode,
  start,
  perDay,
  day,
  onDay,
}: {
  mode: 'week' | 'month'
  start: Date
  perDay: Map<string, Set<string>>
  day: string | null
  onDay: (key: string | null) => void
}) {
  const first = periodStart('week', start)
  const length = mode === 'week' ? 7 : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  const lead = mode === 'week' ? 0 : Math.round((start.getTime() - first.getTime()) / 86_400_000)
  const days = Array.from({ length }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  const max = Math.max(1, ...days.map((date) => perDay.get(date.toDateString())?.size ?? 0))
  return (
    <section aria-label="Days" className="space-y-2">
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="t-label text-center font-normal">
            {new Date(first.getFullYear(), first.getMonth(), first.getDate() + i).toLocaleDateString(undefined, {
              weekday: 'narrow',
            })}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {days.map((date) => {
          const key = date.toDateString()
          const count = perDay.get(key)?.size ?? 0
          return (
            <button
              key={key}
              type="button"
              disabled={count === 0}
              aria-pressed={day === key}
              aria-label={`${dayText(date.getTime())}: ${plural(count, 'title')}`}
              onClick={() => onDay(day === key ? null : key)}
              className={cn(
                't-value grid h-8 place-items-center',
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
 * name opens that month. Wider than a phone, so it scrolls sideways there, starting at the latest weeks. */
function YearHeatmap({
  start,
  perDay,
  day,
  onDay,
  go,
  scale,
}: {
  start: Date
  perDay: Map<string, Set<string>>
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
  const max = scale ?? Math.max(1, ...dates.map((date) => perDay.get(date.toDateString())?.size ?? 0))
  const columns = { gridTemplateColumns: `1.25rem repeat(${weeks}, minmax(0, 1fr))` }
  const weekOf = (date: Date) => Math.floor((date.getTime() - first.getTime()) / (7 * 86_400_000))
  return (
    <section aria-label={`Days of ${year}`} className="space-y-2">
      <div
        className="overflow-x-auto pb-1"
        ref={(node) => {
          if (node) node.scrollLeft = node.scrollWidth
        }}
      >
        <div className="min-w-[44rem] space-y-1">
          <div className="grid gap-[3px]" style={columns}>
            {Array.from({ length: 12 }, (_, month) => {
              const date = new Date(year, month, 1)
              return (
                <button
                  key={month}
                  type="button"
                  onClick={() => go('month', date)}
                  className="t-label text-left font-normal whitespace-nowrap hover:text-foreground hover:underline"
                  style={{ gridColumn: `${weekOf(date) + 2} / span 4` }}
                >
                  {monthName(date)}
                </button>
              )
            })}
          </div>
          <div className="grid grid-flow-col grid-rows-7 gap-[3px]" style={columns}>
            {['M', '', 'W', '', 'F', '', ''].map((name, i) => (
              <span key={`label-${i}`} className="t-label text-[0.625rem] leading-none font-normal">
                {name}
              </span>
            ))}
            {dates.map((date) => {
              const key = date.toDateString()
              if (date.getFullYear() !== year) return <span key={key} />
              const count = perDay.get(key)?.size ?? 0
              return (
                <button
                  key={key}
                  type="button"
                  disabled={count === 0}
                  aria-pressed={day === key}
                  aria-label={`${dayText(date.getTime())}: ${plural(count, 'title')}`}
                  title={`${dayText(date.getTime())}: ${plural(count, 'title')}`}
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

/** All time (decided): the same year heatmap, one year at a time, picked in a segmented control like the period's;
 * beside it, how many titles that year touched, in words. Every year is shaded on one scale, so switching compares honestly. */
function AllTimeHeatmap(props: {
  perDay: Map<string, Set<string>>
  day: string | null
  onDay: (key: string | null) => void
  go: Go
}) {
  const perYear = new Map<number, Set<string>>()
  for (const [key, titles] of props.perDay) {
    const year = new Date(key).getFullYear()
    perYear.set(year, new Set([...(perYear.get(year) ?? []), ...titles]))
  }
  const years = [...perYear.keys()].sort((a, b) => a - b)
  const [picked, setPicked] = useState<number | null>(null)
  if (!years.length) return null
  const year = picked !== null && perYear.has(picked) ? picked : years.at(-1)!
  const scale = Math.max(1, ...[...props.perDay.values()].map((titles) => titles.size))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap rounded-md border border-border p-0.5" role="group" aria-label="Year">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              aria-pressed={y === year}
              onClick={() => setPicked(y)}
              className={segment(y === year)}
            >
              {y}
            </button>
          ))}
        </div>
        <p className="t-body text-muted-foreground">
          <span className="t-value text-foreground">{perYear.get(year)!.size}</span> titles in {year}
        </p>
      </div>
      <YearHeatmap key={year} start={new Date(year, 0, 1)} scale={scale} {...props} />
    </div>
  )
}

/** Made-up days for the "Sample years" toggle: three and a bit years with busy and quiet stretches, so the heatmaps
 * can be judged on a long history. Seeded, so it looks the same on every load. */
function sampleDays() {
  let seed = 7
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const days = new Map<string, Set<string>>()
  for (let date = new Date(2023, 2, 1); date < new Date(2026, 11, 4); date.setDate(date.getDate() + 1)) {
    const season = 0.25 + 0.2 * Math.sin((date.getMonth() + date.getFullYear() * 3) / 1.7)
    const weekend = date.getDay() === 0 || date.getDay() === 6 ? 0.2 : 0
    if (random() > season + weekend) continue
    const count = 1 + Math.floor(random() ** 2 * 6)
    days.set(
      date.toDateString(),
      new Set(Array.from({ length: count }, () => `sample-${date.getFullYear()}-${Math.floor(random() * 70)}`)),
    )
  }
  return days
}
const SAMPLE_DAYS = sampleDays()

const segment = (selected: boolean) =>
  cn(
    't-body h-7 rounded-md px-2.5 text-muted-foreground transition-colors duration-150 ease-out hover:bg-hover hover:text-foreground',
    selected && 'bg-selected text-foreground',
  )

const PAGE = 30

/** Titles, 30 at a time with "Show more", so a busy month or a whole year stays light. */
function TitleList({ titles }: { titles: Title[] }) {
  const [shown, setShown] = useState(PAGE)
  return (
    <>
      <ul className="-mx-2">
        {titles.slice(0, shown).map((title) => (
          <TitleRow key={title.itemId} title={title} />
        ))}
      </ul>
      {titles.length > shown && (
        <button type="button" className={quietButton} onClick={() => setShown((value) => value + PAGE)}>
          Show {Math.min(PAGE, titles.length - shown)} more of {titles.length}
        </button>
      )}
    </>
  )
}

const quietButton =
  't-body inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-muted-foreground transition-colors duration-150 ease-out hover:border-selected-border hover:bg-hover hover:text-foreground'

/** Year and all time: the titles folded by month (by their latest event in the period), the newest month open. */
function MonthGroups({ titles }: { titles: Title[] }) {
  const groups = new Map<string, Title[]>()
  for (const title of titles) {
    const date = new Date(title.latestAt)
    const key = `${monthName(date, 'long')} ${date.getFullYear()}`
    groups.set(key, [...(groups.get(key) ?? []), title])
  }
  const [open, setOpen] = useState<Set<string>>(() => new Set([...groups.keys()].slice(0, 1)))
  return (
    <div className="space-y-1">
      {[...groups].map(([key, group]) => (
        <section key={key} className="space-y-1">
          <button
            type="button"
            aria-expanded={open.has(key)}
            onClick={() =>
              setOpen((current) => {
                const next = new Set(current)
                if (next.has(key)) next.delete(key)
                else next.add(key)
                return next
              })
            }
            className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover"
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={cn('text-muted-foreground transition-transform', !open.has(key) && '-rotate-90')}
            />
            <span className="t-body font-medium">{key}</span>
            <span className="t-value text-muted-foreground">{group.length}</span>
          </button>
          {open.has(key) && <TitleList titles={group} />}
        </section>
      ))}
    </div>
  )
}

/** Genres (decided: bars), by how many of the period's titles carry them; a click names the titles. Under three titles with genres there's nothing to
 * compare, so it says so in one line instead of listing ties. */
function GenreSection({ genres, label }: { genres: Genres | undefined; label: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  if (!genres) return null
  const shown = all ? genres.genres : genres.genres.slice(0, 8)
  const withGenres = genres.eligibleTitleCount - genres.missingGenreTitleCount
  const max = Math.max(1, ...genres.genres.map((genre) => genre.titleCount))
  const rating = (mean: number | null) =>
    mean === null ? (
      <span className="text-muted-foreground">–</span>
    ) : (
      <span className="text-rating">★ {mean.toFixed(1)}</span>
    )
  return (
    <section aria-labelledby="sg-genres" className="space-y-3 self-start @4xl:col-start-2">
      <h2 id="sg-genres" className="t-section">
        Genres
      </h2>
      {withGenres < 3 ? (
        <p className="t-body text-muted-foreground">
          Too few titles with genres in {label} to compare ({withGenres} of {genres.eligibleTitleCount}).
        </p>
      ) : (
        <>
          <p className="t-body text-muted-foreground">
            What the {plural(withGenres, 'title')} you made progress in or finished were, and how you rated them.
            {genres.missingGenreTitleCount > 0 && ` ${genres.missingGenreTitleCount} more have no genres yet.`}
          </p>
          <ol className="space-y-2">
            {shown.map((genre) => (
              <li key={genre.genre}>
                <button
                  type="button"
                  aria-expanded={open === genre.genre}
                  onClick={() => setOpen(open === genre.genre ? null : genre.genre)}
                  className="-mx-1.5 block w-[calc(100%+0.75rem)] space-y-1 rounded-md px-1.5 py-1 text-left hover:bg-hover"
                >
                  <span className="flex items-baseline gap-2">
                    <span className="t-body min-w-0 flex-1 truncate">{genre.genre}</span>
                    <span className="t-value text-muted-foreground">{genre.titleCount}</span>
                    <span className="t-value w-12 text-right">{rating(genre.meanRating)}</span>
                  </span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-foreground/10">
                    <span
                      className="block h-full rounded-full bg-status-active/70"
                      style={{ width: `${(genre.titleCount / max) * 100}%` }}
                    />
                  </span>
                </button>
                {open === genre.genre && (
                  <p className="t-label pt-1 font-normal">{genre.titles.map((t) => t.title).join(', ')}</p>
                )}
              </li>
            ))}
          </ol>
          {genres.genres.length > 8 && (
            <button type="button" className="t-label hover:text-foreground" onClick={() => setAll((value) => !value)}>
              {all ? 'Fewer' : `All ${genres.genres.length} genres`}
            </button>
          )}
        </>
      )}
    </section>
  )
}

/** Activity, refined from today's page (owner likes it): same parts in the same places, in the type roles, one page
 * container like the item page, plain counts, all titles at once, and a genre list that says what it counts. */
export function ActivityVariant({ options }: { options: ActivityOptions }) {
  const [mode, setMode] = useState<PeriodMode>('month')
  const [dateKey, setDateKey] = useState('2026-11-01')
  const [category, setCategory] = useState<CategoryKey | 'all'>('all')
  const [day, setDay] = useState<string | null>(null)
  const [addedOpen, setAddedOpen] = useState(false)
  const period = { ...periodBounds(mode, dateKey), ...(category === 'all' ? {} : { category }) }
  const overview = useQuery(api.activity.overview, period)
  const genres = useQuery(api.activity.genres, period)
  const label = mode === 'all' ? 'all time' : periodLabel(mode, dateKey)
  const change = (next: () => void) => {
    setDay(null)
    next()
  }
  const go = (nextMode: PeriodMode, date: Date) =>
    change(() => {
      setMode(nextMode)
      setDateKey(localKey(date))
    })

  const controls = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Period">
        {MODES.map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => change(() => setMode(key))}
            className={segment(mode === key)}
          >
            {text}
          </button>
        ))}
      </div>
      <PeriodPicker mode={mode} dateKey={dateKey} onChange={(key) => change(() => setDateKey(key))} />
      <div className="flex flex-wrap gap-0.5" role="group" aria-label="Category">
        {[['all', 'All'] as const, ...CATEGORIES.map((c) => [c.key, c.label] as const)].map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={category === key}
            onClick={() => change(() => setCategory(key))}
            className={segment(category === key)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )

  if (!overview) return <div className="h-96" />
  // Titles touched per day. Prototype: from each title's latest 50 events; the build counts days on the server.
  const perDay = new Map<string, Set<string>>()
  for (const title of overview.journal)
    for (const record of title.records)
      perDay.set(dayKey(record.at), new Set([...(perDay.get(dayKey(record.at)) ?? []), title.itemId]))
  const days = options.sample === 'demo' ? SAMPLE_DAYS : perDay
  const titles = day
    ? overview.journal.filter((title) => title.records.some((record) => dayKey(record.at) === day))
    : overview.journal
  const { totals } = overview
  const counts = [
    [overview.journal.length, 'title', 'titles'],
    [totals.episodes, 'episode', 'episodes'],
    [totals.completions, 'finished', 'finished'],
    [totals.additions, 'added', 'added'],
  ].filter(([count]) => count) as [number, string, string][]

  const start = periodStart(mode === 'all' ? 'month' : mode, localDate(dateKey))
  const calendar =
    mode === 'year' ? (
      <YearHeatmap start={start} perDay={days} day={day} onDay={setDay} go={go} />
    ) : mode === 'all' ? (
      <AllTimeHeatmap perDay={days} day={day} onDay={setDay} go={go} />
    ) : (
      <MonthGrid mode={mode} start={start} perDay={days} day={day} onDay={setDay} />
    )
  const wide = mode === 'year' || mode === 'all'

  return (
    <div className="sg-grain relative isolate min-h-full px-4 py-6 @3xl:px-8 @3xl:py-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="space-y-4">
          <h1 className="t-display">Activity</h1>
          {controls}
          {counts.length > 0 && (
            <p className="t-body text-muted-foreground">
              {counts.map(([count, one, many], i) => (
                <span key={one}>
                  {i > 0 && ' · '}
                  <span className="t-value text-foreground">{count}</span> {count === 1 ? one : many}
                </span>
              ))}
            </p>
          )}
          {wide && calendar}
        </header>
        <div className="grid gap-x-12 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_17rem] @4xl:grid-rows-[auto_1fr]">
          {calendar && !wide && <div className="@4xl:col-start-2 @4xl:row-start-1">{calendar}</div>}
          <section className="min-w-0 space-y-3 @4xl:col-start-1 @4xl:row-span-2 @4xl:row-start-1">
            <div className="flex items-baseline gap-3">
              <h2 className="t-section">{day ? `Titles on ${dayText(new Date(day).getTime())}` : 'Titles'}</h2>
              {day && (
                <button type="button" className="t-label hover:text-foreground" onClick={() => setDay(null)}>
                  Show all of {label}
                </button>
              )}
            </div>
            {!titles.length ? (
              <p className="t-body text-muted-foreground">Nothing logged in {label}.</p>
            ) : (mode === 'year' || mode === 'all') && !day ? (
              <MonthGroups key={`${mode}:${dateKey}:${category}`} titles={titles} />
            ) : (
              <TitleList key={`${mode}:${dateKey}:${category}:${day}`} titles={titles} />
            )}
            {overview.additions.length > 0 && (
              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  aria-expanded={addedOpen}
                  onClick={() => setAddedOpen((value) => !value)}
                  className={quietButton}
                >
                  Added, not started yet · {overview.additions.length}
                  <ChevronDown
                    size={14}
                    aria-hidden="true"
                    className={cn('transition-transform', addedOpen && 'rotate-180')}
                  />
                </button>
                {addedOpen && <TitleList titles={overview.additions} />}
              </div>
            )}
          </section>
          <GenreSection genres={genres} label={label} />
        </div>
      </div>
    </div>
  )
}
