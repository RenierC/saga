import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@convex/_generated/api'
import { categoryFacts } from '@convex/shared/categories'
import { milestoneOf } from '@convex/shared/finishes'
import { controlHover } from '@/components/saga/Chip'
import { CoverImage } from '@/components/saga/CoverImage'
import { HistoryRows } from '@/components/saga/HistoryRows'
import type { Category } from '@/lib/categories'
import { eventWording } from '@/lib/events'
import { dayDate, eventDate, playtimeText } from '@/lib/format'
import { statusWord } from '@/lib/status'
import { cn } from '@/lib/utils'

type Titles = FunctionReturnType<typeof api.activity.titles>
export type Title = Titles['journal'][number]
type Change = Title['records'][number]['change']

export const PAGE = 30

/** "E1–8", "E3, E5–6": the episodes watched, merged across the period's events. */
function episodeRanges(numbers: number[]) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b)
  const out: { from: number; to: number }[] = []
  for (const n of sorted) {
    const last = out.at(-1)
    if (last && n === last.to + 1) last.to = n
    else out.push({ from: n, to: n })
  }
  return out.map(({ from, to }) => (from === to ? `E${from}` : `E${from}–${to}`)).join(', ')
}

/** What one title saw in the period, as one phrase: "Watched S4 E1–8, finished, rated 8". `words` is the category
 * filter: status words are the category's own ("Watchlist") on one shelf and the plain ones ("Queued") in a mix. */
export function periodSummary(title: Title, words: Category | 'all') {
  const changes = title.records.map((record) => record.change)
  const has = (test: (change: Change) => boolean) => changes.some(test)
  const latest = <T extends Change['type']>(type: T) =>
    changes.find((change): change is Extract<Change, { type: T }> => change.type === type)
  const watched = new Map<number, number[]>()
  for (const change of changes)
    if (change.type === 'episodes')
      for (const range of change.added)
        for (let n = range.from; n <= range.to; n++)
          watched.set(change.season, [...(watched.get(change.season) ?? []), n])
  const finished = has((change) => milestoneOf(change) === 'finished')
  const moved = latest('status')
  const parts: string[] = []
  if (!finished && has((change) => milestoneOf(change) === 'started')) parts.push('started')
  if (watched.size)
    parts.push(
      `watched ${[...watched]
        .sort((a, b) => a[0] - b[0])
        .map(
          ([season, numbers]) =>
            `${categoryFacts(title.category).seasons ? `S${season} ` : ''}${episodeRanges(numbers)}`,
        )
        .join(', ')}`,
    )
  if (finished) parts.push('finished')
  else if (moved && moved.to !== 'active') parts.push(statusWord(moved.to, words).toLowerCase())
  const rating = latest('rating')
  if (rating?.to != null) parts.push(`rated ${rating.to}`)
  const progress = latest('progress')
  if (progress?.playtimeMinutes != null) parts.push(`${playtimeText(progress.playtimeMinutes)} played in all`)
  if (progress?.page != null) parts.push(`on p. ${progress.page}`)
  if (has((change) => change.type === 'note'))
    parts.push(
      has((change) => change.type === 'note' && change.action !== 'removed') ? 'wrote in the note' : 'removed the note',
    )
  if (!parts.length && has((change) => change.type === 'added')) parts.push('added')
  const text = parts.join(', ') || eventWording(changes[0]!, title.category).sentence
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

type Dated = Title['records'][number]

/** "14 – 26 Nov", "14 Nov – 3 Dec", or one day; "May 2019" or "2019" when that is all that's known. */
function dateRange({ at: first, precision: firstPrecision }: Dated, { at: last, precision }: Dated) {
  if (firstPrecision || precision) {
    const [from, to] = [eventDate(first, firstPrecision), eventDate(last, precision)]
    return from === to ? to : `${from} – ${to}`
  }
  if (sameDay(first, last)) return dayDate(last)
  const [from, to] = [new Date(first), new Date(last)]
  return `${dayDate(first)} – ${from.getMonth() === to.getMonth() ? to.getDate() : dayDate(last)}`
}

/** One title: cover, title, what you did with it in the period, and the date range (under the summary when narrow,
 * in its own column when there's room). A click opens it as a card
 * (row and events in one filled frame) with its events in the period, like the item page's History. */
function TitleRow({ title, words }: { title: Title; words: Category | 'all' }) {
  const [open, setOpen] = useState(false)
  return (
    <li
      className={cn(
        'rounded-md transition-colors duration-fast ease-out',
        open && 'my-2 bg-surface ring-1 ring-border',
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'grid w-full grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-3 rounded-md px-2 py-2 text-left transition-colors duration-fast ease-out @3xl:grid-cols-[3rem_minmax(0,1fr)_auto] @3xl:gap-x-4 max-md:min-h-touch',
          open ? 'hover:bg-hover/60' : 'hover:bg-hover',
        )}
      >
        <span className="relative row-span-2 block aspect-[2/3] w-full overflow-hidden rounded-cover bg-surface @3xl:row-span-1">
          <CoverImage
            src={title.coverUrl}
            alt=""
            category={title.category}
            title={title.title}
            compact
            className="absolute inset-0 size-full object-cover"
          />
        </span>
        <span className="min-w-0 self-end @3xl:self-center">
          <span className="t-caption line-clamp-2">{title.title}</span>
          <span className="t-body line-clamp-2 text-muted-foreground">{periodSummary(title, words)}</span>
        </span>
        <span className="t-value self-start text-muted-foreground @3xl:self-center @3xl:text-right">
          {dateRange(title.records.at(-1)!, title.records[0]!)}
        </span>
      </button>
      {open && (
        <div className="mx-2 space-y-2 border-t border-border py-3 pl-[3.5rem] @3xl:pl-[4rem]">
          <HistoryRows
            rows={title.records.map((record) => ({ ...record, _id: record.id }))}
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

export const quietButton = cn(
  't-body inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-muted-foreground transition-colors duration-fast ease-out hover:text-foreground max-md:h-touch',
  controlHover,
)

/** Titles, 30 at a time with "Show more", so a busy month stays light. */
export function TitleList({ titles, words }: { titles: Title[]; words: Category | 'all' }) {
  const [shown, setShown] = useState(PAGE)
  return (
    <>
      <ul className="-mx-2">
        {titles.slice(0, shown).map((title) => (
          <TitleRow key={title.itemId} title={title} words={words} />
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
