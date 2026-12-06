import { useId, type ReactNode } from 'react'
import { StatusPicker } from '@/components/saga/StatusPicker'
import { categoryOf } from '@/lib/categories'
import { DATES_UNKNOWN, shortDate } from '@/lib/format'
import { itemFacts, type ItemDoc } from './facts'
import { History, useItemHistory } from './History'
import { Cover, Facts, ItemMenu, MetaLine, Synopsis, type ItemActions } from './ItemParts'
import { Notes } from './Notes'
import { PlatformValue, PlaytimeValue } from './play'
import { EpisodeTracker } from './progress/EpisodeTracker'
import { CountValue, PageValue, RatingValue, RevisitValue, revisitLabel, showsPage, usePersonal } from './values'

const labels = 'grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3'

/** One labelled value in the state list. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="t-label self-center">{label}</dt>
      <dd className="min-w-0 self-center">{children}</dd>
    </div>
  )
}

/** Your state as one family of controls, every value in the same field well; then the derived dates as plain text
 * under a hairline (they aren't controls). */
function StateList({
  item,
  started,
  finished,
  settled,
}: {
  item: ItemDoc
  started: number | null
  finished: number | null
  settled: boolean
}) {
  const personal = usePersonal(item._id)
  const copy = categoryOf(item.category).completion
  const date = (value: number) => <span className="t-value text-muted-foreground">{shortDate(value)}</span>
  return (
    <div className="space-y-4">
      <dl className={`${labels} gap-y-2`}>
        <Row label="Status">
          <StatusPicker
            value={item.status}
            category={item.category}
            onSelect={(value) => void personal({ field: 'status', value })}
          />
        </Row>
        <Row label="Rating">
          <RatingValue item={item} />
        </Row>
        <Row label={revisitLabel(item.category)}>
          <RevisitValue item={item} />
        </Row>
        {showsPage(item) && (
          <Row label="Page">
            <PageValue item={item} />
          </Row>
        )}
        {item.category === 'games' && (
          <>
            <Row label="Platform">
              <PlatformValue item={item} />
            </Row>
            <Row label="Playtime">
              <PlaytimeValue item={item} />
            </Row>
          </>
        )}
        <Row label={copy.done}>
          <CountValue item={item} />
        </Row>
      </dl>
      {(started || finished || (settled && item.completions > 0)) && (
        <dl className={`${labels} gap-y-1.5 border-t border-border pt-4`}>
          {started && <Row label="Started">{date(started)}</Row>}
          {(finished || (settled && item.completions > 0)) && (
            <Row label={`Last ${copy.done.toLowerCase()}`}>
              {finished ? date(finished) : <span className="t-value text-muted-foreground">{DATES_UNKNOWN}</span>}
            </Row>
          )}
        </dl>
      )}
    </div>
  )
}

/** The item page on desktop (decided 2026-12-05): a media header (cover, title, year line, facts, synopsis), then
 * yours below a hairline: tracker, notes and History in a column, your state beside them, pinned while long notes
 * scroll. When the container is narrow your state moves above the column. */
export function ItemPageDesktop({
  item,
  actions,
  saveNote,
}: {
  item: ItemDoc
  actions: ItemActions
  saveNote: (text: string) => Promise<void>
}) {
  const { started, finished, settled, rows } = useItemHistory(item._id)
  const episodic = item.category === 'series' || item.category === 'anime'
  const notesId = useId()
  return (
    <div className="@container px-4 py-6 @3xl:px-8 @3xl:py-8">
      <div className="mx-auto max-w-[60rem] space-y-8">
        <header className="flex items-start gap-4 border-b border-border pb-8 @4xl:gap-8">
          <Cover item={item} className="w-20 shrink-0 @4xl:w-40" />
          <div className="min-w-0 flex-1 space-y-5">
            <div className="flex items-start gap-4">
              <div className="min-w-0 flex-1">
                <h1 className="t-display">{item.title}</h1>
                <MetaLine item={item} label={categoryOf(item.category).label} />
              </div>
              <ItemMenu actions={actions} />
            </div>
            <Facts facts={itemFacts(item)} />
            {item.description && <Synopsis text={item.description} />}
          </div>
        </header>
        <div className="grid gap-x-12 gap-y-8 @4xl:grid-cols-[minmax(0,40rem)_18rem] @4xl:justify-between">
          <aside
            className="min-w-0 @4xl:sticky @4xl:top-6 @4xl:col-start-2 @4xl:row-start-1 @4xl:max-h-[calc(100dvh-3rem)] @4xl:self-start @4xl:overflow-y-auto"
            aria-label="Your state"
          >
            <StateList item={item} started={started} finished={finished} settled={settled} />
          </aside>
          <main className="min-w-0 space-y-8 @4xl:col-start-1 @4xl:row-start-1">
            {episodic && <EpisodeTracker key={`tracker-${item._id}`} item={item} />}
            <section aria-labelledby={notesId} className="space-y-3">
              <h2 id={notesId} className="t-section">
                Notes
              </h2>
              <Notes key={`note-${item._id}`} value={item.note} save={saveNote} />
            </section>
            {rows.length > 0 && <History rows={rows} category={item.category} />}
          </main>
        </div>
      </div>
    </div>
  )
}
