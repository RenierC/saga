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
  order: 'folded' | 'yours' | 'facts'
  rating: 'sheet' | 'scale'
  episodes: 'bar' | 'inline'
}

const SAMPLE_PLATFORMS = 'PlayStation 4, PlayStation 5, Xbox One, Xbox Series X/S, Microsoft Windows'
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
    <button type="button" onClick={onClick} className={cn(row, 'transition-colors duration-150 hover:bg-hover')}>
      {body}
    </button>
  ) : (
    <div className={row}>{body}</div>
  )
}

/** Yes | Not sure | No in a well, 44 px tall, full width. The chosen one is filled and outlined in its color (Yes the
 * completed color, No the dropped color, Not sure neutral); the others stay readable, not faint. Unset is Not sure. */
function RevisitSegments({ item }: { item: ItemDoc }) {
  const personal = usePersonal(item._id)
  const options = [
    { value: true, text: 'Yes', tone: 'bg-status-completed/20 text-status-completed ring-status-completed/60' },
    { value: null, text: 'Not sure', tone: 'bg-selected text-foreground ring-selected-border' },
    { value: false, text: 'No', tone: 'bg-status-dropped/20 text-status-dropped ring-status-dropped/60' },
  ] as const
  const chosen = options.find((option) => option.value === item.revisit) ?? options[1]
  return (
    <span
      className="grid h-11 grid-cols-3 gap-1 rounded-[calc(var(--radius-sm)+4px)] border border-input bg-background p-1"
      role="group"
      aria-label={revisitLabel(item.category)}
    >
      {options.map((option) => (
        <button
          key={option.text}
          type="button"
          aria-pressed={option === chosen}
          onClick={() => void personal({ field: 'revisit', value: option.value })}
          className={cn(
            't-body rounded-sm transition-colors duration-150',
            option === chosen
              ? cn('font-medium ring-1 ring-inset', option.tone)
              : 'text-foreground/70 hover:bg-hover hover:text-foreground',
          )}
        >
          {option.text}
        </button>
      ))}
    </span>
  )
}

/** Times finished: − n× + with room between the buttons. */
function CountStepper({ item }: { item: ItemDoc }) {
  const logCompletion = useMutation(api.progress.logCompletion)
  const setCompletions = useMutation(api.progress.setCompletions)
  // 36 px to look at, 44 px to hit (the ::after reaches 4 px further), so it clears the row's separators.
  const step =
    "relative grid size-9 place-items-center rounded-md border border-foreground/40 bg-surface text-foreground transition-colors duration-150 after:absolute after:-inset-1 after:content-[''] hover:border-selected-border hover:bg-surface-raised disabled:opacity-40"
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
        <Minus size={16} strokeWidth={2.25} aria-hidden="true" />
      </button>
      <span className="t-value min-w-8 text-center text-sm text-foreground">{item.completions}×</span>
      <button
        type="button"
        className={step}
        aria-label={categoryOf(item.category).completion.log}
        onClick={() => void logCompletion({ id: item._id }).catch(() => toast.error('Could not log that'))}
      >
        <Plus size={16} strokeWidth={2.25} aria-hidden="true" />
      </button>
    </span>
  )
}

/** The scale at touch size: ten 44 px tall steps across the row. Tap a step, or slide along the row and let go; the
 * number follows your finger. Tapping the current value clears it. Buttons stay for the keyboard. */
function RatingScale({ item }: { item: ItemDoc }) {
  const personal = usePersonal(item._id)
  const [preview, setPreview] = useState<number | null>(null)
  const [moved, setMoved] = useState(false)
  const valueAt = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return Math.min(10, Math.max(1, Math.ceil(((event.clientX - box.left) / box.width) * 10)))
  }
  const shown = preview ?? item.rating ?? 0
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-baseline justify-between">
        <span className="t-label">Rating</span>
        <span className="t-value text-base">
          {shown ? (
            <>
              <span className="text-rating">{shown}</span>
              <span className="text-muted-foreground">/10</span>
            </>
          ) : (
            <span className="text-muted-foreground">Tap or slide</span>
          )}
        </span>
      </span>
      <span
        className="grid h-11 touch-none grid-cols-10 gap-1"
        role="group"
        aria-label="Rating"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          setMoved(false)
          setPreview(valueAt(event))
        }}
        onPointerMove={(event) => {
          if (preview === null) return
          const next = valueAt(event)
          if (next !== preview) {
            setMoved(true)
            setPreview(next)
          }
        }}
        onPointerUp={(event) => {
          const value = valueAt(event)
          setPreview(null)
          void personal({ field: 'rating', value: !moved && value === item.rating ? null : value })
        }}
        onPointerCancel={() => setPreview(null)}
      >
        {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
          <button
            key={value}
            type="button"
            aria-label={`Rate ${value} of 10`}
            aria-pressed={value === item.rating}
            // Pointer taps are handled by the row; this is for the keyboard (Enter / Space give detail 0).
            onClick={(event) => {
              if (event.detail === 0) void personal({ field: 'rating', value: value === item.rating ? null : value })
            }}
            className="grid place-items-center"
          >
            <span
              className={cn(
                'h-7 w-full rounded-[3px] transition-colors duration-100',
                value <= shown ? 'bg-rating' : 'bg-foreground/15',
              )}
            />
          </button>
        ))}
      </span>
    </div>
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
  const [aboutOpen, setAboutOpen] = useState(false)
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
        <div className="px-3 py-3">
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
  const hasAbout = facts.length > 0 || Boolean(item.description)
  const about = hasAbout && (
    <section className="space-y-4">
      <Facts facts={facts} />
      {item.description && <Synopsis text={item.description} />}
    </section>
  )
  // Facts first, folded: one row that previews the first facts; open, it shows them all and the synopsis.
  const foldedAbout = hasAbout && (
    <section className="rounded-lg border border-border bg-surface">
      <button
        type="button"
        aria-expanded={aboutOpen}
        onClick={() => setAboutOpen((open) => !open)}
        className="flex min-h-12 w-full items-center gap-3 px-3 text-left transition-colors duration-150 hover:bg-hover"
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
          className={cn('shrink-0 text-muted-foreground transition-transform duration-150', aboutOpen && 'rotate-180')}
        />
      </button>
      {aboutOpen && <div className="border-t border-border px-3 py-3">{about}</div>}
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
            <Cover item={item} className="w-20 shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="t-display">{item.title}</h1>
              <p className="t-value mt-1 text-muted-foreground">
                {[item.year, categoryOf(item.category).label].filter(Boolean).join(' · ')}
              </p>
            </div>
            <ItemMenu />
          </header>
          {options.order === 'folded' && foldedAbout}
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
