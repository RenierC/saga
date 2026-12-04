import { useState, type ReactNode } from 'react'
import { useMutation } from 'convex/react'
import { Check, ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import { itemFacts, type ItemDoc } from '@/features/item/facts'
import { categoryOf } from '@/lib/categories'
import { STATUS_UI, STATUSES } from '@/lib/status'
import { cn } from '@/lib/utils'
import { Cover, Facts, ItemMenu, Synopsis, type ItemOptions } from './ItemPage'
import {
  HistoryList,
  NoteEditor,
  PlatformValue,
  PlaytimeValue,
  revisitLabel,
  shortDate,
  useItemDates,
  usePersonal,
} from './parts'
import { BottomBar, Sheet, sheetRow, statusWord, useHideOnScroll, useSheet } from './phone'
import { TrackerVariant } from './Tracker'

export type ItemPhoneOptions = {
  order: 'yours' | 'facts'
  rating: 'sheet' | 'scale'
  episodes: 'bar' | 'inline'
}

const SAMPLE_PLATFORMS = 'PlayStation 4, PlayStation 5, Xbox One, Xbox Series X/S, Microsoft Windows'
const doneVerb = (category: ItemDoc['category']) =>
  category === 'games' ? 'played' : category === 'books' ? 'read' : 'watched'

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
    <button type="button" onClick={onClick} className={cn(row, 'transition-colors duration-150 hover:bg-hover')}>
      {body}
    </button>
  ) : (
    <div className={row}>{body}</div>
  )
}

/** Yes | Not sure | No at 44 px, full width; unset is "Not sure", Yes and No take their colors once chosen. */
function RevisitSegments({ item }: { item: ItemDoc }) {
  const personal = usePersonal(item._id)
  const options = [
    { value: true, text: 'Yes', tone: 'text-status-completed bg-current/12' },
    { value: null, text: 'Not sure', tone: 'bg-selected text-foreground' },
    { value: false, text: 'No', tone: 'text-status-dropped bg-current/12' },
  ] as const
  const chosen = options.find((option) => option.value === item.revisit) ?? options[1]
  return (
    <span
      className="grid h-11 grid-cols-3 overflow-hidden rounded-md border border-border"
      role="group"
      aria-label={revisitLabel(item.category)}
    >
      {options.map((option, i) => (
        <button
          key={option.text}
          type="button"
          aria-pressed={option === chosen}
          onClick={() => void personal({ field: 'revisit', value: option.value })}
          className={cn(
            't-body transition-colors duration-150',
            i > 0 && 'border-l border-border',
            option === chosen ? option.tone : 'text-muted-foreground hover:bg-hover hover:text-foreground',
          )}
        >
          {option.text}
        </button>
      ))}
    </span>
  )
}

/** Times finished: − n× + with 44 px buttons and room between them. */
function CountStepper({ item }: { item: ItemDoc }) {
  const logCompletion = useMutation(api.progress.logCompletion)
  const setCompletions = useMutation(api.progress.setCompletions)
  const step =
    'grid size-11 place-items-center rounded-md border border-foreground/25 bg-surface text-foreground transition-colors duration-150 hover:border-selected-border hover:bg-surface-raised disabled:opacity-35'
  return (
    <span className="flex items-center gap-3">
      <button
        type="button"
        className={step}
        aria-label="Take one back"
        disabled={item.completions === 0}
        onClick={() =>
          void setCompletions({ id: item._id, count: item.completions - 1 }).catch(() => toast.error('Could not save'))
        }
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <span className="t-value min-w-8 text-center">{item.completions}×</span>
      <button
        type="button"
        className={step}
        aria-label={categoryOf(item.category).completion.log}
        onClick={() => void logCompletion({ id: item._id }).catch(() => toast.error('Could not log that'))}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </span>
  )
}

/** The inline scale at touch size: ten 44 px tall steps across the row; tap the current one to clear. */
function RatingScale({ item }: { item: ItemDoc }) {
  const personal = usePersonal(item._id)
  return (
    <span className="grid h-11 grid-cols-10 gap-1" role="group" aria-label="Rating">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
        <button
          key={value}
          type="button"
          aria-label={`Rate ${value} of 10`}
          aria-pressed={value === item.rating}
          onClick={() => void personal({ field: 'rating', value: value === item.rating ? null : value })}
          className="grid place-items-center"
        >
          <span
            className={cn(
              'h-6 w-full rounded-[3px] transition-colors duration-150',
              value <= (item.rating ?? 0) ? 'bg-rating' : 'bg-foreground/15',
            )}
          />
        </button>
      ))}
    </span>
  )
}

/** Item page on phones: your layer as 48 px rows, then the note; status (and rating) pick from bottom sheets; for
 * series and anime +1 sits in a bar above the bottom navigation. Live on scratch. */
export function ItemPhone({
  item,
  options,
  itemOptions,
}: {
  item: ItemDoc
  options: ItemPhoneOptions
  itemOptions: ItemOptions
}) {
  const personal = usePersonal(item._id)
  const { started, finished, rows } = useItemDates(item._id)
  const sheet = useSheet<'status' | 'rating'>()
  const bar = useHideOnScroll()
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const copy = categoryOf(item.category).completion
  const episodic = item.category === 'series' || item.category === 'anime'
  const withBar = episodic && options.episodes === 'bar'
  const word = statusWord(item.status, item.category)
  const facts = itemFacts(item)

  const statusValue = (
    <span className={cn('t-body flex items-center gap-1.5', STATUS_UI[item.status].text)}>
      <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      {word}
    </span>
  )
  const yours = (
    <section aria-label="Your state" className="divide-y divide-border rounded-lg border border-border bg-surface">
      <Row label="Status" onClick={() => sheet.show('status')}>
        {statusValue}
      </Row>
      {options.rating === 'sheet' ? (
        <Row label="Rating" onClick={() => sheet.show('rating')}>
          <span className="t-value">
            {item.rating === null ? (
              <span className="text-muted-foreground">Rate</span>
            ) : (
              <>
                <span className="text-rating">{item.rating}</span>
                <span className="text-muted-foreground">/10</span>
              </>
            )}
          </span>
        </Row>
      ) : (
        <div className="flex flex-col gap-2 px-3 py-3">
          <span className="flex items-center justify-between">
            <span className="t-label">Rating</span>
            <span className="t-value text-rating">{item.rating ?? ''}</span>
          </span>
          <RatingScale item={item} />
        </div>
      )}
      <div className="flex flex-col gap-2 px-3 py-3">
        <span className="t-label">{revisitLabel(item.category)}</span>
        <RevisitSegments item={item} />
      </div>
      {item.category === 'games' && (
        <>
          <Row label="Platform">
            <PlatformValue
              item={item}
              gamePlatforms={
                itemOptions.gamePlatforms === 'sample'
                  ? SAMPLE_PLATFORMS
                  : (item.details as { platform?: string }).platform
              }
            />
          </Row>
          <Row label="Playtime">
            <PlaytimeValue item={item} />
          </Row>
        </>
      )}
      <Row label={copy.done}>
        <CountStepper item={item} />
      </Row>
      {(started || finished) && (
        <Row label="Dates">
          <span className="t-value text-muted-foreground">
            {[
              started && `started ${shortDate(started)}`,
              finished && `last ${doneVerb(item.category)} ${shortDate(finished)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </Row>
      )}
    </section>
  )
  const about = (facts.length > 0 || item.description) && (
    <section className="space-y-4">
      <Facts facts={facts} />
      {item.description && <Synopsis text={item.description} />}
    </section>
  )

  return (
    <div className="relative flex h-[52rem] flex-col">
      <div
        onScroll={bar.onScroll}
        className={cn('sg-grain min-h-0 flex-1 overflow-y-auto px-4 py-5', withBar ? 'pb-36' : 'pb-20')}
      >
        <div className="space-y-6">
          <header className="flex items-start gap-3">
            <Cover item={item} className="w-16 shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="t-display">{item.title}</h1>
              <p className="t-value mt-1 text-muted-foreground">
                {[item.year, categoryOf(item.category).label].filter(Boolean).join(' · ')}
              </p>
            </div>
            <ItemMenu />
          </header>
          {options.order === 'facts' && about}
          {yours}
          {episodic && (
            <TrackerVariant
              key={`tracker-${item._id}`}
              item={item}
              noData={itemOptions.trackerData === 'none'}
              canUndo={rows
                .slice(0, 10)
                .some((row) => ['episodes', 'viewing_started'].includes((row.change as { type: string }).type))}
              bar={
                withBar
                  ? {
                      slot,
                      status: (
                        <button
                          type="button"
                          onClick={() => sheet.show('status')}
                          className="flex h-11 w-full min-w-0 items-center gap-1.5 rounded-md border border-border bg-surface px-3 transition-colors duration-150 hover:bg-hover"
                        >
                          <span className="min-w-0 truncate">{statusValue}</span>
                          <ChevronDown
                            size={14}
                            aria-hidden="true"
                            className="ml-auto shrink-0 text-muted-foreground"
                          />
                        </button>
                      ),
                    }
                  : undefined
              }
            />
          )}
          <NoteEditor key={`note-${item._id}`} note={item.note} />
          {options.order === 'yours' && about}
          {rows.length > 0 && <HistoryList rows={rows} category={item.category} />}
        </div>
      </div>
      <div
        ref={setSlot}
        className={cn(
          'absolute inset-x-0 bottom-14 z-[5] transition-[translate] duration-150 ease-out motion-reduce:transition-none',
          bar.hidden && 'translate-y-14',
        )}
      />
      <BottomBar hidden={bar.hidden} current={null} />
      {sheet.kind && (
        <Sheet open={sheet.open} onClose={sheet.hide} label={sheet.kind === 'status' ? 'Status' : 'Rating'}>
          {sheet.kind === 'status' ? (
            <section className="flex flex-col gap-1">
              <h3 className="t-label px-3">Status</h3>
              {STATUSES.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    void personal({ field: 'status', value })
                    sheet.hide()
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
            </section>
          ) : (
            <section className="flex flex-col gap-3">
              <h3 className="t-label px-1">Rating</h3>
              <div className="grid grid-cols-5 gap-2">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={value === item.rating}
                    onClick={() => {
                      void personal({ field: 'rating', value })
                      sheet.hide()
                    }}
                    className={cn(
                      't-value h-14 rounded-md border text-base transition-colors duration-150',
                      value === item.rating
                        ? 'border-rating bg-rating/15 text-rating'
                        : 'border-border text-foreground hover:bg-hover',
                    )}
                  >
                    {value}
                  </button>
                ))}
              </div>
              {item.rating !== null && (
                <button
                  type="button"
                  onClick={() => {
                    void personal({ field: 'rating', value: null })
                    sheet.hide()
                  }}
                  className="t-body h-10 rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
                >
                  Clear rating
                </button>
              )}
            </section>
          )}
        </Sheet>
      )}
    </div>
  )
}
