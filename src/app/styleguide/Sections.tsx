import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { usePaginatedQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import { CoverImage } from '@/components/saga/CoverImage'
import { GalleryCard } from '@/features/library/GalleryCard'
import type { CategoryKey } from '@/lib/categories'
import type { Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { Notes } from '@/features/item/Notes'
import { useSampleItem } from './parts'
import { noSave } from './ItemPage'

/* ── Gallery card ────────────────────────────────────────────────────── */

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
  const page = usePaginatedQuery(api.items.browse, { category, status }, { initialNumItems: 28 })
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

/** The real gallery card on a few of the category's items, in the states a shelf shows. */
export function CardSpecimen({ category }: { category: CategoryKey }) {
  const cards = useCards(category).slice(0, 12)
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))] gap-x-3.5 gap-y-5">
      {cards.map((card, i) => (
        <GalleryCard key={card.id} item={card} filtered={i % 4 === 3} showCategory={i % 6 === 5} to="#" />
      ))}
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
        <Specimen
          role="t-note"
          spec="serif 400 · 15/25 (the column sets the measure)"
          use="Your note, from the library (long, then short)"
        >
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
