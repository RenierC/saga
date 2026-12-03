import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { usePaginatedQuery, useQuery } from 'convex/react'
import { BarChart2, Plus, Search, Settings } from 'lucide-react'
import { api } from '@convex/_generated/api'
import { CoverImage } from '@/components/saga/CoverImage'
import { CATEGORIES, categoryOf, type CategoryKey } from '@/lib/categories'
import { describeEvent, plural } from '@/lib/format'
import { STATUS_UI, statusLabel, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { useCategoryCount } from '../Shell'

/* ── Gallery (D-1) ───────────────────────────────────────────────────── */

type Card = {
  id: string
  category: CategoryKey
  title: string
  year: number | null
  status: Status
  rating: number | null
  coverUrl: string | null
  position: string | null
}

function useCards(category: CategoryKey, status?: Status) {
  const page = usePaginatedQuery(api.items.gallery, { category, status }, { initialNumItems: 24 })
  return page.results.map((row): Card => ({
    id: row._id,
    category: row.category,
    title: row.title,
    year: row.year,
    status: row.status,
    rating: row.rating,
    coverUrl: row.coverUrl,
    position: row.position,
  }))
}

/** Quiet card: the cover on the canvas, no box or fade; status as a dot in the caption, hidden when the tab already says it. */
function QuietCard({ card, filtered, landscape }: { card: Card; filtered: boolean; landscape: boolean }) {
  return (
    <a href={`/${card.category}/${card.id}`} className="group block min-w-0 text-inherit no-underline">
      <div
        className={cn(
          'sg-cover-hover relative overflow-hidden rounded-sm bg-surface',
          landscape ? 'aspect-[460/215]' : 'aspect-[2/3]',
        )}
      >
        <CoverImage
          src={card.coverUrl}
          alt={card.title}
          category={card.category}
          className="absolute inset-0 size-full object-cover"
        />
        {card.rating !== null && card.rating > 0 && (
          <span className="t-value absolute right-1.5 bottom-1.5 rounded-sm bg-background/85 px-1.5 py-0.5 text-rating">
            {card.rating}
          </span>
        )}
      </div>
      <p className="t-caption mt-2 line-clamp-2">{card.title}</p>
      <p className="t-value mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        {!filtered && (
          <>
            <span aria-hidden="true" className={cn('size-1.5 rounded-full bg-current', STATUS_UI[card.status].text)} />
            <span>{statusLabel(card.status)}</span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span>{card.year ?? ''}</span>
        {card.position && <span className="ml-auto">{card.position}</span>}
      </p>
    </a>
  )
}

export function GallerySection({
  category,
  filter,
  frame,
}: {
  category: CategoryKey
  filter: Status | 'all'
  frame: (node: ReactNode) => ReactNode
}) {
  const cards = useCards(category, filter === 'all' ? undefined : filter)
  const landscape = category === 'games'
  return frame(
    <div
      className={cn(
        'grid gap-x-4 gap-y-6 p-4 @3xl:p-6',
        landscape
          ? 'grid-cols-1 @lg:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4'
          : 'grid-cols-3 @3xl:grid-cols-5 @5xl:grid-cols-7',
      )}
    >
      {cards.map((card) => (
        <QuietCard key={card.id} card={card} filtered={filter !== 'all'} landscape={landscape} />
      ))}
    </div>,
  )
}

/* ── Activity look-back (D-2) ────────────────────────────────────────── */

type Overview = NonNullable<ReturnType<typeof useOverview>>
function useOverview(from: number, to: number) {
  return useQuery(api.activity.overview, { from, to })
}

type EventChange = Parameters<typeof describeEvent>[0]

/** What one title saw in the period, as one phrase: "watched S1 E1–5, rated 8, finished". */
function periodSummary(records: { change: unknown }[], category: CategoryKey) {
  const parts: string[] = []
  let episodes = 0
  for (const { change: raw } of records) {
    const change = raw as EventChange & { added?: { from: number; to: number }[] }
    if (change.type === 'episodes') episodes += (change.added ?? []).reduce((sum, r) => sum + r.to - r.from + 1, 0)
  }
  if (episodes) parts.push(plural(episodes, 'episode'))
  const latest = (type: string) =>
    records.find((r) => (r.change as EventChange).type === type)?.change as EventChange | undefined
  const rating = latest('rating')
  if (rating && typeof rating.to === 'number') parts.push(`rated ${rating.to}`)
  if (
    records.some(
      (r) =>
        (r.change as EventChange).type === 'completed' ||
        ((r.change as EventChange).type === 'status' && (r.change as EventChange).to === 'completed'),
    )
  )
    parts.push(categoryOf(category).completion.done.toLowerCase())
  const progress = latest('progress')
  if (progress?.playtimeHours !== undefined) parts.push(`${progress.playtimeHours} h played`)
  if (progress?.page !== undefined) parts.push(`to p. ${progress.page}`)
  if (records.some((r) => (r.change as EventChange).type === 'note')) parts.push('wrote in the note')
  if (records.some((r) => (r.change as EventChange).type === 'added')) parts.push('added')
  return parts.join(', ')
}

function summarySentence(label: string, overview: Overview) {
  const { totals, journal } = overview
  const counts = new Map<CategoryKey, number>()
  for (const title of journal) counts.set(title.category, (counts.get(title.category) ?? 0) + 1)
  const top = [...counts].sort((a, b) => b[1] - a[1])[0]
  const bits = [
    totals.episodes ? plural(totals.episodes, 'episode') : null,
    totals.completions ? `${totals.completions} finished` : null,
    totals.additions ? `${totals.additions} added` : null,
  ].filter(Boolean)
  return `${label}: ${bits.join(', ') || 'a quiet month'}.${top ? ` Mostly ${categoryOf(top[0]).label.toLowerCase()}.` : ''}`
}

export function ActivitySection({ monthKey, frame }: { monthKey: string; frame: (node: ReactNode) => ReactNode }) {
  const [year, month] = monthKey.split('-').map(Number)
  const from = new Date(year, month - 1, 1).getTime()
  const to = new Date(year, month, 1).getTime()
  const overview = useOverview(from, to)
  const genres = useQuery(api.activity.genres, { from, to })
  const label = new Date(from).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  if (!overview) return frame(<p className="t-body p-6 text-muted-foreground">Loading…</p>)
  const days = new Map<string, { at: number; title: string; category: CategoryKey; text: string }[]>()
  for (const title of overview.journal)
    for (const record of title.records) {
      const key = new Date(record.at).toDateString()
      days.set(key, [
        ...(days.get(key) ?? []),
        {
          at: record.at,
          title: title.title,
          category: title.category,
          text: describeEvent(record.change as EventChange, title.category),
        },
      ])
    }
  const dayList = [...days].sort((a, b) => b[1][0]!.at - a[1][0]!.at)
  const activeDays = new Set(dayList.map(([key]) => new Date(key).getDate()))
  const daysInMonth = new Date(year, month, 0).getDate()
  return frame(
    <div className="sg-grain mx-auto max-w-5xl space-y-10 px-4 py-8 @3xl:px-8">
      <header className="space-y-4">
        <p className="t-label">Activity</p>
        <h1 className="t-display">{summarySentence(label, overview)}</h1>
        <div className="flex gap-0.5" aria-label="Days with activity">
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => (
            <span
              key={day}
              title={`${day}`}
              className={cn('h-6 flex-1 rounded-[2px]', activeDays.has(day) ? 'bg-status-active/70' : 'bg-surface')}
            />
          ))}
        </div>
      </header>
      <div className="grid gap-10 @4xl:grid-cols-[minmax(0,1fr)_16rem]">
        <section className="space-y-8">
          <div className="space-y-3">
            <h2 className="t-title">Titles</h2>
            <ul className="space-y-2">
              {overview.journal.map((title) => (
                <li key={title.itemId} className="grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-3">
                  <span className="relative top-1 block aspect-[2/3] w-8 overflow-hidden rounded-[2px] bg-surface">
                    <CoverImage
                      src={title.coverUrl}
                      alt=""
                      category={title.category}
                      iconSize={12}
                      className="absolute inset-0 size-full object-cover"
                    />
                  </span>
                  <span>
                    <span className="t-caption">{title.title}</span>
                    <span className="t-body text-muted-foreground">
                      {' '}
                      — {periodSummary(title.records, title.category)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-4">
            <h2 className="t-title">Day by day</h2>
            {dayList.map(([key, events]) => (
              <div key={key} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
                <time className="t-value text-muted-foreground">
                  {new Date(key).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                </time>
                <ul className="t-body space-y-1">
                  {events.map((event, i) => (
                    <li key={i}>
                      <span className="t-caption">{event.title}</span>{' '}
                      <span className="text-muted-foreground">
                        — {event.text.charAt(0).toLowerCase() + event.text.slice(1)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
        <aside className="space-y-3">
          <h2 className="t-title">Genres</h2>
          <ol className="space-y-1">
            {genres?.genres.slice(0, 12).map((genre) => (
              <li key={genre.genre} className="t-body flex items-baseline gap-2">
                <span>{genre.genre}</span>
                <span className="t-value ml-auto text-muted-foreground">{genre.titleCount}</span>
                <span className="t-value w-10 text-right text-rating">{genre.meanRating?.toFixed(1) ?? '—'}</span>
              </li>
            ))}
          </ol>
          {overview.additions.length > 0 && <p className="t-label pt-4">Also added: {overview.additions.length}</p>}
        </aside>
      </div>
    </div>,
  )
}

/* ── Shell (O1–O3) ───────────────────────────────────────────────────── */

function Counts() {
  // A fixed list, so the hook order never changes.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return Object.fromEntries(CATEGORIES.map(({ key }) => [key, useCategoryCount(key)])) as Record<
    CategoryKey,
    number | undefined
  >
}

/** Quiet rows, one active signal (a bar), Search and Add as icon buttons beside the wordmark. */
export function QuietSidebar({ rail, active }: { rail: boolean; active: CategoryKey }) {
  const counts = Counts()
  const row = (key: string, label: string, Icon: typeof Search, isActive: boolean, count?: number) => (
    <a
      key={key}
      href="#"
      title={rail ? label : undefined}
      onClick={(event) => event.preventDefault()}
      className={cn(
        't-body relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-muted-foreground transition-colors hover:bg-hover hover:text-foreground',
        isActive &&
          'bg-hover text-foreground before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-foreground',
        rail && 'w-8 justify-center px-0',
      )}
    >
      <Icon size={16} aria-hidden="true" />
      {!rail && <span>{label}</span>}
      {!rail && count !== undefined && <span className="t-value ml-auto text-xs">{count}</span>}
    </a>
  )
  return (
    <div
      className={cn(
        'flex h-[34rem] flex-col gap-2 border-r border-border bg-sidebar p-3',
        rail ? 'w-14 items-center' : 'w-56',
      )}
    >
      <div className={cn('mb-3 flex items-center gap-1', rail && 'flex-col')}>
        {!rail && <span className="t-title mr-auto pl-1 text-foreground">saga</span>}
        <button
          type="button"
          title="Search  /"
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          <Search size={16} />
        </button>
        <button
          type="button"
          title="Add  +"
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          <Plus size={16} />
        </button>
      </div>
      <nav className="flex flex-col gap-1">
        {row('all', 'All', CATEGORIES[0]!.icon, false, undefined)}
        {CATEGORIES.map((cat) => row(cat.key, cat.label, cat.icon, cat.key === active, counts[cat.key]))}
      </nav>
      <nav className="mt-auto flex flex-col gap-1">
        {row('activity', 'Activity', BarChart2, false)}
        {row('settings', 'Settings', Settings, false)}
      </nav>
    </div>
  )
}

/* ── Cover-to-detail motion ──────────────────────────────────────────── */

export type Motion = 'snap' | 'fade' | 'morph'

export function MotionSection({ motion, category }: { motion: Motion; category: CategoryKey }) {
  const cards = useCards(category).slice(0, 8)
  const [open, setOpen] = useState<Card | null>(null)
  const swap = (next: Card | null) => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (motion === 'snap' || reduced || !document.startViewTransition) return setOpen(next)
    document.startViewTransition(() => {
      flushSync(() => setOpen(next))
    })
  }
  const name = (card: Card) => (motion === 'morph' ? { viewTransitionName: `sg-cover-${card.id}` } : undefined)
  return (
    <div className="min-h-[34rem] rounded-md border border-border p-6">
      {open ? (
        <div className="grid grid-cols-[minmax(0,1fr)_14rem] gap-10">
          <div className="space-y-3">
            <button type="button" className="t-label hover:text-foreground" onClick={() => swap(null)}>
              ← Back
            </button>
            <h1 className="t-display">{open.title}</h1>
            <p className="t-value text-muted-foreground">{open.year}</p>
            <p className="t-note text-muted-foreground">Your note would start here…</p>
          </div>
          <div style={name(open)} className="relative aspect-[2/3] overflow-hidden rounded-sm bg-surface">
            <CoverImage
              src={open.coverUrl}
              alt=""
              category={open.category}
              className="absolute inset-0 size-full object-cover"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-4 @3xl:grid-cols-8">
          {cards.map((card) => (
            <button key={card.id} type="button" onClick={() => swap(card)} className="text-left">
              <div
                style={name(card)}
                className="sg-cover-hover relative aspect-[2/3] overflow-hidden rounded-sm bg-surface"
              >
                <CoverImage
                  src={card.coverUrl}
                  alt=""
                  category={card.category}
                  className="absolute inset-0 size-full object-cover"
                />
              </div>
              <p className="t-caption mt-1.5 line-clamp-1">{card.title}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ── Foundations specimen ────────────────────────────────────────────── */

const SAMPLE_NOTE =
  'The campaign is short but the pacing is relentless. **Playtime: 8h 26m.** The Amsterdam level is the best thing in it; the stealth mission on the oil rig drags.'

export function Foundations() {
  const roles: [string, string, string][] = [
    ['t-display', 'Display · serif 32/37, 500', 'Call of Duty: Modern Warfare II'],
    ['t-title', 'Title · serif 22/27, 500', 'November look-back'],
    ['t-note', 'Note · serif 17/28, 66ch', SAMPLE_NOTE.replace(/\*\*/g, '')],
    ['t-caption', 'Caption · serif 14/18', 'Death Stranding Director’s Cut'],
    ['t-body', 'Body · sans 14/20', 'Change status, edit details, add manually'],
    ['t-label', 'Label · sans 12/16, 500', 'Rating · Again · Played'],
    ['t-value', 'Value · mono 13/18', '8/10 · S4 E8/8 · 32 h · 24 Nov 2026'],
  ]
  return (
    <div className="space-y-12">
      <section className="space-y-5">
        <h2 className="t-title">Type roles</h2>
        {roles.map(([cls, spec, text]) => (
          <div key={cls} className="grid gap-2 @3xl:grid-cols-[14rem_minmax(0,1fr)]">
            <span className="t-value text-xs text-muted-foreground">{spec}</span>
            <span className={cls}>{text}</span>
          </div>
        ))}
      </section>
      <section className="space-y-4">
        <h2 className="t-title">Spacing (4 px base)</h2>
        <div className="flex items-end gap-4">
          {[4, 8, 12, 16, 24, 32, 48, 64].map((px) => (
            <div key={px} className="space-y-1 text-center">
              <div className="bg-status-active/60" style={{ width: px, height: px }} />
              <span className="t-value text-xs text-muted-foreground">{px}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="space-y-4">
        <h2 className="t-title">Radius</h2>
        <div className="flex gap-6">
          {[
            ['2', 'covers'],
            ['6', 'controls, chips'],
            ['8', 'popovers, drawers'],
          ].map(([px, use]) => (
            <div key={px} className="space-y-1">
              <div className="size-16 border border-border bg-surface" style={{ borderRadius: `${px}px` }} />
              <span className="t-value text-xs text-muted-foreground">
                {px} px · {use}
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="space-y-4">
        <h2 className="t-title">Motion (hover each)</h2>
        <div className="flex gap-4">
          {[
            ['150', 'hover, press'],
            ['200', 'tabs, popovers'],
            ['250', 'drawers, palette, page'],
          ].map(([ms, use]) => (
            <div key={ms} className="group space-y-1">
              <div
                className="h-12 w-32 rounded-md border border-border bg-surface transition-[background-color,transform] ease-out group-hover:translate-x-2 group-hover:bg-surface-raised"
                style={{ transitionDuration: `${ms}ms` }}
              />
              <span className="t-value text-xs text-muted-foreground">
                {ms} ms · {use}
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="space-y-4">
        <h2 className="t-title">Grain</h2>
        <div className="grid grid-cols-2 gap-4 @3xl:grid-cols-4">
          {[0, 0.03, 0.05, 0.08].map((level) => (
            <div
              key={level}
              className="sg-grain grid h-32 place-items-center rounded-md border border-border"
              style={{ ['--grain' as string]: level }}
            >
              <span className="t-value text-xs">{level ? `${level * 100}%` : 'off'}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
