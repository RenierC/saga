import { useId, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { StatusPicker } from '@/components/saga/StatusPicker'
import { isEpisodic } from '@convex/shared/categories'
import { categoryOf } from '@/lib/categories'
import { DATES_UNKNOWN, eventDate } from '@/lib/format'
import type { HistoryRow } from '@/components/saga/HistoryRows'
import { itemFacts, type ItemDoc } from './facts'
import { History, useItemHistory } from './History'
import { Cover, Facts, ItemMenu, MetaLine, Synopsis, type BackLink, type ItemActions } from './ItemParts'
import { Notes } from './Notes'
import { PlatformValue, PlaytimeValue } from './play'
import { useEpisodes } from './progress/episodes'
import { EpisodeTracker } from './progress/EpisodeTracker'
import { CountValue, PageValue, RatingValue, RevisitValue, showsPage, usePersonal } from './values'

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
  started: HistoryRow | null
  finished: HistoryRow | null
  settled: boolean
}) {
  const personal = usePersonal(item._id)
  const copy = categoryOf(item.category).words
  const date = (row: HistoryRow) => (
    <span className="t-value text-muted-foreground">{eventDate(row.at, row.precision)}</span>
  )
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
        <Row label={copy.revisit}>
          <RevisitValue item={item} />
        </Row>
        {showsPage(item) && (
          <Row label="Page">
            <PageValue item={item} />
          </Row>
        )}
        {item.progress.kind === 'play' && (
          <>
            <Row label="Platform">
              <PlatformValue item={item} />
            </Row>
            <Row label="Playtime">
              <PlaytimeValue item={item} />
            </Row>
          </>
        )}
        <Row label={copy.count}>
          <CountValue item={item} />
        </Row>
      </dl>
      {(started || finished || (settled && item.completions > 0)) && (
        <dl className={`${labels} gap-y-1.5 border-t border-border pt-4`}>
          {started && <Row label="Started">{date(started)}</Row>}
          {(finished || (settled && item.completions > 0)) && (
            <Row label={`Last ${copy.count.toLowerCase()}`}>
              {finished ? date(finished) : <span className="t-value text-muted-foreground">{DATES_UNKNOWN}</span>}
            </Row>
          )}
        </dl>
      )}
    </div>
  )
}

/** The item page on desktop (decided 2026-12-05): a quiet "‹ Series" back link, a media header (cover, title, year line, facts, synopsis), then
 * yours below a hairline: tracker, notes and History in a column, your state beside them, pinned while long notes
 * scroll. When the container is narrow your state moves above the column. */
export function ItemPageDesktop({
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
  const notesId = useId()
  return (
    <div className="@container px-4 py-4 @3xl:px-8 @3xl:py-6">
      <div className="mx-auto max-w-[60rem] space-y-8">
        <Link
          to={back.to}
          className="t-body -mb-4 inline-flex items-center gap-0.5 rounded-sm text-muted-foreground transition-colors duration-fast hover:text-foreground"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          {back.label}
        </Link>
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
            {isEpisodic(item.category) &&
              (episodes ? (
                <EpisodeTracker key={`tracker-${item._id}`} episodes={episodes} />
              ) : (
                <div className="h-24 rounded-md bg-surface" />
              ))}
            <section aria-labelledby={notesId} className="space-y-3">
              <h2 id={notesId} className="t-section">
                Notes
              </h2>
              <Notes key={`note-${item._id}`} value={item.note} save={saveNote} />
            </section>
            {rows.length > 0 && (
              <History itemId={item._id} rows={rows} category={item.category} onLogDate={actions.logDate} />
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
