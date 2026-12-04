import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from 'convex/react'
import { ArrowLeft, Check, ChevronDown, ImageIcon, LoaderCircle, Plus, Search, X } from 'lucide-react'
import { Select } from 'radix-ui'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { Kbd, platformModifier } from '@/components/saga/ShortcutTooltip'
import { ResultRow } from '@/features/palette/ResultRow'
import {
  hitKey,
  providerRow,
  useAddItem,
  useLibraryMatches,
  useLibrarySearch,
  useProviderSearch,
  type PaletteRow,
  type ProviderHit,
} from '@/features/palette/usePaletteData'
import { getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { STATUSES, STATUS_UI, statusLabel, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import '@/features/palette/palette.css'

export type PaletteOptions = {
  enter: 'open' | 'stay'
  switcher: 'segment' | 'tabs'
  look: 'neutral' | 'accent'
  backdrop: 'blur' | 'wash'
  manualButton: 'word' | 'button'
  preview: 'live' | 'empty' | 'busy'
}

// The per-category words (F18): what the queue is called, what "started" means, and where Add searches.
const QUEUE: Record<CategoryKey, string> = {
  movies: 'watchlist',
  series: 'watchlist',
  anime: 'watchlist',
  books: 'reading list',
  games: 'backlog',
}
const DOING: Record<CategoryKey, string> = {
  movies: 'watching',
  series: 'watching',
  anime: 'watching',
  books: 'reading',
  games: 'playing',
}
const SOURCES: Record<CategoryKey, string> = {
  movies: 'IMDb',
  series: 'TVmaze',
  anime: 'Kitsu',
  books: 'Open Library',
  games: 'Wikidata or Steam',
}

const queueLabel = (category: CategoryKey) => QUEUE[category][0].toUpperCase() + QUEUE[category].slice(1)

type Mode = 'search' | 'add'
type ProviderState = { status: 'idle' | 'searching' | 'done' | 'failed'; hits: ProviderHit[] }

const quiet = 'text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground'

/** P6: the selected chip is filled with a border; the rest stay quiet until hovered. */
function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        't-body h-7 rounded-md border px-2.5 transition-colors duration-150',
        selected ? 'border-selected-border bg-selected text-foreground' : cn('border-transparent', quiet),
      )}
    >
      {children}
    </button>
  )
}

/** P2: Search and Add as a compact control, each showing the key that opens it. The selection slides between the
 * two (200 ms, off under reduced motion); its corners are concentric with the well's: a 4 px inset, so the well (and the field and button beside it) is
 * the selection's radius + 4 px.
 * One tone step only: the track is the panel itself, the selection one fill,
 * and the keys are plain glyphs, not boxes inside the pill. */
function ModeSwitch({
  mode,
  onMode,
  shape,
  look,
}: {
  mode: Mode
  onMode: (mode: Mode) => void
  shape: 'segment' | 'tabs'
  look: PaletteOptions['look']
}) {
  const modes = [
    ['search', 'Search', '/'],
    ['add', 'Add', '+'],
  ] as const
  const add = mode === 'add'
  const slide = 'transition-transform duration-200 ease-out motion-reduce:transition-none'
  return (
    <div
      role="tablist"
      aria-label="Palette mode"
      className={cn(
        'relative grid grid-cols-2',
        shape === 'segment'
          ? 'shrink-0 gap-1 rounded-[calc(var(--radius-sm)+4px)] border border-input bg-background p-1'
          : 'w-fit gap-4 px-4',
      )}
    >
      {shape === 'segment' ? (
        <span
          aria-hidden="true"
          className={cn(
            'absolute inset-y-1 left-1 w-[calc(50%-0.375rem)] rounded-sm',
            look === 'accent' ? 'bg-primary/15' : 'bg-selected',
            slide,
            add && 'translate-x-[calc(100%+0.25rem)]',
          )}
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            'absolute bottom-0 left-4 h-0.5 w-[calc(50%-1rem-0.5rem)] rounded-full bg-primary',
            slide,
            add && 'translate-x-[calc(100%+1rem)]',
          )}
        />
      )}
      {modes.map(([key, label, keyHint]) => {
        const active = mode === key
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onMode(key)}
            className={cn(
              't-body relative flex items-center justify-center gap-1.5 transition-colors duration-150',
              shape === 'segment' ? 'h-7 rounded-sm px-2.5' : 'h-9 px-1',
              active
                ? shape === 'segment' && look === 'accent'
                  ? 'text-primary'
                  : 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
              shape === 'segment' && !active && 'hover:bg-hover',
            )}
          >
            {label}
            {shape === 'segment' ? (
              <span aria-hidden="true" className="font-mono text-xs opacity-60">
                {keyHint}
              </span>
            ) : (
              <Kbd>{keyHint}</Kbd>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Status words per category for the row menu: the queue and "started" read in the category's own words. */
const statusWord = (status: Status, category: CategoryKey) =>
  status === 'queued'
    ? queueLabel(category)
    : status === 'active'
      ? DOING[category][0].toUpperCase() + DOING[category].slice(1)
      : statusLabel(status)

/** Status at add time: an added row's status is a small menu, so a title you've already finished goes in as
 * Completed without leaving the palette. Live on scratch. */
function RowStatus({ itemId, status, category }: { itemId: string; status: Status; category: CategoryKey }) {
  const update = useMutation(api.items.update)
  return (
    <Select.Root
      value={status}
      onValueChange={(value) =>
        void update({ id: itemId as Id<'items'>, change: { field: 'status', value: value as Status } })
      }
    >
      <Select.Trigger
        aria-label="Status"
        className={cn(
          't-body absolute top-1/2 right-3 flex h-7 -translate-y-1/2 items-center gap-1.5 rounded-md border border-border bg-surface px-2 transition-colors duration-150 hover:border-selected-border hover:bg-hover',
          STATUS_UI[status].text,
        )}
      >
        <Check size={13} aria-hidden="true" />
        <Select.Value>{statusWord(status, category)}</Select.Value>
        <ChevronDown size={13} aria-hidden="true" className="text-muted-foreground" />
      </Select.Trigger>
      <StatusOptions category={category} />
    </Select.Root>
  )
}

function StatusOptions({ category }: { category: CategoryKey }) {
  return (
    <Select.Portal>
      <Select.Content
        position="popper"
        sideOffset={4}
        className="z-50 min-w-[var(--radix-select-trigger-width)] rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
      >
        <Select.Viewport>
          {STATUSES.map((value) => (
            <Select.Item
              key={value}
              value={value}
              className="t-body cursor-default rounded-sm px-2 py-1.5 outline-none data-[highlighted]:bg-hover data-[state=checked]:text-foreground"
            >
              <Select.ItemText>{statusWord(value, category)}</Select.ItemText>
            </Select.Item>
          ))}
        </Select.Viewport>
      </Select.Content>
    </Select.Portal>
  )
}

/** A few recent covers behind the palette, so the backdrop variants have something to cover. */
function Shelf() {
  const { visibleCategories } = useCategoryPreferences()
  const rows = useLibrarySearch('', visibleCategories) ?? []
  const covers = [...rows, ...rows, ...rows].filter((row) => row.coverUrl)
  return (
    <div className="grid grid-cols-4 gap-3 p-4 @3xl:grid-cols-8" aria-hidden="true">
      {covers.map((row, index) => (
        <img
          key={`${row.key}-${index}`}
          src={row.coverUrl ?? undefined}
          alt=""
          className="aspect-[2/3] w-full rounded-md object-cover"
        />
      ))}
    </div>
  )
}

/** C7: one placeholder for a missing cover: a filled tile with the title set in the serif, like a book spine. */
function CoverTile({ url, title }: { url: string; title: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [url])
  const shown = url.startsWith('https://') && !failed
  return (
    <div className="aspect-[2/3] w-full overflow-hidden rounded-md bg-surface-raised">
      {shown ? (
        <img src={url} alt="Cover preview" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <div className="flex h-full flex-col justify-between p-3 text-muted-foreground">
          <p className="t-caption line-clamp-5 break-words text-foreground">{title}</p>
          <span className="t-label flex items-center gap-1.5">
            <ImageIcon size={14} aria-hidden="true" />
            No cover
          </span>
        </div>
      )}
    </div>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="t-label">{label}</span>
      {children}
      {error && (
        <span className="t-body text-destructive" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}

const inputClass =
  't-body h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring'

/** M1–M4, P9: manual entry with a back link, the palette's chips, a cover tile on the left, fields in order of need,
 * and each problem under its own field. Adds to scratch for real. */
function ManualEntry({
  categories,
  category,
  onCategory,
  initialTitle,
  onBack,
  onAdded,
}: {
  categories: CategoryKey[]
  category: CategoryKey
  onCategory: (category: CategoryKey) => void
  initialTitle: string
  onBack: () => void
  onAdded: (category: CategoryKey, itemId: string, title: string, status: Status) => void
}) {
  const add = useAddItem()
  const [title, setTitle] = useState(initialTitle)
  const [status, setStatus] = useState<Status>('queued')
  const [year, setYear] = useState('')
  const [note, setNote] = useState('')
  const [cover, setCover] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ title?: string; year?: string; cover?: string; save?: string }>({})

  const submit = async () => {
    if (busy) return
    const yearValue = year.trim() ? Number(year) : null
    const next = {
      title: title.trim() ? undefined : 'Add a title.',
      year:
        yearValue === null || (Number.isInteger(yearValue) && yearValue >= 1800 && yearValue <= 2100)
          ? undefined
          : 'Year is between 1800 and 2100.',
      cover: !cover.trim() || cover.trim().startsWith('https://') ? undefined : 'Cover URL has to start with https://',
    }
    setErrors(next)
    if (next.title || next.year || next.cover) return
    setBusy(true)
    try {
      const itemId = await add.manual({
        category,
        title: title.trim(),
        year: yearValue,
        status,
        note,
        coverUrl: cover.trim() || null,
      })
      onAdded(category, itemId, title.trim(), status)
    } catch (cause) {
      setErrors({ save: cause instanceof Error ? cause.message : 'Couldn’t add it. Try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          void submit()
        }
      }}
    >
      <div className="flex flex-col gap-2 border-b border-border px-3 pt-3 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className={cn('t-body flex h-7 items-center gap-1 rounded-md px-1.5', quiet)}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Back
          </button>
          <span aria-hidden="true" className="h-4 w-px bg-border" />
          <h2 className="t-body font-medium text-foreground">Add manually</h2>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Category">
          {categories.map((key) => (
            <Chip key={key} selected={key === category} onClick={() => onCategory(key)}>
              {getCategoryLabel(key)}
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-4 @lg:grid-cols-[7.5rem_minmax(0,1fr)]">
          <CoverTile url={cover.trim()} title={title.trim()} />
          <div className="flex min-w-0 flex-col gap-3">
            <Field label="Title" error={errors.title}>
              <input
                className={inputClass}
                value={title}
                autoFocus
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="t-label" id="sg-manual-status">
                  Status
                </span>
                <Select.Root value={status} onValueChange={(value) => setStatus(value as Status)}>
                  <Select.Trigger
                    aria-labelledby="sg-manual-status"
                    className={cn(inputClass, 'flex items-center justify-between gap-2')}
                  >
                    <Select.Value />
                    <Select.Icon>
                      <ChevronDown size={14} aria-hidden="true" />
                    </Select.Icon>
                  </Select.Trigger>
                  <StatusOptions category={category} />
                </Select.Root>
              </div>
              <Field label="Year" error={errors.year}>
                <input
                  className={cn(inputClass, 't-value')}
                  inputMode="numeric"
                  value={year}
                  onChange={(event) => setYear(event.target.value)}
                />
              </Field>
            </div>
          </div>
        </div>
        <Field label="Notes">
          <textarea
            className={cn(inputClass, 'h-24 resize-y py-2')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        <Field label="Cover URL" error={errors.cover}>
          <input
            className={inputClass}
            placeholder="https://"
            value={cover}
            onChange={(event) => setCover(event.target.value)}
          />
        </Field>
        {errors.save && (
          <p className="t-body text-destructive" role="alert">
            {errors.save}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
        <span className="t-label mr-auto">
          <Kbd>{platformModifier()}</Kbd> <Kbd>↵</Kbd> adds
        </span>
        <button type="button" onClick={onBack} className={cn('t-body h-8 rounded-md px-3', quiet)}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="t-body h-8 rounded-md bg-primary px-3 text-primary-foreground transition-colors duration-150 hover:bg-primary/85 disabled:opacity-60"
        >
          {busy ? 'Adding…' : 'Add'}
        </button>
      </div>
    </form>
  )
}

/** The palette pass: the proposed palette inline over a shelf, live against scratch (searches and adds are real). */
export function PaletteVariant({ options }: { options: PaletteOptions }) {
  const { visibleCategories } = useCategoryPreferences()
  const navigate = useNavigate()
  const add = useAddItem()
  const searchProvider = useProviderSearch()
  const [mode, setMode] = useState<Mode>('add')
  const [searchQuery, setSearchQuery] = useState('')
  const [addQuery, setAddQuery] = useState('')
  const [scope, setScope] = useState<CategoryKey[]>([])
  const [pick, setPick] = useState<CategoryKey>('movies')
  const [manual, setManual] = useState(false)
  const [provider, setProvider] = useState<ProviderState>({ status: 'idle', hits: [] })
  const [addError, setAddError] = useState<{ hit: ProviderHit; message: string } | null>(null)
  const [selected, setSelected] = useState(0)
  const [retry, setRetry] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const category = visibleCategories.includes(pick) ? pick : visibleCategories[0]
  const library = useLibrarySearch(searchQuery, scope.length ? scope : visibleCategories, mode === 'search')
  const hits = provider.hits.filter((hit) => hit.category === category)
  const matches = useLibraryMatches(hits)
  const addText = addQuery.trim()
  const preview = mode === 'add' ? options.preview : 'live'

  useEffect(() => {
    if (mode !== 'add' || manual || addText.length < 2 || options.preview !== 'live') {
      setProvider({ status: 'idle', hits: [] })
      return
    }
    let current = true
    setProvider({ status: 'searching', hits: [] })
    const timer = setTimeout(() => {
      searchProvider(category, addText)
        .then((found) => {
          if (current) setProvider({ status: 'done', hits: found })
        })
        .catch(() => {
          if (current) setProvider({ status: 'failed', hits: [] })
        })
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [mode, manual, addText, category, retry, options.preview]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows: PaletteRow[] =
    mode === 'search'
      ? (library ?? [])
      : preview === 'live'
        ? hits.map((hit) => providerRow(hit, matches.get(hitKey(hit))))
        : []
  useEffect(() => setSelected(0), [mode, searchQuery, addText, category])

  const focusInput = () => requestAnimationFrame(() => inputRef.current?.focus())
  const switchMode = (next: Mode) => {
    setMode(next)
    setManual(false)
    focusInput()
  }
  const open = (itemCategory: CategoryKey, itemId: string) => void navigate(`/${itemCategory}/${itemId}`)
  const announce = (itemCategory: CategoryKey, itemId: string, title: string, status: Status) =>
    toast.success(status === 'queued' ? `Added ${title} to your ${QUEUE[itemCategory]}` : `Added ${title}`, {
      action: { label: 'Open', onClick: () => open(itemCategory, itemId) },
    })

  const addHit = async (hit: ProviderHit, thenOpen: boolean) => {
    setAddError(null)
    try {
      const itemId = await add.fromProvider(hit)
      if (options.enter === 'open' || thenOpen) {
        toast.success(`Added ${hit.title}`)
        open(hit.category, itemId)
      } else {
        announce(hit.category, itemId, hit.title, 'queued')
        focusInput()
      }
    } catch (cause) {
      setAddError({ hit, message: cause instanceof Error ? cause.message : 'Couldn’t add it.' })
    }
  }
  const activate = (index: number, shift: boolean) => {
    const row = rows[index]
    if (!row) return
    if (row.itemId) return open(row.category, row.itemId)
    const hit = hits.find((candidate) => hitKey(candidate) === row.key)
    if (hit) void addHit(hit, options.enter === 'stay' && shift)
  }

  // P7: Tab and Shift+Tab move through the categories while the caret stays in the field.
  const cycle = (back: boolean) => {
    if (mode === 'add') {
      const at = visibleCategories.indexOf(category)
      setPick(visibleCategories[(at + (back ? -1 : 1) + visibleCategories.length) % visibleCategories.length])
    } else {
      const order: (CategoryKey | null)[] = [null, ...visibleCategories]
      const at = scope.length === 1 ? order.indexOf(scope[0]) : 0
      const next = order[(at + (back ? -1 : 1) + order.length) % order.length]
      setScope(next ? [next] : [])
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value
    if ((event.key === '/' || event.key === '+') && value === '') {
      event.preventDefault()
      switchMode(event.key === '/' ? 'search' : 'add')
    } else if (event.key === 'Tab') {
      event.preventDefault()
      cycle(event.shiftKey)
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && rows.length) {
      event.preventDefault()
      setSelected((at) => (at + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
    } else if (event.key === 'Enter' && rows[selected]) {
      event.preventDefault()
      activate(selected, event.shiftKey)
    } else if (event.key === 'Escape') {
      event.currentTarget.blur()
    }
  }

  const query = mode === 'add' ? addQuery : searchQuery
  const setQuery = mode === 'add' ? setAddQuery : setSearchQuery
  const current = rows[selected]
  const sep = <span className="text-border">·</span>
  const hint =
    mode === 'search' ? (
      <>
        <Kbd>↵</Kbd> open {sep} <Kbd>Tab</Kbd> category
      </>
    ) : current?.itemId ? (
      <>
        <Kbd>↵</Kbd> open {sep} <Kbd>Tab</Kbd> category
      </>
    ) : options.enter === 'stay' ? (
      <>
        <Kbd>↵</Kbd> add to {QUEUE[category]} {sep} <Kbd>⇧</Kbd>
        <Kbd>↵</Kbd> add &amp; open {sep} <Kbd>Tab</Kbd> category
      </>
    ) : (
      <>
        <Kbd>↵</Kbd> add and open {sep} <Kbd>Tab</Kbd> category
      </>
    )

  const status =
    preview === 'empty' ? (
      <p className="t-body px-4 py-6 text-muted-foreground" role="status">
        Nothing found on {SOURCES[category]}.
      </p>
    ) : preview === 'busy' || provider.status === 'failed' ? (
      <p className="t-body flex flex-wrap items-center gap-2 px-4 py-6 text-muted-foreground" role="alert">
        {SOURCES[category]} is busy. Try again in a few seconds.
        <button
          type="button"
          onClick={() => setRetry((n) => n + 1)}
          className={cn('h-7 rounded-md border border-border px-2.5', quiet)}
        >
          Retry
        </button>
      </p>
    ) : mode === 'add' && addText.length < 2 ? (
      <p className="t-body px-4 py-6 text-muted-foreground">
        Type a title to search {SOURCES[category]}, or add it manually.
      </p>
    ) : provider.status === 'searching' ? (
      <p className="flex justify-center px-4 py-6 text-muted-foreground">
        <LoaderCircle className="animate-spin" size={16} aria-label="Searching" />
      </p>
    ) : mode === 'add' && provider.status === 'done' && rows.length === 0 ? (
      <p className="t-body px-4 py-6 text-muted-foreground" role="status">
        Nothing found on {SOURCES[category]}.
      </p>
    ) : mode === 'search' && searchQuery.trim() && library?.length === 0 ? (
      <p className="t-body px-4 py-6 text-muted-foreground" role="status">
        Nothing in your library matches “{searchQuery.trim()}”.
      </p>
    ) : null

  return (
    <div className="relative h-[42rem] overflow-hidden">
      <Shelf />
      <div
        className={cn(
          'absolute inset-0',
          options.backdrop === 'blur' ? 'bg-background/30 backdrop-blur-sm' : 'bg-background/55 backdrop-blur-2xl',
        )}
      />
      <div
        className="palette-sg absolute inset-x-2 top-[6%] mx-auto flex max-h-[88%] max-w-[40rem] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg"
        style={{ '--palette-cover-width': '44px', '--palette-cover-height': '66px' } as React.CSSProperties}
      >
        {options.switcher === 'tabs' && !manual && (
          <div className="border-b border-border pt-1">
            <ModeSwitch mode={mode} onMode={switchMode} shape="tabs" look={options.look} />
          </div>
        )}
        {manual ? (
          <ManualEntry
            categories={visibleCategories}
            category={category}
            onCategory={setPick}
            initialTitle={addText}
            onBack={() => {
              setManual(false)
              focusInput()
            }}
            onAdded={(itemCategory, itemId, title, chosen) => {
              if (options.enter === 'open') {
                toast.success(`Added ${title}`)
                open(itemCategory, itemId)
              } else {
                announce(itemCategory, itemId, title, chosen)
                setManual(false)
                setAddQuery('')
                focusInput()
              }
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
              {options.switcher === 'segment' && (
                <ModeSwitch mode={mode} onMode={switchMode} shape="segment" look={options.look} />
              )}
              <div className="flex h-10 min-w-[12rem] flex-1 items-center gap-2 rounded-[calc(var(--radius-sm)+4px)] border border-input bg-background px-3 focus-within:border-ring">
                <Search size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={inputRef}
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={onKeyDown}
                  aria-label={mode === 'add' ? 'Search to add' : 'Search your library'}
                  placeholder={
                    mode === 'add' ? `Add to ${getCategoryLabel(category).toLowerCase()}` : 'Search your library'
                  }
                  className="t-body min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
                  autoComplete="off"
                  spellCheck={false}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear"
                    onClick={() => {
                      setQuery('')
                      focusInput()
                    }}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              {mode === 'add' && (
                <button
                  type="button"
                  onClick={() => setManual(true)}
                  className={cn(
                    't-body flex h-10 items-center gap-1 rounded-[calc(var(--radius-sm)+4px)] px-2.5',
                    options.manualButton === 'button'
                      ? 'border border-border bg-surface text-foreground transition-colors duration-150 hover:border-selected-border hover:bg-hover'
                      : quiet,
                  )}
                >
                  <Plus size={14} aria-hidden="true" />
                  Add manually
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1 px-3 pt-2 pb-2" role="group" aria-label="Category">
              {mode === 'search' && (
                <Chip selected={!scope.length} onClick={() => setScope([])}>
                  All
                </Chip>
              )}
              {visibleCategories.map((key) => (
                <Chip
                  key={key}
                  selected={mode === 'add' ? key === category : scope.includes(key)}
                  onClick={() =>
                    mode === 'add'
                      ? setPick(key)
                      : setScope((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]))
                  }
                >
                  {getCategoryLabel(key)}
                </Chip>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-border p-2 [scrollbar-gutter:stable] [scrollbar-width:auto]">
              {mode === 'search' && !searchQuery.trim() && rows.length > 0 && (
                <p className="t-label px-4 pt-3 pb-1">Recently added</p>
              )}
              {status}
              {addError && (
                <p className="t-body flex flex-wrap items-center gap-2 px-4 py-3 text-destructive" role="alert">
                  Couldn’t add {addError.hit.title}.
                  <button
                    type="button"
                    onClick={() => void addHit(addError.hit, false)}
                    className={cn('h-7 rounded-md border border-border px-2.5', quiet)}
                  >
                    Retry
                  </button>
                </p>
              )}
              {!status &&
                rows.map((row, index) => (
                  <div
                    key={row.key}
                    className={cn('relative', mode === 'add' && row.itemId && '[&>.result-item]:pr-40')}
                  >
                    <ResultRow
                      index={index}
                      row={mode === 'add' ? { ...row, status: undefined } : row}
                      selected={index === selected}
                      onClick={() => activate(index, false)}
                      onMouseEnter={() => setSelected(index)}
                    />
                    {mode === 'add' && row.itemId && row.status && (
                      <RowStatus itemId={row.itemId} status={row.status} category={row.category} />
                    )}
                  </div>
                ))}
            </div>
            <div className="t-label hidden flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-4 py-2.5 @md:flex">
              {hint}
              <span className="ml-auto">
                <Kbd>Esc</Kbd> close
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
