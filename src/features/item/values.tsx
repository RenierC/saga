import { useRef, useState, type KeyboardEvent } from 'react'
import { useMutation } from 'convex/react'
import { Minus, Plus } from 'lucide-react'
import type { FunctionArgs } from 'convex/server'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { categoryOf, type CategoryKey } from '@/lib/categories'
import { fieldWell } from '@/components/saga/field'
import { plural } from '@/lib/format'
import { tick } from '@/lib/haptics'
import { saveFailed } from '@/lib/toasts'
import { cn } from '@/lib/utils'
import type { ItemDoc } from './facts'

/** `field` is the desktop state list, every control in the same well (`fieldWell`); `lg` is the phone's 48 px rows,
 * with 44 px to hit. */
export type Size = 'field' | 'lg'

type PersonalChange = FunctionArgs<typeof api.items.update>['change']

/** Your changes to an item (status, rating, rewatch, note), with one failure message. A status or a rating set gives
 * a haptic tick on phones that have one. */
export function usePersonal(id: Id<'items'>) {
  const update = useMutation(api.items.update)
  const save = (change: PersonalChange): Promise<void> => {
    if (change.field === 'status' || change.field === 'rating') tick()
    return update({ id, change }).then(
      () => undefined,
      () => saveFailed('Couldn’t save that.', () => void save(change)),
    )
  }
  return save
}

/* ── State values that are also their controls ─────────────────────────── */

const verb = (category: CategoryKey) => (category === 'games' ? 'play' : category === 'books' ? 'read' : 'watch')

/** The label for "would watch again", in the word you'd say for the category. */
export const revisitLabel = (category: CategoryKey) =>
  category === 'games' ? 'Replay' : category === 'books' ? 'Reread' : 'Rewatch'

/** The rating as a radio group (decided): one tab stop, ←/→ (or ↑/↓) step the value and it applies at once, 1–9 and 0
 * (= 10) jump to a value, Backspace or Delete clears it. Spread `radio(value)` on each step and `keys` on the group. */
function useRatingRadios(item: ItemDoc) {
  const personal = usePersonal(item._id)
  const steps = useRef<(HTMLElement | null)[]>([])
  const set = (value: number | null) => void personal({ field: 'rating', value })
  const keys = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const current = item.rating
    let next: number | null | undefined
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(10, (current ?? 0) + 1)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(1, (current ?? 2) - 1)
    else if (/^[0-9]$/.test(event.key)) next = event.key === '0' ? 10 : Number(event.key)
    else if (event.key === 'Backspace' || event.key === 'Delete') next = null
    if (next === undefined) return
    event.preventDefault()
    if (next !== current) set(next)
    steps.current[next ?? current ?? 1]?.focus()
  }
  const radio = (value: number) => ({
    ref: (element: HTMLElement | null) => {
      steps.current[value] = element
    },
    role: 'radio' as const,
    'aria-checked': value === item.rating,
    'aria-label': `${value} of 10`,
    tabIndex: value === (item.rating ?? 1) ? 0 : -1,
  })
  return { set, keys, radio }
}

/** The rating on desktop (decided: inline scale): ten steps that fill as you hover; click the current one to clear. */
export function RatingValue({ item }: { item: ItemDoc }) {
  const { set, keys, radio } = useRatingRadios(item)
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? item.rating ?? 0
  return (
    <span className={cn(fieldWell, 'justify-between gap-2 px-2')}>
      <span
        className="flex items-center gap-0.5"
        role="radiogroup"
        aria-label="Rating"
        onKeyDown={keys}
        onPointerLeave={() => setHover(null)}
      >
        {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
          <button
            key={value}
            type="button"
            {...radio(value)}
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
 * reduced motion); the others stay readable. `lg` is the phone size: full width, each option 44 px tall. */
export function RevisitValue({ item, size = 'field' }: { item: ItemDoc; size?: Size }) {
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
        size === 'lg' ? 'w-full' : 'h-8 w-full',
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
            size === 'lg' ? 't-body h-touch' : 't-label',
            option === chosen ? option.ink : 'text-foreground/70 hover:bg-hover hover:text-foreground',
          )}
        >
          {option.text}
        </button>
      ))}
    </span>
  )
}

/** The − and + buttons of the finish count: 24 px and borderless inside the desktop well; on phones 36 px to see and 44 px to hit (the ::after
 * reaches 4 px further), so they clear the row's separators. */
const step = {
  field:
    'grid size-6 place-items-center rounded-sm text-foreground transition-colors duration-fast ease-out hover:bg-hover disabled:opacity-35 disabled:hover:bg-transparent',
  lg: "relative grid size-9 place-items-center rounded-md border border-foreground/40 bg-surface text-foreground transition-colors duration-fast after:absolute after:-inset-1 after:content-[''] hover:border-selected-border hover:bg-surface-raised disabled:opacity-40",
}

/** Times finished with − and +: + logs a dated finish, − takes one back. The number is a small field: tap it and type
 * (Enter or leaving the field saves, Esc cancels), so 10 is one edit, not ten taps. */
export function CountValue({ item, size = 'field' }: { item: ItemDoc; size?: Size }) {
  const logCompletion = useMutation(api.progress.logCompletion)
  const setCompletions = useMutation(api.progress.setCompletions)
  const [draft, setDraft] = useState<string | null>(null)
  const copy = categoryOf(item.category).completion
  const count = item.completions
  const lg = size === 'lg'
  const save = (count: number): void =>
    void setCompletions({ id: item._id, count }).catch(() => saveFailed('Couldn’t save that.', () => save(count)))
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
    't-value text-center text-foreground',
    lg
      ? 'h-9 w-14 rounded-md border border-input bg-background'
      : 'h-6 w-12 rounded-sm border border-transparent bg-hover',
  )
  return (
    <span className={lg ? 'inline-flex items-center gap-3' : cn(fieldWell, 'justify-between px-1')}>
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
          aria-label={`${copy.done} ${plural(count, 'time')}. Type a number`}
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
        onClick={() => void logCompletion({ id: item._id }).catch(() => saveFailed('Couldn’t log that.'))}
      >
        <Plus size={lg ? 16 : 12} strokeWidth={lg ? 2.25 : 2.5} />
      </button>
    </span>
  )
}

/** The rating at touch size (decided: tap or slide): ten 44 px tall steps across the row. Tap a step, or slide along the
 * row and let go; the number follows your finger. Tapping the current value clears it. Buttons stay for the keyboard. */
export function RatingScale({ item }: { item: ItemDoc }) {
  const { set, keys, radio } = useRatingRadios(item)
  const [preview, setPreview] = useState<number | null>(null)
  const [moved, setMoved] = useState(false)
  const valueAt = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return Math.min(10, Math.max(1, Math.ceil(((event.clientX - box.left) / box.width) * 10)))
  }
  const shown = preview ?? item.rating ?? 0
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-baseline justify-between gap-3">
        <span className="t-label">
          Rating
          {!shown && <span className="font-normal"> · tap or slide</span>}
        </span>
        <span className="t-value">
          {shown ? (
            <>
              <span className="text-rating">{shown}</span>
              <span className="text-muted-foreground">/10</span>
            </>
          ) : (
            <span className="text-foreground/80">Not rated</span>
          )}
        </span>
      </span>
      <span
        className="grid h-touch touch-pan-y grid-cols-10 gap-1"
        role="radiogroup"
        aria-label="Rating"
        onKeyDown={keys}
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
          set(!moved && value === item.rating ? null : value)
        }}
        onPointerCancel={() => setPreview(null)}
      >
        {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
          <button
            key={value}
            type="button"
            {...radio(value)}
            // Pointer taps are handled by the row; this is for the keyboard (Enter / Space give detail 0).
            onClick={(event) => {
              if (event.detail === 0) set(value === item.rating ? null : value)
            }}
            className="grid place-items-center"
          >
            <span
              className={cn(
                'h-7 w-full rounded-[3px] transition-colors duration-exit',
                value <= shown ? 'bg-rating' : 'bg-foreground/15',
              )}
            />
          </button>
        ))}
      </span>
    </div>
  )
}

/** A queued book has no page yet, so its page control stays out of the way until one is set. */
export const showsPage = (item: ItemDoc) =>
  item.category === 'books' && (item.status !== 'queued' || (item.progress.kind === 'page' && item.progress.page > 0))

/** Books: the current page and, when known, the total. Type a page; Enter or leaving the field saves, Esc cancels. */
export function PageValue({ item, size = 'field' }: { item: ItemDoc; size?: Size }) {
  const setPage = useMutation(api.progress.setPage)
  const page = item.progress.kind === 'page' ? item.progress.page : 0
  const stored = item.details as { totalPages?: number }
  const total = typeof stored.totalPages === 'number' ? stored.totalPages : null
  const [draft, setDraft] = useState<string | null>(null)
  const [tooFar, setTooFar] = useState(false)
  const committed = useRef(false)
  const save = (next: number): void =>
    void setPage({ id: item._id, page: next }).catch(() => saveFailed('Couldn’t save the page.', () => save(next)))
  const commit = () => {
    if (committed.current) return
    const next = Number(draft)
    // Past the last page the field stays open with the reason under it.
    if (draft !== null && total !== null && next > total) return setTooFar(true)
    committed.current = true
    setTooFar(false)
    setDraft(null)
    if (draft === null || draft.trim() === '' || !Number.isSafeInteger(next) || next === page) return
    save(next)
  }
  const lg = size === 'lg'
  const field = cn(
    't-value text-center text-foreground',
    lg
      ? 'h-9 min-w-14 rounded-md border border-input bg-background px-2'
      : 'h-6 min-w-12 rounded-sm border border-transparent bg-hover px-1.5',
  )
  return (
    <span className={cn('relative', lg ? 'inline-flex items-center gap-1.5' : cn(fieldWell, 'justify-between px-1'))}>
      {draft === null ? (
        <button
          type="button"
          aria-label={`Page ${page}. Type a number`}
          title="Type a number"
          onClick={() => {
            committed.current = false
            setDraft(String(page))
          }}
          className={cn(field, 'transition-colors duration-fast hover:border-selected-border')}
        >
          {page}
        </button>
      ) : (
        <input
          autoFocus
          inputMode="numeric"
          aria-label="Current page"
          value={draft}
          onFocus={(event) => event.currentTarget.select()}
          aria-invalid={tooFar}
          aria-describedby={tooFar ? `page-error-${item._id}` : undefined}
          onChange={(event) => {
            setDraft(event.target.value.replace(/\D/g, '').slice(0, 6))
            setTooFar(false)
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit()
            if (event.key === 'Escape') {
              committed.current = true
              setTooFar(false)
              setDraft(null)
            }
          }}
          className={cn(field, 'w-16 border-ring outline-none aria-invalid:border-destructive')}
        />
      )}
      {total !== null && <span className={cn('t-value text-muted-foreground', !lg && 'pr-1.5')}>/ {total}</span>}
      {tooFar && (
        <span
          id={`page-error-${item._id}`}
          role="alert"
          className="t-label absolute top-full right-0 z-10 mt-1 whitespace-nowrap text-destructive"
        >
          The page is {total} or less.
        </span>
      )}
    </span>
  )
}
