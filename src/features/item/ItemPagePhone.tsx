import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronLeft } from 'lucide-react'
import { isEpisodic } from '@convex/shared/categories'
import { categoryOf } from '@/lib/categories'
import { DATES_UNKNOWN } from '@/lib/format'
import { cn } from '@/lib/utils'
import { itemFacts, type ItemDoc } from './facts'
import { History, useItemHistory } from './History'
import { Cover, Facts, ItemMenu, MetaLine, Synopsis, type BackLink, type ItemActions } from './ItemParts'
import { Notes } from './Notes'
import { PlatformValue, PlaytimeValue } from './play'
import { useEpisodes } from './progress/episodes'
import { EpisodeTracker, NextEpisodeButton } from './progress/EpisodeTracker'
import { personalRows } from './personalRows'
import { StatusValue } from './StatusValue'
import { CountValue, PageValue, RatingScale, RevisitValue } from './values'

/** A fact in the folded About line: numbers keep their unit ("5 seasons", "1 episode"), text stands alone
 * ("Denis Villeneuve"). */
const factPreview = (fact: { label: string; value: unknown }) => {
  if (!/^\d+$/.test(String(fact.value))) return String(fact.value)
  const unit = fact.label.replace(/^Total /, '').toLowerCase()
  return `${String(fact.value)} ${fact.value === '1' || fact.value === 1 ? unit.replace(/s$/, '') : unit}`
}

/** Past this many characters the title steps down a size, so it doesn't run six lines beside the cover. */
const LONG_TITLE = 40

/** One row of your layer: at least 48 px tall, the label on the left. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 w-full items-center justify-between gap-3 px-3">
      <span className="t-label shrink-0">{label}</span>
      <span className="flex min-w-0 items-center justify-end gap-1.5">{children}</span>
    </div>
  )
}

/** About, folded to one line of facts: the rest and the synopsis are a tap away, below your own layer. */
function About({ item }: { item: ItemDoc }) {
  const [open, setOpen] = useState(false)
  const facts = itemFacts(item)
  if (facts.length === 0 && !item.description) return null
  return (
    <section className="rounded-lg border border-border bg-surface">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-12 w-full items-center gap-3 px-3 text-left transition-colors duration-fast hover:bg-hover"
      >
        <span className="t-label shrink-0">About</span>
        <span className="t-body min-w-0 flex-1 truncate text-foreground/80">
          {open
            ? ''
            : facts
                .filter((fact) => typeof fact.value === 'string')
                .slice(0, 3)
                .map(factPreview)
                .join(' · ')}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={cn('shrink-0 text-muted-foreground transition-transform duration-fast', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div className="space-y-4 border-t border-border px-3 py-3">
          <Facts facts={facts} />
          {item.description && <Synopsis text={item.description} />}
        </div>
      )}
    </section>
  )
}

/** The item page on phones (decided 2026-12-10, order A): a slim top row (icon back, ⋯), the header, Status and +1
 * side by side, the note, then rating, revisit and the rest of your state, the tracker (without its own +1), About
 * folded and History. Status, +1 and the note sit above the fold. */
export function ItemPagePhone({
  item,
  back,
  actions,
  saveNote,
}: {
  item: ItemDoc
  back: BackLink
  actions: ItemActions
  saveNote: (text: string) => Promise<void>
}) {
  const history = useItemHistory(item._id)
  const episodes = useEpisodes(item)
  const { rows, dates } = personalRows(item, history)
  const control = {
    page: <PageValue item={item} size="lg" />,
    platform: <PlatformValue item={item} size="lg" />,
    playtime: <PlaytimeValue item={item} size="lg" />,
    count: <CountValue item={item} size="lg" />,
  }

  return (
    <>
      <div className="flex h-12 items-center justify-between px-1">
        <Link
          to={back.to}
          aria-label={`Back to ${back.label}`}
          className="grid size-touch place-items-center rounded-md text-foreground transition-colors duration-fast hover:bg-hover"
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
        <div className="pr-3">
          <ItemMenu actions={actions} />
        </div>
      </div>
      <div className="space-y-5 px-4 pb-5">
        <header className="flex items-start gap-3">
          <Cover item={item} className="w-20 shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className={item.title.length > LONG_TITLE ? 't-title' : 't-display'}>{item.title}</h1>
            <MetaLine item={item} label={categoryOf(item.category).label} />
          </div>
        </header>
        <div className="flex gap-2">
          <StatusValue item={item} size="lg" />
          {episodes && <NextEpisodeButton episodes={episodes} />}
        </div>
        <Notes key={`note-${item._id}`} value={item.note} save={saveNote} />
        <section aria-label="Your state" className="divide-y divide-border rounded-lg border border-border bg-surface">
          {rows.map((row) =>
            row.kind === 'rating' ? (
              <div key={row.kind} className="px-3 py-3">
                <RatingScale item={item} />
              </div>
            ) : row.kind === 'revisit' ? (
              <div key={row.kind} className="flex flex-col gap-2 px-3 py-3">
                <span className="t-label">{row.label}</span>
                <RevisitValue item={item} size="lg" />
              </div>
            ) : (
              <Row key={row.kind} label={row.label}>
                {control[row.kind]}
              </Row>
            ),
          )}
          {dates.length > 0 && (
            <Row label="Dates">
              <span className="t-value text-muted-foreground">
                {dates.map(({ label, date }) => (date ? `${label.toLowerCase()} ${date}` : DATES_UNKNOWN)).join(' · ')}
              </span>
            </Row>
          )}
        </section>
        {isEpisodic(item.category) &&
          (episodes ? (
            <EpisodeTracker key={`tracker-${item._id}`} episodes={episodes} phone />
          ) : (
            <div className="h-24 rounded-md bg-surface" />
          ))}
        <About item={item} />
        {history.rows.length > 0 && (
          <History itemId={item._id} rows={history.rows} category={item.category} onLogDate={actions.logDate} />
        )}
      </div>
    </>
  )
}
