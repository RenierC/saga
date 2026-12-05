import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { RowsSkeleton } from '@/components/saga/RowsSkeleton'
import { Kbd } from '@/components/saga/ShortcutTooltip'
import { Button } from '@/components/ui/button'
import { getCategoryLabel, isCategory, type CategoryKey } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import type { PaletteMode } from '@/lib/palette'
import { queueName } from '@/lib/status'
import { CategoryChips } from './CategoryChips'
import { ManualForm } from './ManualForm'
import { ModeSwitch } from './ModeSwitch'
import { ResultRow, SearchInput } from './ResultRow'
import { RowStatus } from './RowStatus'
import {
  hitKey,
  providerRow,
  searchFailure,
  SOURCE_NAMES,
  useAddItem,
  useLibraryMatches,
  useLibrarySearch,
  useProviderSearch,
  type PaletteRow,
  type ProviderHit,
} from './usePaletteData'

const ADD_CATEGORY_KEY = 'saga.palette.addCategory'
function rememberedAddCategory(): string | null {
  try {
    return localStorage.getItem(ADD_CATEGORY_KEY)
  } catch {
    return null
  }
}

type ProviderSearch = { status: 'idle' | 'searching' | 'done' | 'failed'; hits: ProviderHit[]; error?: string }

const notice = 't-body px-4 py-6 text-muted-foreground'
const retryButton = 'ml-2 align-middle'

/** The palette's contents. Search finds items in the library; Add searches one category's provider or enters an item
 * by hand. Enter adds and stays (the row turns "Added", with a status menu); Shift+Enter adds and opens the item.
 * Mounted fresh each time the palette opens; the styleguide embeds it inline. */
export function PalettePanel({
  initialMode,
  initialQuery,
  initialCategory,
  onClose,
  switcher = 'segment',
  active = true,
}: {
  initialMode: PaletteMode
  initialQuery: string
  initialCategory?: CategoryKey
  onClose: () => void
  switcher?: 'segment' | 'tabs'
  /** False once the palette is dismissed (it stays mounted through its exit animation). */
  active?: boolean
}) {
  const { visibleCategories } = useCategoryPreferences()
  const navigate = useNavigate()
  const add = useAddItem()
  const searchProvider = useProviderSearch()

  const [mode, setMode] = useState<PaletteMode>(initialMode)
  const [searchQuery, setSearchQuery] = useState(initialMode === 'default' ? initialQuery : '')
  const [addQuery, setAddQuery] = useState(initialMode === 'add' ? initialQuery : '')
  const [scope, setScope] = useState<CategoryKey[]>([])
  const [addPick, setAddPick] = useState<CategoryKey>(() => {
    const remembered = rememberedAddCategory()
    return initialCategory ?? (isCategory(remembered) ? remembered : 'movies')
  })
  const [manual, setManual] = useState(false)
  const [provider, setProvider] = useState<ProviderSearch>({ status: 'idle', hits: [] })
  const [addError, setAddError] = useState<{ hit: ProviderHit; thenOpen: boolean } | null>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [searchRetry, setSearchRetry] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const keyboardNavigation = useRef(false)
  const adding = useRef(new Set<string>())
  const mounted = useRef(true)
  const stillActive = useRef(active)
  stillActive.current = active
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const category = visibleCategories.includes(addPick) ? addPick : visibleCategories[0]
  const scoped = scope.filter((key) => visibleCategories.includes(key))
  const library = useLibrarySearch(searchQuery, scoped.length ? scoped : visibleCategories, mode === 'default')
  const hits = provider.hits.filter((hit) => hit.category === category)
  const matches = useLibraryMatches(hits)
  const addText = addQuery.trim()
  const searchText = searchQuery.trim()

  // Provider search: two characters or more, debounced; a newer query or category discards older results.
  useEffect(() => {
    if (mode !== 'add' || manual || addText.length < 2) {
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
        .catch((cause: unknown) => {
          if (current)
            setProvider({ status: 'failed', hits: [], error: cause instanceof Error ? cause.message : undefined })
        })
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [mode, manual, addText, category, searchRetry]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows: PaletteRow[] =
    mode === 'default' ? (library ?? []) : hits.map((hit) => providerRow(hit, matches.get(hitKey(hit))))
  useEffect(() => setSelectedIndex(0), [mode, searchText, addText, category, provider.status])
  useEffect(() => setAddError(null), [mode, addText, category])

  const focusInput = () => requestAnimationFrame(() => inputRef.current?.focus())
  useEffect(() => {
    focusInput()
  }, [])
  const switchMode = (next: PaletteMode) => {
    setMode(next)
    setManual(false)
    focusInput()
  }
  const chooseCategory = (next: CategoryKey) => {
    setAddPick(next)
    try {
      localStorage.setItem(ADD_CATEGORY_KEY, next)
    } catch {
      /* the choice is optional */
    }
  }

  // An add that finishes after the palette was dismissed doesn't pull the user to the new item.
  const open = (itemCategory: CategoryKey, itemId: string) => {
    if (!mounted.current || !stillActive.current) return
    onClose()
    void navigate(`/${itemCategory}/${itemId}`)
  }
  const announce = (itemCategory: CategoryKey, itemId: string, title: string) =>
    toast.success(`Added ${title} to your ${queueName(itemCategory).toLowerCase()}`, {
      action: { label: 'Open', onClick: () => void navigate(`/${itemCategory}/${itemId}`) },
    })
  const addHit = async (hit: ProviderHit, thenOpen: boolean) => {
    const key = hitKey(hit)
    if (adding.current.has(key)) return
    adding.current.add(key)
    setAddError(null)
    try {
      const itemId = await add.fromProvider(hit)
      if (thenOpen) {
        toast.success(`Added ${hit.title}`)
        open(hit.category, itemId)
      } else {
        announce(hit.category, itemId, hit.title)
        if (mounted.current) focusInput()
      }
    } catch {
      if (mounted.current) setAddError({ hit, thenOpen })
    } finally {
      adding.current.delete(key)
    }
  }
  const activate = (index: number, thenOpen: boolean) => {
    const row = rows[index]
    if (!row) return
    if (row.itemId) return open(row.category, row.itemId)
    const hit = hits.find((candidate) => hitKey(candidate) === row.key)
    if (hit) void addHit(hit, thenOpen)
  }

  // Tab / Shift+Tab step the category (Add) or the scope (Search: All, then each category).
  const cycleCategory = (step: 1 | -1) => {
    if (!visibleCategories.length) return
    if (mode === 'add') {
      const at = visibleCategories.indexOf(category)
      chooseCategory(visibleCategories[(at + step + visibleCategories.length) % visibleCategories.length])
    } else {
      const ring: (CategoryKey | null)[] = [null, ...visibleCategories]
      const at = scoped.length === 1 ? ring.indexOf(scoped[0]) : 0
      const next = ring[(at + step + ring.length) % ring.length]
      setScope(next ? [next] : [])
    }
  }

  // Focus stays in the field for as long as the palette is open: Tab cycles categories and the arrows always move
  // through the results. Not a WCAG 2.1.2 keyboard trap: the palette is a modal and Escape (the dialog's) closes it.
  const onFieldKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      cycleCategory(event.shiftKey ? -1 : 1)
    } else if ((event.key === '/' || event.key === '+') && event.currentTarget.value === '') {
      event.preventDefault()
      switchMode(event.key === '/' ? 'default' : 'add')
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && rows.length) {
      event.preventDefault()
      keyboardNavigation.current = true
      const next = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
      setSelectedIndex(next)
      requestAnimationFrame(() =>
        bodyRef.current?.querySelector(`[data-ri="${next}"]`)?.scrollIntoView({ block: 'nearest' }),
      )
    } else if (event.key === 'Enter' && rows[selectedIndex]) {
      event.preventDefault()
      activate(selectedIndex, event.shiftKey)
    }
  }

  const selected = rows[selectedIndex]
  const source = SOURCE_NAMES[category]
  const sep = <span className="text-border">·</span>
  const hint =
    mode === 'add' && !selected?.itemId ? (
      <>
        <Kbd>↵</Kbd> add to {queueName(category).toLowerCase()} {sep} <Kbd>⇧</Kbd>
        <Kbd>↵</Kbd> add &amp; open
      </>
    ) : (
      <>
        <Kbd>↵</Kbd> open
      </>
    )

  const skeletons = <RowsSkeleton className="p-2" />
  let status: React.ReactNode = null
  if (mode === 'add') {
    if (provider.status === 'failed')
      status = (
        <p className={notice} role="alert">
          {searchFailure(category, provider.error)}
          <Button size="sm" variant="secondary" className={retryButton} onClick={() => setSearchRetry((n) => n + 1)}>
            Retry
          </Button>
        </p>
      )
    else if (addText.length < 2) status = <p className={notice}>Type a title to search {source}, or add it manually.</p>
    else if (provider.status === 'searching') status = skeletons
    else if (provider.status === 'done' && rows.length === 0)
      status = (
        <p className={notice} role="status">
          Nothing found on {source}.
        </p>
      )
  } else if (library === undefined) status = skeletons
  else if (searchText && library.length === 0)
    status = (
      <p className={notice} role="status">
        Nothing in your library matches “{searchText}”.
      </p>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {selected
          ? `${selected.title}, ${getCategoryLabel(selected.category)}${selected.year ? `, ${selected.year}` : ''}`
          : ''}
      </div>
      {switcher === 'tabs' && !manual && (
        <div className="border-b border-border pt-1">
          <ModeSwitch mode={mode} onMode={switchMode} shape="tabs" />
        </div>
      )}
      {manual ? (
        <ManualForm
          categories={visibleCategories}
          category={category}
          onCategory={chooseCategory}
          initialTitle={addText}
          onBack={() => {
            setManual(false)
            focusInput()
          }}
          onAdded={(itemCategory, itemId, title) => {
            announce(itemCategory, itemId, title)
            setManual(false)
            setAddQuery('')
            focusInput()
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
            {switcher === 'segment' && <ModeSwitch mode={mode} onMode={switchMode} />}
            <Button
              type="button"
              variant="quiet"
              size="icon"
              aria-label="Close"
              className="ml-auto md:hidden"
              onClick={onClose}
            >
              <X aria-hidden="true" />
            </Button>
            <SearchInput
              inputRef={inputRef}
              value={mode === 'add' ? addQuery : searchQuery}
              onInput={mode === 'add' ? setAddQuery : setSearchQuery}
              label={mode === 'add' ? 'Search to add' : 'Search your library'}
              placeholder={
                mode === 'add' ? `Add to ${getCategoryLabel(category).toLowerCase()}` : 'Search your library'
              }
              onKeyDown={onFieldKeyDown}
            />
            {mode === 'add' && (
              <Button
                type="button"
                variant="secondary"
                className="h-10 rounded-[calc(var(--radius-sm)+4px)] px-2.5 max-md:h-touch"
                onClick={() => setManual(true)}
              >
                <Plus aria-hidden="true" />
                Add manually
              </Button>
            )}
          </div>
          <div className="px-3 pt-2 pb-2">
            {mode === 'add' ? (
              <CategoryChips
                mode="single"
                label="Category to add to"
                categories={visibleCategories}
                value={[category]}
                onChange={([next]) => next && chooseCategory(next)}
              />
            ) : (
              <CategoryChips
                mode="search"
                label="Search in"
                categories={visibleCategories}
                value={scoped}
                onChange={setScope}
              />
            )}
          </div>
          <div
            ref={bodyRef}
            className="min-h-0 flex-1 overflow-y-auto border-t border-border p-2 [scrollbar-gutter:stable] [scrollbar-width:auto]"
            onPointerMoveCapture={() => {
              keyboardNavigation.current = false
            }}
          >
            {mode === 'default' && !searchText && rows.length > 0 && (
              <p className="t-label px-2 pt-1 pb-1">Recently added</p>
            )}
            {status}
            {addError && (
              <p className="t-body px-4 py-3 text-destructive" role="alert">
                Couldn’t add {addError.hit.title}.
                <Button
                  size="sm"
                  variant="secondary"
                  className={retryButton}
                  onClick={() => void addHit(addError.hit, addError.thenOpen)}
                >
                  Retry
                </Button>
              </p>
            )}
            {!status &&
              rows.map((row, index) => (
                <ResultRow
                  key={row.key}
                  index={index}
                  row={row}
                  selected={index === selectedIndex}
                  inAdd={mode === 'add'}
                  trailing={
                    mode === 'add' && row.itemId && row.status ? (
                      <RowStatus itemId={row.itemId} status={row.status} category={row.category} />
                    ) : undefined
                  }
                  onClick={() => activate(index, false)}
                  onMouseEnter={() => {
                    if (!keyboardNavigation.current) setSelectedIndex(index)
                  }}
                />
              ))}
          </div>
          <div className="t-label flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-4 py-2.5 max-md:hidden">
            {rows.length > 0 && !status && hint}
            <span className="ml-auto">
              <Kbd>Esc</Kbd> close
            </span>
          </div>
        </>
      )}
    </div>
  )
}
