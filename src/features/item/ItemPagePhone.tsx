import { useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { Drawer, sheetRow } from '@/components/saga/Drawer'
import { categoryOf } from '@/lib/categories'
import { DATES_UNKNOWN, shortDate } from '@/lib/format'
import { STATUS_UI, STATUSES, statusWord } from '@/lib/status'
import { cn } from '@/lib/utils'
import { itemFacts, type ItemDoc } from './facts'
import { History, useItemHistory } from './History'
import { Cover, Facts, ItemMenu, MetaLine, Synopsis, type ItemActions } from './ItemParts'
import { Notes } from './Notes'
import { PlatformValue, PlaytimeValue } from './play'
import { EpisodeTracker } from './progress/EpisodeTracker'
import { CountValue, PageValue, RatingScale, RevisitValue, revisitLabel, showsPage, usePersonal } from './values'

const doneVerb = (category: ItemDoc['category']) =>
  category === 'games' ? 'played' : category === 'books' ? 'read' : 'watched'

/** A fact in the folded About line: numbers keep their unit ("5 seasons"), text stands alone ("Denis Villeneuve"). */
const factPreview = (fact: { label: string; value: unknown }) =>
  typeof fact.value === 'number' || /^\d+$/.test(String(fact.value))
    ? `${String(fact.value)} ${fact.label.replace(/^Total /, '').toLowerCase()}`
    : String(fact.value)

/** One row of your layer: at least 48 px tall, the label on the left. With `onClick` the whole row is the button. */
function Row({ label, children, onClick }: { label: string; children: ReactNode; onClick?: () => void }) {
  const body = (
    <>
      <span className="t-label shrink-0">{label}</span>
      <span className="flex min-w-0 items-center justify-end gap-1.5">
        {children}
        {onClick && <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />}
      </span>
    </>
  )
  const row = 'flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left'
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(row, 'transition-colors duration-fast hover:bg-hover')}>
      {body}
    </button>
  ) : (
    <div className={row}>{body}</div>
  )
}

/** The item page on phones: facts first but folded behind About, then your layer as 48 px rows (status from a bottom
 * sheet, the rating scale, rewatch, times finished), the episode tracker with +1, the note and History. */
export function ItemPagePhone({
  item,
  actions,
  saveNote,
}: {
  item: ItemDoc
  actions: ItemActions
  saveNote: (text: string) => Promise<void>
}) {
  const personal = usePersonal(item._id)
  const { started, finished, settled, rows } = useItemHistory(item._id)
  const [statusOpen, setStatusOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const copy = categoryOf(item.category).completion
  const episodic = item.category === 'series' || item.category === 'anime'
  const facts = itemFacts(item)
  const hasAbout = facts.length > 0 || Boolean(item.description)

  return (
    <div className="space-y-6 px-4 py-5">
      <header className="flex items-start gap-3">
        <Cover item={item} className="w-20 shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="t-display">{item.title}</h1>
          <MetaLine item={item} label={categoryOf(item.category).label} />
        </div>
        <ItemMenu actions={actions} />
      </header>
      {hasAbout && (
        <section className="rounded-lg border border-border bg-surface">
          <button
            type="button"
            aria-expanded={aboutOpen}
            onClick={() => setAboutOpen((open) => !open)}
            className="flex min-h-12 w-full items-center gap-3 px-3 text-left transition-colors duration-fast hover:bg-hover"
          >
            <span className="t-label shrink-0">About</span>
            <span className="t-body min-w-0 flex-1 truncate text-foreground/80">
              {aboutOpen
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
              className={cn(
                'shrink-0 text-muted-foreground transition-transform duration-fast',
                aboutOpen && 'rotate-180',
              )}
            />
          </button>
          {aboutOpen && (
            <div className="space-y-4 border-t border-border px-3 py-3">
              <Facts facts={facts} />
              {item.description && <Synopsis text={item.description} />}
            </div>
          )}
        </section>
      )}
      <section aria-label="Your state" className="divide-y divide-border rounded-lg border border-border bg-surface">
        <Row label="Status" onClick={() => setStatusOpen(true)}>
          <span className={cn('t-body flex items-center gap-1.5', STATUS_UI[item.status].text)}>
            <span aria-hidden="true" className="size-2 rounded-full bg-current" />
            {statusWord(item.status, item.category)}
          </span>
        </Row>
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
        <Row label={copy.done}>
          <CountValue item={item} size="lg" />
        </Row>
        {(started || finished || (settled && item.completions > 0)) && (
          <Row label="Dates">
            <span className="t-value text-muted-foreground">
              {[
                started && `started ${shortDate(started)}`,
                finished
                  ? `last ${doneVerb(item.category)} ${shortDate(finished)}`
                  : settled && item.completions > 0 && DATES_UNKNOWN,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </Row>
        )}
      </section>
      {episodic && <EpisodeTracker key={`tracker-${item._id}`} item={item} />}
      <Notes key={`note-${item._id}`} value={item.note} save={saveNote} />
      {rows.length > 0 && <History rows={rows} category={item.category} />}
      <Drawer open={statusOpen} title="Status" onClose={() => setStatusOpen(false)}>
        <div className="flex flex-col gap-1">
          {STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === item.status}
              onClick={() => {
                void personal({ field: 'status', value })
                setStatusOpen(false)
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
    </div>
  )
}
