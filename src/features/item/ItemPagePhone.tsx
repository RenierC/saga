import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, ChevronLeft } from 'lucide-react'
import { Drawer, sheetRow } from '@/components/saga/Drawer'
import { categoryOf } from '@/lib/categories'
import { DATES_UNKNOWN, eventDate } from '@/lib/format'
import { STATUS_UI, STATUSES, statusWord } from '@/lib/status'
import { cn } from '@/lib/utils'
import { itemFacts, type ItemDoc } from './facts'
import { History, useItemHistory } from './History'
import { Cover, Facts, ItemMenu, MetaLine, Synopsis, type BackLink, type ItemActions } from './ItemParts'
import { Notes } from './Notes'
import { PlatformValue, PlaytimeValue } from './play'
import { isEpisodic, useEpisodes } from './progress/episodes'
import { EpisodeTracker, NextEpisodeButton } from './progress/EpisodeTracker'
import { CountValue, PageValue, RatingScale, RevisitValue, revisitLabel, showsPage, usePersonal } from './values'

const doneVerb = (category: ItemDoc['category']) =>
  category === 'games' ? 'played' : category === 'books' ? 'read' : 'watched'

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

/** The status as an outlined control: a tap opens the sheet. */
function StatusButton({ item }: { item: ItemDoc }) {
  const personal = usePersonal(item._id)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label={`Status: ${statusWord(item.status, item.category)}. Change`}
        onClick={() => setOpen(true)}
        className="t-body flex h-touch min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 text-foreground transition-colors duration-fast hover:border-selected-border hover:bg-hover"
      >
        <span className={cn('flex min-w-0 items-center gap-1.5', STATUS_UI[item.status].text)}>
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-current" />
          <span className="truncate">{statusWord(item.status, item.category)}</span>
        </span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
      </button>
      <Drawer open={open} title="Status" onClose={() => setOpen(false)}>
        <div className="flex flex-col gap-1">
          {STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === item.status}
              onClick={() => {
                if (value !== item.status) void personal({ field: 'status', value })
                setOpen(false)
              }}
              className={sheetRow(value === item.status)}
            >
              <span className="flex items-center gap-2.5">
                <span aria-hidden="true" className={cn('size-2 rounded-full bg-current', STATUS_UI[value].text)} />
                {statusWord(value, item.category)}
              </span>
              {value === item.status && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </Drawer>
    </>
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
 * side by side, the note, then rating, rewatch and the rest of your state, the tracker (without its own +1), About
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
  const { started, finished, settled, rows } = useItemHistory(item._id)
  const episodes = useEpisodes(item)
  const copy = categoryOf(item.category).completion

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
          <StatusButton item={item} />
          {episodes && <NextEpisodeButton episodes={episodes} />}
        </div>
        <Notes key={`note-${item._id}`} value={item.note} save={saveNote} />
        <section aria-label="Your state" className="divide-y divide-border rounded-lg border border-border bg-surface">
          <div className="px-3 py-3">
            <RatingScale item={item} />
          </div>
          <div className="flex flex-col gap-2 px-3 py-3">
            <span className="t-label">{revisitLabel(item.category)}</span>
            <RevisitValue item={item} size="lg" />
          </div>
          {showsPage(item) && (
            <Row label="Page">
              <PageValue item={item} size="lg" />
            </Row>
          )}
          {item.category === 'games' && (
            <>
              <Row label="Platform">
                <PlatformValue item={item} size="lg" />
              </Row>
              <Row label="Playtime">
                <PlaytimeValue item={item} size="lg" />
              </Row>
            </>
          )}
          {/* Times finished only once it means something: "Watched 0×" mid-show reads as a bug. */}
          {(item.status === 'completed' || item.completions > 0) && (
            <Row label={copy.done}>
              <CountValue item={item} size="lg" />
            </Row>
          )}
          {(started || finished || (settled && item.completions > 0)) && (
            <Row label="Dates">
              <span className="t-value text-muted-foreground">
                {[
                  started && `started ${eventDate(started.at, started.precision)}`,
                  finished
                    ? `last ${doneVerb(item.category)} ${eventDate(finished.at, finished.precision)}`
                    : settled && item.completions > 0 && DATES_UNKNOWN,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </Row>
          )}
        </section>
        {isEpisodic(item) &&
          (episodes ? (
            <EpisodeTracker key={`tracker-${item._id}`} episodes={episodes} phone />
          ) : (
            <div className="h-24 rounded-md bg-surface" />
          ))}
        <About item={item} />
        {rows.length > 0 && (
          <History itemId={item._id} rows={rows} category={item.category} onLogDate={actions.logDate} />
        )}
      </div>
    </>
  )
}
