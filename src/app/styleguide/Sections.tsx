import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { usePaginatedQuery } from 'convex/react'
import { BarChart2, ChevronLeft, ChevronRight, LibraryBig, Plus, Search, Settings, Star } from 'lucide-react'
import { api } from '@convex/_generated/api'
import { CoverImage } from '@/components/saga/CoverImage'
import { StatusBadge } from '@/components/saga/StatusBadge'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import { STATUS_UI, statusLabel, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { useCategoryCount } from '../Shell'

/* ── Gallery card (D-1, focused pass) ────────────────────────────────── */

export type Card = {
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
  const page = usePaginatedQuery(api.items.gallery, { category, status }, { initialNumItems: 28 })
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

export type GalleryOptions = {
  frame: 'box' | 'bare'
  status: 'pill' | 'tag' | 'edge'
  hover: 'lift' | 'zoom' | 'both'
  title: 'sans' | 'serif'
}

/** The rating on the cover (kept from today): a solid chip with a star, legible on any art. */
function RatingChip({ rating }: { rating: number }) {
  return (
    <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5 shadow-sm">
      <Star size={11} aria-hidden="true" className="fill-rating text-rating" />
      <span className="t-value text-xs text-foreground">{rating}</span>
    </span>
  )
}

/** Status on the cover, hidden when the tab already filters by it:
 * pill: today's solid badge. tag: a quiet chip on the canvas color with a colored dot and the word.
 * edge: a colored strip along the bottom of the cover (the word is in the card's name for screen readers). */
function StatusMark({ status, style }: { status: Status; style: GalleryOptions['status'] }) {
  if (style === 'pill') return <StatusBadge status={status} className="absolute top-1.5 left-1.5 shadow-sm" />
  if (style === 'edge')
    return (
      <span aria-hidden="true" className={cn('absolute inset-x-0 bottom-0 h-1 bg-current', STATUS_UI[status].text)} />
    )
  return (
    <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1.5 rounded-md border border-border bg-background/90 px-1.5 py-0.5 text-[11px] font-medium text-foreground shadow-sm">
      <span aria-hidden="true" className={cn('size-2 rounded-full bg-current', STATUS_UI[status].text)} />
      {statusLabel(status)}
    </span>
  )
}

/** One card. Games use the same portrait card, their art shown whole (decided: providers give portrait box art;
 * wide art, such as the old RAWG imports, is letterboxed until it's replaced). The caption always reserves two title lines, so the year / episode row lines up across a row
 * whatever the title length. */
export function GalleryCardVariant({
  card,
  filtered,
  options,
  yearLine,
}: {
  card: Card
  filtered: boolean
  options: GalleryOptions
  yearLine?: ReactNode
}) {
  const box = options.frame === 'box'
  const lift = options.hover !== 'zoom'
  const zoom = options.hover !== 'lift'
  return (
    <a
      href={`/${card.category}/${card.id}`}
      aria-label={[card.title, statusLabel(card.status), card.year, card.position].filter(Boolean).join(', ')}
      className={cn(
        'sg-card group block min-w-0 text-inherit no-underline',
        box && 'overflow-hidden rounded-md border border-border bg-background',
        lift && 'sg-card-lift',
        lift && !box && 'sg-card-lift-cover',
      )}
    >
      <div className={cn('sg-card-cover relative overflow-hidden bg-surface', box ? '' : 'rounded-md', 'aspect-[2/3]')}>
        <CoverImage
          src={card.coverUrl}
          alt=""
          category={card.category}
          className={cn(
            'absolute inset-0 size-full transition-[transform,filter] duration-300 ease-out group-hover:brightness-110',
            zoom && 'sg-card-zoom',
          )}
        />
        {!filtered && <StatusMark status={card.status} style={options.status} />}
        {card.rating !== null && card.rating > 0 && <RatingChip rating={card.rating} />}
      </div>
      <div className={cn(box ? 'px-2.5 pt-2 pb-2.5' : 'pt-2')}>
        <p
          className={cn(
            'line-clamp-2 min-h-[2lh]',
            options.title === 'serif' ? 't-caption' : 'text-sm leading-snug font-medium',
          )}
        >
          {card.title}
        </p>
        <p className="t-value mt-1 flex justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">{yearLine ?? card.year ?? ''}</span>
          <span className="truncate">{card.position ?? ''}</span>
        </p>
      </div>
    </a>
  )
}

export function GallerySection({
  category,
  filter,
  options,
  frame,
}: {
  category: CategoryKey
  filter: Status | 'all'
  options: GalleryOptions
  frame: (node: ReactNode) => ReactNode
}) {
  const cards = useCards(category, filter === 'all' ? undefined : filter)
  return frame(
    <div
      className="grid gap-x-3.5 gap-y-5 p-3 @3xl:p-5"
      style={{
        gridTemplateColumns: 'repeat(auto-fill, minmax(8.75rem, 1fr))',
      }}
    >
      {cards.map((card) => (
        <GalleryCardVariant key={card.id} card={card} filtered={filter !== 'all'} options={options} />
      ))}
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

const outlined = 'border border-border bg-surface text-foreground hover:border-selected-border hover:bg-hover'
const filled = 'bg-primary text-primary-foreground hover:bg-primary/85'

/** The quiet sidebar (decided): quiet rows with one active signal (a bar); under the wordmark, Search shaped like a
 * field with its "/" key and Add filled in the accent beside it. A pull tab on the outside of the right edge (it
 * covers the border, so it reads as part of the sidebar), level with the top row, collapses it to the rail and back; the rail keeps Search and Add as icons and names rows on hover. */
export function QuietSidebar({ startRail }: { startRail: boolean }) {
  const [rail, setRail] = useState(startRail)
  const counts = Counts()
  const active: CategoryKey = 'games'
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
  const iconButton = 'grid size-8 shrink-0 place-items-center rounded-md transition-colors duration-150 ease-out'
  return (
    <div
      className={cn(
        'relative flex h-[34rem] flex-col gap-2 border-r border-border bg-sidebar p-3 transition-[width] duration-200 ease-out motion-reduce:transition-none',
        rail ? 'w-14 items-center' : 'w-56',
      )}
    >
      <button
        type="button"
        onClick={() => setRail((value) => !value)}
        aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
        title={rail ? 'Expand sidebar  [' : 'Collapse sidebar  ['}
        className="absolute top-4 -right-5 z-10 grid h-6 w-5 place-items-center rounded-r-md border border-l-0 border-border bg-sidebar text-muted-foreground transition-colors duration-150 ease-out hover:border-selected-border hover:text-foreground before:absolute before:-inset-y-1 before:right-[-4px] before:left-0 before:content-['']"
      >
        {rail ? <ChevronRight size={13} aria-hidden="true" /> : <ChevronLeft size={13} aria-hidden="true" />}
      </button>
      {rail ? (
        <div className="mb-3 flex flex-col items-center gap-1.5">
          <button type="button" title="Search  /" aria-label="Search" className={cn(iconButton, outlined)}>
            <Search size={16} />
          </button>
          <button type="button" title="Add  +" aria-label="Add" className={cn(iconButton, filled)}>
            <Plus size={16} />
          </button>
        </div>
      ) : (
        <div className="mb-3 space-y-3">
          <span className="t-title block pl-1 text-foreground">saga</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Search  /"
              className={cn(
                't-body flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 text-muted-foreground transition-colors duration-150 ease-out',
                outlined,
              )}
            >
              <Search size={15} aria-hidden="true" />
              <span className="mr-auto">Search</span>
              <kbd className="t-value rounded-[3px] border border-border px-1 text-[0.6875rem] leading-4">/</kbd>
            </button>
            <button type="button" title="Add  +" aria-label="Add" className={cn(iconButton, filled)}>
              <Plus size={16} />
            </button>
          </div>
        </div>
      )}
      <nav className="flex flex-col gap-1">
        {row('all', 'All', LibraryBig, false, undefined)}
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
