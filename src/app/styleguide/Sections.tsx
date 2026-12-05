import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { usePaginatedQuery } from 'convex/react'
import { BarChart2, ChevronLeft, ChevronRight, LibraryBig, Plus, Search, Settings, Star } from 'lucide-react'
import { api } from '@convex/_generated/api'
import { CoverImage } from '@/components/saga/CoverImage'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import { STATUS_UI, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { useCategoryCount } from '../Shell'
import { Notes } from '@/features/item/Notes'
import { useSampleItem } from './parts'
import { noSave } from './ItemPage'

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

/** The rating on the cover (kept from today): a solid chip with a star, legible on any art. */
function RatingChip({ rating }: { rating: number }) {
  return (
    <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5 shadow-sm">
      <Star size={11} aria-hidden="true" className="fill-rating text-rating" />
      <span className="t-value text-xs text-foreground">{rating}</span>
    </span>
  )
}

/** Status on the cover (decided: quiet tag): a chip on the canvas color with a colored dot and the word, hidden when
 * the tab already filters by it. */
function StatusTag({ status, category }: { status: Status; category: CategoryKey }) {
  return (
    <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1.5 rounded-md border border-border bg-background/90 px-1.5 py-0.5 t-micro text-foreground shadow-sm">
      <span aria-hidden="true" className={cn('size-2 rounded-full bg-current', STATUS_UI[status].text)} />
      {statusWord(status, category)}
    </span>
  )
}

/** The gallery card (decided): cover and caption in one bordered box; lift and zoom on hover; sans title with two
 * lines always reserved, so the year / episode row lines up across a row whatever the title length. Games use the
 * same portrait card, their art shown whole (wide art, such as the old RAWG imports, is letterboxed until replaced). */
export function GalleryCard({ card, filtered, yearLine }: { card: Card; filtered: boolean; yearLine?: ReactNode }) {
  return (
    <a
      href={`/${card.category}/${card.id}`}
      aria-label={[card.title, statusWord(card.status, card.category), card.year, card.position]
        .filter(Boolean)
        .join(', ')}
      className="sg-card group block min-w-0 overflow-hidden rounded-md border border-border bg-background text-inherit no-underline"
    >
      <div className="sg-card-cover relative aspect-[2/3] overflow-hidden bg-surface">
        <CoverImage
          src={card.coverUrl}
          alt=""
          category={card.category}
          className="sg-card-zoom absolute inset-0 size-full transition-[transform,filter] duration-slow ease-out group-hover:brightness-110"
        />
        {!filtered && <StatusTag status={card.status} category={card.category} />}
        {card.rating !== null && card.rating > 0 && <RatingChip rating={card.rating} />}
      </div>
      <div className="px-2.5 pt-2 pb-2.5">
        <p className="line-clamp-2 min-h-[2lh] text-sm leading-snug font-medium">{card.title}</p>
        <p className="t-value mt-1 flex justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">{yearLine ?? card.year ?? ''}</span>
          <span className="truncate">{card.position ?? ''}</span>
        </p>
      </div>
    </a>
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
  const iconButton = 'grid size-8 shrink-0 place-items-center rounded-md transition-colors duration-fast ease-out'
  return (
    <div
      className={cn(
        'relative flex h-[34rem] flex-col gap-2 border-r border-border bg-sidebar p-3 transition-[width] duration-base ease-out motion-reduce:transition-none',
        rail ? 'w-14 items-center' : 'w-56',
      )}
    >
      <button
        type="button"
        onClick={() => setRail((value) => !value)}
        aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
        title={rail ? 'Expand sidebar  [' : 'Collapse sidebar  ['}
        className="absolute top-4 -right-5 z-10 grid h-6 w-5 place-items-center rounded-r-md border border-l-0 border-border bg-sidebar text-muted-foreground transition-colors duration-fast ease-out hover:border-selected-border hover:text-foreground before:absolute before:-inset-y-1 before:right-[-4px] before:left-0 before:content-['']"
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
                't-body flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 text-muted-foreground transition-colors duration-fast ease-out',
                outlined,
              )}
            >
              <Search size={15} aria-hidden="true" />
              <span className="mr-auto">Search</span>
              <kbd className="t-micro rounded-sm border border-border px-1">/</kbd>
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

export function MotionSection({ category }: { category: CategoryKey }) {
  const cards = useCards(category).slice(0, 8)
  const [open, setOpen] = useState<Card | null>(null)
  const swap = (next: Card | null) => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || !document.startViewTransition) return setOpen(next)
    document.startViewTransition(() => {
      flushSync(() => setOpen(next))
    })
  }
  const name = (card: Card) => ({ viewTransitionName: `sg-cover-${card.id}` })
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
          <div style={name(open)} className="relative aspect-[2/3] overflow-hidden rounded-cover bg-surface">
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
                className="cover-hover relative aspect-[2/3] overflow-hidden rounded-cover bg-surface"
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

/* ── Foundations: the live tokens from styles/index.css, set on real notes ── */

const ROLES = [
  ['t-display', 'serif 500 · 32/37, 26 on phones', 'Item title'],
  ['t-title', 'serif 500 · 22/27', 'Page and shelf titles'],
  ['t-section', 'serif 500 · 18/23', 'Section headings'],
  ['t-caption', 'serif 400 · 14/18', 'Titles in lists and Activity rows'],
  ['t-body', 'sans 400 · 14/20', 'Controls, sentences, menus'],
  ['t-label', 'sans 500 · 12/16, muted', 'Labels, eyebrows'],
  ['t-micro', 'sans 500 · 11/14', 'Tags, key hints, bottom bar, chart axes'],
  ['t-value', 'mono 400 · 13/18, tabular', 'Dates, counts, ratings, progress'],
] as const

function Specimen({ role, spec, use, children }: { role: string; spec: string; use: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 border-t border-border pt-3 @3xl:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="space-y-0.5">
        <p className="t-value">.{role}</p>
        <p className="t-label">{spec}</p>
        <p className="t-label">{use}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function Foundations() {
  const long = useSampleItem('cod')
  const short = useSampleItem('arrival')
  const sample: Record<(typeof ROLES)[number][0], ReactNode> = {
    't-display': long?.title ?? 'Call of Duty: Modern Warfare II',
    't-title': 'Games',
    't-section': 'History',
    't-caption': short?.title ?? 'Arrival',
    't-body': 'Change status, edit details, add manually',
    't-label': 'Rating · Again · Played on',
    't-micro': (
      <span className="flex items-center gap-3">
        <span className="t-micro text-status-queued">Watchlist</span>
        <kbd className="t-micro rounded-sm border border-border px-1">/</kbd>
        <span className="t-micro text-muted-foreground">Mon Wed Fri</span>
      </span>
    ),
    't-value': [long?.rating != null && `${long.rating}/10`, long?.year, 'S4 E8/8', '32 h'].filter(Boolean).join(' · '),
  }
  return (
    <div className="space-y-12">
      <section className="space-y-3">
        <h2 className="t-title">IBM Plex</h2>
        <p className="t-body max-w-prose text-muted-foreground">
          Serif for titles and your words, mono for every value, sans for controls and labels. Text of one kind never
          switches face.
        </p>
        <div className="grid gap-4 @3xl:grid-cols-3">
          {(
            [
              ['font-serif', 'Plex Serif · 400, 400 italic, 500, 600'],
              ['font-sans', 'Plex Sans · 400, 500, 600'],
              ['font-mono', 'Plex Mono · 400, 500'],
            ] as const
          ).map(([face, label]) => (
            <div key={face} className="space-y-1 rounded-lg border border-border bg-surface p-4">
              <p className={cn(face, 'text-2xl')}>Aa Gg 0123</p>
              <p className="t-label">{label}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="t-title">Type roles</h2>
        {ROLES.map(([role, spec, use]) => (
          <Specimen key={role} role={role} spec={spec} use={use}>
            <div className={role}>{sample[role]}</div>
          </Specimen>
        ))}
        <Specimen role="t-note" spec="serif 400 · 15/25, 66ch" use="Your note, from the library (long, then short)">
          <div className="space-y-4">
            {long === undefined || short === undefined ? (
              <p className="t-label">Loading notes…</p>
            ) : (
              [long, short].map((item) => (item ? <Notes key={item._id} value={item.note} save={noSave} /> : null))
            )}
          </div>
        </Specimen>
      </section>

      <section className="space-y-4">
        <h2 className="t-title">Spacing</h2>
        <p className="t-label">
          Tailwind's 4 px steps. Inside a control 1–2, between controls 2–3, between sections 6–8.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          {(
            [
              ['1', 'size-1'],
              ['2', 'size-2'],
              ['3', 'size-3'],
              ['4', 'size-4'],
              ['6', 'size-6'],
              ['8', 'size-8'],
              ['12', 'size-12'],
              ['16', 'size-16'],
            ] as const
          ).map(([step, size]) => (
            <div key={step} className="space-y-1 text-center">
              <div className={cn(size, 'bg-status-active/60')} />
              <span className="t-value text-muted-foreground">{step}</span>
            </div>
          ))}
          <div className="space-y-1 text-center">
            <div className="size-touch rounded-md border border-dashed border-selected-border" />
            <span className="t-value text-muted-foreground">touch · 44 px</span>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="t-title">Radius</h2>
        <p className="t-label">From --radius. Nested shapes are concentric: outer radius = inner radius + inset.</p>
        <div className="flex flex-wrap gap-6">
          {(
            [
              ['rounded-cover', 'covers'],
              ['rounded-sm', 'selections in a well'],
              ['rounded-md', 'controls, chips'],
              ['rounded-lg', 'cards'],
              ['rounded-xl', 'popovers, palette, sheets'],
            ] as const
          ).map(([radius, use]) => (
            <div key={radius} className="space-y-1">
              <div className={cn(radius, 'size-16 border border-border bg-surface')} />
              <p className="t-value">{radius}</p>
              <p className="t-label">{use}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="t-title">Motion (hover each)</h2>
        <div className="flex flex-wrap gap-4">
          {(
            [
              ['duration-exit', '100 ms · closing'],
              ['duration-fast', '150 ms · hover, press, opening'],
              ['duration-base', '200 ms · slides inside controls'],
              ['duration-slow', '250 ms · morph, page'],
            ] as const
          ).map(([duration, use]) => (
            <div key={duration} className="group space-y-1">
              <div
                className={cn(
                  duration,
                  'h-12 w-36 rounded-md border border-border bg-surface transition-[background-color,translate] ease-out group-hover:translate-x-2 group-hover:bg-surface-raised motion-reduce:group-hover:translate-x-0',
                )}
              />
              <p className="t-value">{duration}</p>
              <p className="t-label">{use}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="t-title">Grain</h2>
        <p className="t-label">On the canvas only. 5% in dark themes, 7% in light; a theme sets --grain to tune it.</p>
        <div className="grid grid-cols-2 gap-4 @3xl:grid-cols-4">
          {(
            [
              [null, 'this theme'],
              [0, 'off'],
              [0.05, '5%'],
              [0.07, '7%'],
            ] as const
          ).map(([level, label]) => (
            <div
              key={label}
              className="grain grid h-32 place-items-center rounded-lg border border-border"
              style={level === null ? undefined : { ['--grain' as string]: level }}
            >
              <span className="t-value">{label}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
