import { useRef, useState, type ReactNode } from 'react'
import { useMutation } from 'convex/react'
import { Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { FunctionArgs } from 'convex/server'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { categoryOf, type CategoryKey } from '@/lib/categories'
import { cn } from '@/lib/utils'
import type { ItemDoc } from './facts'

/** `sm` is the desktop rail; `lg` is the phone's 48 px rows, with 44 px to hit. */
export type Size = 'sm' | 'lg'

type PersonalChange = FunctionArgs<typeof api.items.update>['change']

/** Your changes to an item (status, rating, rewatch, note), with one failure message. */
export function usePersonal(id: Id<'items'>) {
  const update = useMutation(api.items.update)
  return (change: PersonalChange) =>
    update({ id, change }).catch(() => {
      toast.error('Couldn’t save that.')
    })
}

/* ── Rail values that are also their controls ──────────────────────────── */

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
export function RevisitValue({ item, size = 'sm' }: { item: ItemDoc; size?: Size }) {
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

/** The − and + buttons of the finish count: 24 px on desktop; on phones 36 px to see and 44 px to hit (the ::after
 * reaches 4 px further), so they clear the row's separators. */
const step = {
  sm: 'grid size-6 place-items-center rounded-md border border-foreground/25 bg-surface text-foreground transition-colors duration-fast ease-out hover:border-selected-border hover:bg-surface-raised disabled:opacity-35 disabled:hover:bg-surface',
  lg: "relative grid size-9 place-items-center rounded-md border border-foreground/40 bg-surface text-foreground transition-colors duration-fast after:absolute after:-inset-1 after:content-[''] hover:border-selected-border hover:bg-surface-raised disabled:opacity-40",
}

/** Times finished with − and +: + logs a dated finish, − takes one back. The number is a small field: tap it and type
 * (Enter or leaving the field saves, Esc cancels), so 10 is one edit, not ten taps. */
export function CountValue({ item, size = 'sm' }: { item: ItemDoc; size?: Size }) {
  const logCompletion = useMutation(api.progress.logCompletion)
  const setCompletions = useMutation(api.progress.setCompletions)
  const [draft, setDraft] = useState<string | null>(null)
  const copy = categoryOf(item.category).completion
  const count = item.completions
  const lg = size === 'lg'
  const save = (count: number) =>
    void setCompletions({ id: item._id, count }).catch(() => toast.error('Couldn’t save that.'))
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
        onClick={() => void logCompletion({ id: item._id }).catch(() => toast.error('Couldn’t log that.'))}
      >
        <Plus size={lg ? 16 : 12} strokeWidth={lg ? 2.25 : 2.5} />
      </button>
    </span>
  )
}

/** One labelled value in a state or facts list. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="t-label self-start leading-6">{label}</dt>
      <dd className="min-w-0 self-start">{children}</dd>
    </div>
  )
}

/** The rating at touch size (decided: tap or slide): ten 44 px tall steps across the row. Tap a step, or slide along the
 * row and let go; the number follows your finger. Tapping the current value clears it. Buttons stay for the keyboard. */
export function RatingScale({ item }: { item: ItemDoc }) {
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
        className="grid h-touch touch-pan-y grid-cols-10 gap-1"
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

/** Books: the current page and, when known, the total. Type a page; Enter or leaving the field saves, Esc cancels. */
export function PageValue({ item, size = 'sm' }: { item: ItemDoc; size?: Size }) {
  const setPage = useMutation(api.progress.setPage)
  const page = item.progress.kind === 'page' ? item.progress.page : 0
  const stored = item.details as { totalPages?: number }
  const total = typeof stored.totalPages === 'number' ? stored.totalPages : null
  const [draft, setDraft] = useState<string | null>(null)
  const committed = useRef(false)
  const commit = () => {
    if (committed.current) return
    committed.current = true
    const next = Number(draft)
    setDraft(null)
    if (draft === null || draft.trim() === '' || !Number.isSafeInteger(next) || next === page) return
    if (total !== null && next > total) return void toast.error(`The page is ${total} or less.`)
    void setPage({ id: item._id, page: next }).catch(() => toast.error('Couldn’t save the page.'))
  }
  const field = cn(
    't-value rounded-md border border-input bg-background text-center text-foreground',
    size === 'lg' ? 'h-9 min-w-14 px-2' : 'h-6 min-w-11 px-1.5',
  )
  return (
    <span className="inline-flex items-center gap-1.5">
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
          onChange={(event) => setDraft(event.target.value.replace(/\D/g, '').slice(0, 6))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit()
            if (event.key === 'Escape') {
              committed.current = true
              setDraft(null)
            }
          }}
          className={cn(field, 'w-16 border-ring outline-none')}
        />
      )}
      {total !== null && <span className="t-value text-muted-foreground">/ {total}</span>}
    </span>
  )
}
