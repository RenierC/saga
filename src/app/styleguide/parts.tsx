import { useRef, useState, type ReactNode } from 'react'
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { Markdown as TiptapMarkdown } from '@tiptap/markdown'
import { ChevronDown, Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { FunctionArgs } from 'convex/server'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ItemDoc } from '@/features/item/facts'
import { PLATFORMS } from '@/features/item/progress/PlayLog'
import { categoryOf, type CategoryKey } from '@/lib/categories'
import { STATUS_UI, isStatus, statusWord } from '@/lib/status'
import { cn } from '@/lib/utils'

/** Stand-in for a provider's platform list: the scratch games were imported without one. */
export const SAMPLE_PLATFORMS = 'PlayStation 4, PlayStation 5, Xbox One, Xbox Series X/S, Microsoft Windows'

export const SAMPLES = [
  { key: 'cod', title: 'Call of Duty: Modern Warfare II', category: 'games', why: 'long note' },
  { key: 'invincible', title: 'Invincible', category: 'series', why: 'episode tracker' },
  { key: 'arrival', title: 'Arrival', category: 'movies', why: 'short note' },
  { key: 'frieren', title: 'Frieren', category: 'anime', why: 'no note' },
  { key: 'breaking', title: 'Breaking Bad', category: 'series', why: 'not started' },
] as const satisfies { key: string; title: string; category: CategoryKey; why: string }[]

export type SampleKey = (typeof SAMPLES)[number]['key']

/** A real item from the scratch library, found by its title. */
export function useSampleItem(key: SampleKey) {
  const sample = SAMPLES.find((entry) => entry.key === key) ?? SAMPLES[0]
  const rows = useQuery(api.runtime.paletteLibrary, { text: sample.title, categories: [sample.category] })
  const match = rows?.find((row) => row.title === sample.title) ?? rows?.[0]
  const item = useQuery(api.items.get, match ? { id: match.id } : 'skip')
  return rows === undefined || (match && item === undefined) ? undefined : (item ?? null)
}

type PersonalChange = FunctionArgs<typeof api.items.update>['change']

export function usePersonal(id: Id<'items'>) {
  const update = useMutation(api.items.update)
  return (change: PersonalChange) =>
    update({ id, change }).catch(() => {
      toast.error('Could not save')
    })
}

/* ── Rail values that are also their controls (decided: chips) ───────── */

const chip =
  'group inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border px-2 text-left transition-colors duration-fast ease-out hover:border-selected-border hover:bg-hover'

/** A value in a quiet chip that opens a popover to change it. */
function ChipMenu({
  label,
  children,
  menu,
  onOpenChange,
}: {
  label: string
  children: ReactNode
  menu: (close: () => void) => ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        onOpenChange?.(next)
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className={chip}>
          {children}
          <ChevronDown
            size={12}
            aria-hidden="true"
            className="text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-auto p-1.5">
        {menu(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  )
}

const verb = (category: CategoryKey) => (category === 'games' ? 'play' : category === 'books' ? 'read' : 'watch')

/** The label for "would watch again", in the word you'd say for the category. */
export const revisitLabel = (category: CategoryKey) =>
  category === 'games' ? 'Replay' : category === 'books' ? 'Reread' : 'Rewatch'

/** The rating (decided: inline scale): ten steps that fill as you hover; click the current one to clear. */
export function RatingValue({ item }: { item: ItemDoc }) {
  const personal = usePersonal(item._id)
  const [hover, setHover] = useState<number | null>(null)
  const set = (value: number | null) => void personal({ field: 'rating', value })
  const shown = hover ?? item.rating ?? 0
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        className="flex items-center gap-0.5"
        role="group"
        aria-label="Rating"
        onPointerLeave={() => setHover(null)}
      >
        {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
          <button
            key={value}
            type="button"
            aria-label={`Rate ${value} of 10`}
            aria-pressed={value === item.rating}
            onPointerEnter={() => setHover(value)}
            onClick={() => set(value === item.rating ? null : value)}
            className="group/step grid h-6 w-2.5 place-items-center"
          >
            <span
              className={cn(
                'h-3.5 w-2 rounded-[2px] transition-colors duration-fast ease-out',
                value <= shown ? 'bg-rating' : 'bg-foreground/15 group-hover/step:bg-foreground/30',
              )}
            />
          </button>
        ))}
      </span>
      <span className="t-value">
        {hover !== null ? (
          <span className="text-rating">{hover}</span>
        ) : item.rating === null ? (
          <span className="text-muted-foreground">Rate</span>
        ) : (
          <>
            <span className="text-rating">{item.rating}</span>
            <span className="text-muted-foreground">/10</span>
          </>
        )}
      </span>
    </span>
  )
}

/** Would watch again (decided): Yes | Not sure | No, and an unset answer *is* "Not sure", so it never reads as
 * Yes or No. In a well like the palette's segment: the chosen option is filled and outlined in its color (Yes the
 * completed color, No the dropped color, Not sure neutral) and the fill slides to a new choice (200 ms, off under
 * reduced motion); the others stay readable. `lg` is the phone size: 44 px tall, full width. */
export function RevisitValue({ item, size = 'sm' }: { item: ItemDoc; size?: 'sm' | 'lg' }) {
  const personal = usePersonal(item._id)
  const set = (value: boolean | null) => void personal({ field: 'revisit', value })
  const again = `${verb(item.category)} again`
  const options = [
    {
      value: true,
      text: 'Yes',
      title: `Would ${again}`,
      fill: 'bg-status-completed/20 ring-status-completed/60',
      ink: 'text-status-completed',
    },
    {
      value: null,
      text: 'Not sure',
      title: 'Not sure yet',
      fill: 'bg-selected ring-selected-border',
      ink: 'text-foreground',
    },
    {
      value: false,
      text: 'No',
      title: `Wouldn’t ${again}`,
      fill: 'bg-status-dropped/20 ring-status-dropped/60',
      ink: 'text-status-dropped',
    },
  ] as const
  const chosen = options.find((option) => option.value === item.revisit) ?? options[1]
  const index = options.indexOf(chosen)
  return (
    <span
      className={cn(
        'relative grid grid-cols-3 gap-1 rounded-[calc(var(--radius-sm)+4px)] border border-input bg-background p-1',
        size === 'lg' ? 'h-touch w-full' : 'h-8 w-full max-w-[13rem]',
      )}
      role="group"
      aria-label={revisitLabel(item.category)}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-1 left-1 w-[calc((100%-1rem)/3)] rounded-sm ring-1 ring-inset transition-[translate,background-color,box-shadow] duration-base ease-out motion-reduce:transition-none',
          chosen.fill,
        )}
        style={{ translate: `calc(${index} * (100% + 0.25rem)) 0` }}
      />
      {options.map((option) => (
        <button
          key={option.text}
          type="button"
          title={option.title}
          aria-pressed={option === chosen}
          onClick={() => set(option.value)}
          className={cn(
            'relative rounded-sm whitespace-nowrap transition-colors duration-base',
            size === 'lg' ? 't-body' : 'text-xs',
            option === chosen
              ? cn('font-medium', option.ink)
              : 'text-foreground/70 hover:bg-hover hover:text-foreground',
          )}
        >
          {option.text}
        </button>
      ))}
    </span>
  )
}

/* ── Games: platform and playtime, each its own value ────────────────── */

/** Provider names in the words you'd use: Steam says "windows", Wikidata "Microsoft Windows". */
const PLATFORM_NAMES: Record<string, string> = {
  windows: 'PC',
  'microsoft windows': 'PC',
  mac: 'Mac',
  macos: 'Mac',
  linux: 'Linux',
}
const platformName = (raw: string) => PLATFORM_NAMES[raw.trim().toLowerCase()] ?? raw.trim()

/** The game's own platforms (from the provider) and everything else, each ordered by how often you've
 * played on it. The order is the only hint: no counts on screen. */
function usePlatformChoices(gamePlatforms: string | undefined) {
  const yours = useQuery(api.progress.platforms) ?? []
  const uses = new Map(yours.map((entry) => [entry.name, entry.count]))
  const byUse = (names: string[]) =>
    names
      .map((name, i) => ({ name, i }))
      .sort((a, b) => (uses.get(b.name) ?? 0) - (uses.get(a.name) ?? 0) || a.i - b.i)
      .map(({ name }) => name)
  const game = byUse([...new Set(gamePlatforms?.split(',').map(platformName).filter(Boolean) ?? [])])
  const rest = byUse([...new Set([...yours.map((entry) => entry.name), ...PLATFORMS])].filter((n) => !game.includes(n)))
  // Short list: this game's platforms, or your three most-used when the provider gave none.
  const short = game.length ? game : rest.slice(0, 3)
  return { game, rest, short }
}

function usePlay(item: ItemDoc) {
  const logPlay = useMutation(api.progress.logPlay)
  const play = item.progress.kind === 'play' ? item.progress : { playtimeHours: undefined, playedOn: undefined }
  const save = (change: { playtimeHours?: number | null; playedOn?: string | null }) =>
    void logPlay({
      id: item._id,
      playtimeHours: play.playtimeHours ?? null,
      playedOn: play.playedOn ?? null,
      ...change,
    }).catch(() => toast.error('Could not save the play log'))
  return { ...play, save }
}

const row = (selected: boolean) =>
  cn('t-body block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-hover', selected && 'bg-selected')

function PlatformRows({
  names,
  current,
  onPick,
}: {
  names: string[]
  current: string | undefined
  onPick: (name: string) => void
}) {
  return names.map((name) => (
    <button key={name} type="button" className={row(name === current)} onClick={() => onPick(name)}>
      {name}
    </button>
  ))
}

/** Where you played it (decided: short list + search). The chip opens only this game's platforms (or your usual
 * three when the provider gave none), in the order you use them; "Another platform" turns the list into a
 * search over every platform, and Enter takes the top match or keeps what you typed.
 * `gamePlatforms` stands in for the provider's list (the scratch games were imported without one). */
export function PlatformValue({ item, gamePlatforms }: { item: ItemDoc; gamePlatforms: string | undefined }) {
  const { playedOn, save } = usePlay(item)
  const { game, rest, short } = usePlatformChoices(gamePlatforms)
  const [text, setText] = useState<string | null>(null)
  const pick = (value: string | null) => save({ playedOn: value })
  const matches = (filter: string) =>
    [...game, ...rest].filter((name) => name.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <ChipMenu
      label="Platform, change"
      onOpenChange={() => setText(null)}
      menu={(close) => {
        const choose = (name: string | null) => {
          pick(name)
          close()
        }
        return (
          <div className="w-56 space-y-0.5">
            {text === null ? (
              <>
                <PlatformRows names={short} current={playedOn} onPick={choose} />
                {playedOn && !short.includes(playedOn) && (
                  <PlatformRows names={[playedOn]} current={playedOn} onPick={choose} />
                )}
                <button type="button" className={cn(row(false), 'text-muted-foreground')} onClick={() => setText('')}>
                  Another platform
                </button>
              </>
            ) : (
              <>
                <input
                  autoFocus
                  aria-label="Search or type a platform"
                  placeholder="Search or type a platform"
                  value={text}
                  className="t-body h-7 w-full rounded-md border border-border bg-background px-2"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && text.trim()) choose(matches(text)[0] ?? text.trim())
                  }}
                />
                <div className="max-h-64 overflow-y-auto">
                  <PlatformRows names={matches(text)} current={playedOn} onPick={choose} />
                </div>
              </>
            )}
            {playedOn && (
              <button
                type="button"
                className="t-label w-full rounded-md px-2.5 py-1 text-left hover:bg-hover"
                onClick={() => choose(null)}
              >
                Clear
              </button>
            )}
          </div>
        )
      }}
    >
      <span className="t-body">{playedOn ?? <span className="text-muted-foreground">Pick</span>}</span>
    </ChipMenu>
  )
}

/** "8h 34m", "8h", "34m": whole hours and minutes, never a decimal. */
export const playtimeText = (hours: number) => {
  const total = Math.round(hours * 60)
  const [h, m] = [Math.floor(total / 60), total % 60]
  return h && m ? `${h}h ${m}m` : m ? `${m}m` : `${h}h`
}

/** One number in the segmented field: as wide as its digits, highlighted while focused, ↑ / ↓ step it. */
function Segment({
  label,
  value,
  width,
  onChange,
  onStep,
}: {
  label: string
  value: string
  width: number
  onChange: (value: string) => void
  onStep: (by: number) => void
}) {
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      placeholder="0"
      value={value}
      style={{ width: `${Math.max(width, value.length) + 0.5}ch` }}
      className="t-value rounded-sm text-right tabular-nums outline-none placeholder:text-muted-foreground focus:bg-selected"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
      onKeyDown={(event) => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          onStep(event.key === 'ArrowUp' ? 1 : -1)
          // Keep the segment selected, so typing after a step replaces it.
          const input = event.currentTarget
          requestAnimationFrame(() => input.select())
        }
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

/** Playtime (decided: the field alone) as hours and minutes, each its own segment with its unit beside it
 * (`8 h 34 m`), so minutes are visibly a thing you can set. ↑ / ↓ step the focused segment (minutes carry into
 * hours); typed 75 m becomes 1 h 15 m. Saved once, when focus leaves the field, so stepping doesn't fill History.
 * No divider between the two (decided): the units already separate them.
 * Not a time picker: those are clock times (23:59 at most), and playtime runs past a day. */
export function PlaytimeValue({ item }: { item: ItemDoc }) {
  const { playtimeHours, save } = usePlay(item)
  const stored = playtimeHours === undefined ? null : Math.round(playtimeHours * 60)
  const split = (total: number | null) =>
    total === null ? { h: '', m: '' } : { h: String(Math.floor(total / 60)), m: String(total % 60).padStart(2, '0') }
  const [draft, setDraft] = useState(() => split(stored))
  const [editing, setEditing] = useState(false)
  const shown = editing ? draft : split(stored)
  const total = (parts: { h: string; m: string }) =>
    parts.h === '' && parts.m === '' ? null : Number(parts.h || 0) * 60 + Number(parts.m || 0)
  const stepBy = (by: number) => setDraft(split(Math.max(0, (total(shown) ?? 0) + by)))
  return (
    <span
      className="inline-flex h-6 items-center gap-0.5 rounded-md border border-border bg-background px-1.5 transition-colors duration-fast ease-out focus-within:border-selected-border"
      role="group"
      aria-label="Playtime"
      onFocus={() => {
        if (!editing) setDraft(split(stored))
        setEditing(true)
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return
        setEditing(false)
        const minutes = total(draft)
        if (minutes !== stored) save({ playtimeHours: minutes === null ? null : minutes / 60 })
      }}
    >
      <Segment
        label="Hours"
        value={shown.h}
        width={1}
        onChange={(h) => setDraft({ ...shown, h })}
        onStep={(by) => stepBy(by * 60)}
      />
      <span className="t-value mr-1 text-muted-foreground">h</span>
      <Segment
        label="Minutes"
        value={shown.m}
        width={2}
        onChange={(m) => setDraft({ ...shown, m: m.slice(0, 2) })}
        onStep={stepBy}
      />
      <span className="t-value text-muted-foreground">m</span>
    </span>
  )
}

/** The − and + buttons of the finish count: 24 px on desktop; on phones 36 px to see and 44 px to hit (the ::after
 * reaches 4 px further), so they clear the row's separators. */
const step = {
  sm: 'grid size-6 place-items-center rounded-md border border-foreground/25 bg-surface text-foreground transition-colors duration-fast ease-out hover:border-selected-border hover:bg-surface-raised disabled:opacity-35 disabled:hover:bg-surface',
  lg: "relative grid size-9 place-items-center rounded-md border border-foreground/40 bg-surface text-foreground transition-colors duration-fast after:absolute after:-inset-1 after:content-[''] hover:border-selected-border hover:bg-surface-raised disabled:opacity-40",
}

/** Times finished with − and +: + logs a dated finish, − takes one back. The number is a small field: tap it and type
 * (Enter or leaving the field saves, Esc cancels), so 10 is one edit, not ten taps. */
export function CountValue({ item, size = 'sm' }: { item: ItemDoc; size?: 'sm' | 'lg' }) {
  const logCompletion = useMutation(api.progress.logCompletion)
  const setCompletions = useMutation(api.progress.setCompletions)
  const [draft, setDraft] = useState<string | null>(null)
  const copy = categoryOf(item.category).completion
  const count = item.completions
  const lg = size === 'lg'
  const save = (count: number) =>
    void setCompletions({ id: item._id, count }).catch(() => toast.error('Could not save'))
  // Enter commits and unmounts the field; a blur fired by that unmount must not save a second time.
  const committed = useRef(false)
  const commit = () => {
    if (committed.current) return
    committed.current = true
    const next = Number(draft)
    if (draft !== null && draft.trim() !== '' && Number.isInteger(next) && next >= 0 && next !== count) save(next)
    setDraft(null)
  }
  const field = cn(
    't-value rounded-md border border-input bg-background text-center text-foreground',
    lg ? 'h-9 w-14 text-sm' : 'h-6 w-11',
  )
  return (
    <span className={cn('inline-flex items-center', lg ? 'gap-3' : 'gap-1.5')}>
      <button
        type="button"
        className={step[size]}
        aria-label="Take one back"
        disabled={count === 0}
        onClick={() => save(count - 1)}
      >
        <Minus size={lg ? 16 : 12} strokeWidth={lg ? 2.25 : 2.5} />
      </button>
      {draft === null ? (
        <button
          type="button"
          aria-label={`${copy.done} ${count} times. Type a number`}
          title="Type a number"
          onClick={() => {
            committed.current = false
            setDraft(String(count))
          }}
          className={cn(field, 'transition-colors duration-fast hover:border-selected-border')}
        >
          {count}×
        </button>
      ) : (
        <input
          autoFocus
          inputMode="numeric"
          aria-label={`${copy.done}, times`}
          value={draft}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setDraft(event.target.value.replace(/\D/g, '').slice(0, 3))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit()
            if (event.key === 'Escape') {
              committed.current = true
              setDraft(null)
            }
          }}
          className={cn(field, 'border-ring outline-none')}
        />
      )}
      <button
        type="button"
        className={step[size]}
        aria-label={copy.log}
        title={copy.log}
        onClick={() => void logCompletion({ id: item._id }).catch(() => toast.error('Could not log that'))}
      >
        <Plus size={lg ? 16 : 12} strokeWidth={lg ? 2.25 : 2.5} />
      </button>
    </span>
  )
}

/** Started and last-finished dates, derived from the item's events. */
export function useItemDates(id: Id<'items'>) {
  const result = usePaginatedQuery(api.activity.history, { itemId: id }, { initialNumItems: 100 })
  let started: number | null = null
  let finished: number | null = null
  for (const row of result.results) {
    const change = row.change as { type: string; to?: unknown }
    if (change.type === 'status' && change.to === 'active') started = row.at
    if ((change.type === 'status' && change.to === 'completed') || change.type === 'completed') finished ??= row.at
  }
  return { started, finished, rows: result.results }
}

export const shortDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** One labelled value in a state or facts list. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="t-label self-start leading-6">{label}</dt>
      <dd className="min-w-0 self-start">{children}</dd>
    </div>
  )
}

/* ── Notes (decided: WYSIWYG) ────────────────────────────────────────── */

/** The note, formatted as you type (Tiptap) and stored as Markdown. Local only: nothing is saved from here.
 * Decided: a filled surface (yours, set apart from the provider's synopsis), outlined while you write. */
export function NoteEditor({ note }: { note: string }) {
  const editor = useEditor({
    extensions: [StarterKit, TiptapMarkdown, Placeholder.configure({ placeholder: 'No notes yet.' })],
    content: note,
    contentType: 'markdown',
    editorProps: { attributes: { 'aria-label': 'Personal note' } },
  })
  return (
    <div
      className={cn(
        'sg-note t-note rounded-md border px-3 py-2 transition-colors duration-fast ease-out focus-within:border-selected-border',
        'border-transparent bg-surface',
      )}
    >
      <EditorContent editor={editor} />
    </div>
  )
}

/* ── History ─────────────────────────────────────────────────────────── */

type Range = { from: number; to: number }
type EventChange = {
  type: string
  from?: string
  to?: string | number | null
  action?: string
  page?: number
  playtimeHours?: number
  season?: number
  added?: Range[]
  removed?: Range[]
  viewing?: number
  count?: number
}

const ranges = (list: Range[]) => list.map(({ from, to }) => (from === to ? `E${from}` : `E${from}–${to}`)).join(', ')
const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`
const muted = 'text-muted-foreground'

/** A status in its own color: Completed is always the completed color, wherever it appears. */
function StatusWord({ value, category }: { value: unknown; category: CategoryKey }) {
  return isStatus(value) ? (
    <span className={STATUS_UI[value].text}>{statusWord(value, category)}</span>
  ) : (
    <span className={muted}>{String(value)}</span>
  )
}

/** An event in as few words as possible: a kind (colored by meaning) and what changed. */
function shortEvent(change: EventChange, category: CategoryKey): { kind: string; tone: string; detail: ReactNode } {
  const active = STATUS_UI.active.text
  switch (change.type) {
    case 'added':
      return { kind: 'Added', tone: muted, detail: <span className={muted}>to the library</span> }
    case 'status':
      return {
        kind: 'Status',
        tone: isStatus(change.to) ? STATUS_UI[change.to].text : muted,
        detail: (
          <>
            <StatusWord value={change.from} category={category} />
            <span className={muted}> → </span>
            <StatusWord value={change.to} category={category} />
          </>
        ),
      }
    case 'rating':
      return {
        kind: 'Rating',
        tone: 'text-rating',
        detail:
          change.to === null ? (
            <span className={muted}>cleared</span>
          ) : (
            <span className="text-rating">{change.to}/10</span>
          ),
      }
    case 'note':
      return {
        kind: 'Note',
        tone: muted,
        detail: change.action === 'added' ? 'added' : change.action === 'removed' ? 'removed' : 'edited',
      }
    case 'details':
      return { kind: 'Details', tone: muted, detail: 'edited' }
    case 'progress':
      return {
        kind: 'Progress',
        tone: active,
        detail: change.page !== undefined ? `p. ${change.page}` : playtimeText(change.playtimeHours ?? 0),
      }
    case 'episodes': {
      const where = category === 'series' ? `S${change.season} ` : ''
      return {
        kind: 'Episodes',
        tone: active,
        detail: change.added?.length ? (
          `${where}${ranges(change.added)}`
        ) : (
          <span className={muted}>unmarked {`${where}${ranges(change.removed ?? [])}`}</span>
        ),
      }
    }
    case 'viewing_started':
      return { kind: 'Viewing', tone: active, detail: `${ordinal(change.viewing ?? 1)} started` }
    case 'completed':
      return { kind: 'Finished', tone: STATUS_UI.completed.text, detail: `${ordinal(change.count ?? 1)} time` }
    default:
      return { kind: change.type, tone: muted, detail: '' }
  }
}

export const dayDate = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** The compact event rows: date, colored kind, what changed. Columns size to their widest entry. */
export function HistoryRows({
  rows,
  category,
}: {
  rows: { _id: string; at: number; change: unknown }[]
  category: CategoryKey
}) {
  const thisYear = new Date().getFullYear()
  const date = (at: number) => (new Date(at).getFullYear() === thisYear ? dayDate(at) : shortDate(at))
  return (
    <ol className="grid grid-cols-[max-content_max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5">
      {rows.map((row) => {
        const event = shortEvent(row.change as EventChange, category)
        return (
          <li key={row._id} className="contents">
            <time className="t-value text-muted-foreground" dateTime={new Date(row.at).toISOString()}>
              {date(row.at)}
            </time>
            <span className={cn('t-label font-semibold', event.tone)}>{event.kind}</span>
            <span className="t-body min-w-0">{event.detail}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** History (decided: compact): the item's events, eight at first. */
export function HistoryList({
  rows,
  category,
}: {
  rows: { _id: string; at: number; change: unknown }[]
  category: CategoryKey
}) {
  const [all, setAll] = useState(false)
  return (
    <section aria-labelledby="sg-history" className="space-y-3">
      <h2 id="sg-history" className="t-section">
        History
      </h2>
      <HistoryRows rows={all ? rows : rows.slice(0, 8)} category={category} />
      {rows.length > 8 && (
        <button type="button" className="t-label hover:text-foreground" onClick={() => setAll((open) => !open)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  )
}
