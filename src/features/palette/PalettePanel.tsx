import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PenLine } from 'lucide-react'
import { toast } from 'sonner'
import { searchedAt } from '@convex/shared/providers'
import { ResultRow, SearchInput, type ResultItem } from '@/components/saga/ResultRow'
import { RowsSkeleton } from '@/components/saga/RowsSkeleton'
import { Kbd } from '@/components/saga/ShortcutTooltip'
import { Button } from '@/components/ui/button'
import { getCategoryLabel, isCategory, type Category } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { useIsTouch } from '@/lib/useMediaQuery'
import type { PaletteMode } from '@/lib/palette'
import {
  hitKey,
  providerRow,
  searchFailure,
  useProviderResults,
  useProviderSearch,
  type ProviderHit,
} from '@/lib/providerSearch'
import { queueName } from '@/lib/status'
import { CategoryChips } from './CategoryChips'
import { ManualForm } from './ManualForm'
import { ModeSwitch } from './ModeSwitch'
import { RowStatus } from './RowStatus'
import { useAddItem, useLibraryMatches, useLibrarySearch } from './usePaletteData'

const ADD_CATEGORY_KEY = 'saga.palette.addCategory'
function rememberedAddCategory(): string | null {
  try {
    return localStorage.getItem(ADD_CATEGORY_KEY)
  } catch {
    return null
  }
}

const notice = 't-body px-4 py-6 text-muted-foreground'
const retryButton = 'ml-2 align-middle'

/** The palette's contents. Search finds items in the library; Add searches one category's provider or enters an item
 * by hand. Enter adds and stays (the row turns "Added", with a status menu); Shift+Enter adds and opens the item.
 * On desktop the segment switches modes; on phones the bottom bar does. On touch no row is highlighted until you
 * pick one, rows that add show a +, and Enter only closes the keyboard.
 * Mounted fresh each time the palette opens; the styleguide embeds it inline. */
export function PalettePanel({
  mode,
  onMode,
  initialQuery,
  initialCategory,
  onClose,
  active = true,
}: {
  mode: PaletteMode
  onMode: (mode: PaletteMode) => void
  initialQuery: string
  initialCategory?: Category
  onClose: () => void
  /** False once the palette is dismissed (it stays mounted through its exit animation). */
  active?: boolean
}) {
  const { visibleCategories } = useCategoryPreferences()
  const navigate = useNavigate()
  const add = useAddItem()
  const searchProvider = useProviderSearch()
  const touch = useIsTouch()

  const [searchQuery, setSearchQuery] = useState(mode === 'default' ? initialQuery : '')
  const [addQuery, setAddQuery] = useState(mode === 'add' ? initialQuery : '')
  const [scope, setScope] = useState<Category[]>([])
  const [addPick, setAddPick] = useState<Category>(() => {
    const remembered = rememberedAddCategory()
    return initialCategory ?? (isCategory(remembered) ? remembered : 'movies')
  })
  const [manual, setManual] = useState(false)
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
  const addText = addQuery.trim()
  const provider = useProviderResults(searchProvider, category, addText, {
    enabled: mode === 'add' && !manual,
    retry: searchRetry,
  })
  const hits = provider.hits.filter((hit) => hit.category === category)
  const matches = useLibraryMatches(hits)
  const searchText = searchQuery.trim()

  const rows: ResultItem[] =
    mode === 'default' ? (library ?? []) : hits.map((hit) => providerRow(hit, matches.get(hitKey(hit))))
  useEffect(() => setSelectedIndex(0), [mode, searchText, addText, category, provider.status])
  useEffect(() => setAddError(null), [mode, addText, category])

  const focusInput = () => requestAnimationFrame(() => inputRef.current?.focus())
  // On open, and whenever the mode changes (the segment, `/` and `+` in the field, or the phone's bottom bar).
  useEffect(() => {
    setManual(false)
    focusInput()
  }, [mode])
  const chooseCategory = (next: Category) => {
    setAddPick(next)
    try {
      localStorage.setItem(ADD_CATEGORY_KEY, next)
    } catch {
      /* the choice is optional */
    }
  }

  // An add that finishes after the palette was dismissed doesn't pull the user to the new item.
  const open = (itemCategory: Category, itemId: string) => {
    if (!mounted.current || !stillActive.current) return
    onClose()
    void navigate(`/${itemCategory}/${itemId}`)
  }
  const announce = (itemCategory: Category, itemId: string, title: string) =>
    toast.success(`Added ${title} to your ${queueName(itemCategory).toLowerCase()}`, {
      // Open closes the palette first, so its Back entry comes off before the item page goes on.
      action: {
        label: 'Open',
        onClick: () => {
          onClose()
          void navigate(`/${itemCategory}/${itemId}`)
        },
      },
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
    if (mode === 'add') {
      const at = visibleCategories.indexOf(category)
      const next = visibleCategories[(at + step + visibleCategories.length) % visibleCategories.length]
      if (next) chooseCategory(next)
    } else {
      const ring: (Category | null)[] = [null, ...visibleCategories]
      const [only, ...others] = scoped
      const at = only && !others.length ? ring.indexOf(only) : 0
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
      onMode(event.key === '/' ? 'default' : 'add')
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && rows.length) {
      event.preventDefault()
      keyboardNavigation.current = true
      const next = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
      setSelectedIndex(next)
      requestAnimationFrame(() =>
        bodyRef.current?.querySelector(`[data-ri="${next}"]`)?.scrollIntoView({ block: 'nearest' }),
      )
    } else if (event.key === 'Enter' && touch) {
      // No row is highlighted on touch, so Enter (the keyboard's Search or Done) just closes the keyboard.
      event.preventDefault()
      event.currentTarget.blur()
    } else if (event.key === 'Enter' && rows[selectedIndex]) {
      event.preventDefault()
      activate(selectedIndex, event.shiftKey)
    }
  }

  const selected = rows[selectedIndex]
  const source = searchedAt(category)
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
          <div className="flex items-center gap-2 px-3 pt-3">
            <ModeSwitch mode={mode} onMode={onMode} />
            <SearchInput
              inputRef={inputRef}
              value={mode === 'add' ? addQuery : searchQuery}
              onInput={mode === 'add' ? setAddQuery : setSearchQuery}
              label={mode === 'add' ? 'Search to add' : 'Search your library'}
              placeholder={
                mode === 'add' ? `Add to ${getCategoryLabel(category).toLowerCase()}` : 'Search your library'
              }
              enterKeyHint={mode === 'add' ? 'done' : 'search'}
              onKeyDown={onFieldKeyDown}
            />
            {mode === 'add' && (
              <Button
                type="button"
                variant="secondary"
                className="h-10 shrink-0 rounded-[calc(var(--radius-sm)+4px)] px-2.5 max-md:h-touch"
                aria-label="Add manually"
                onClick={() => setManual(true)}
              >
                <PenLine aria-hidden="true" />
                <span className="md:hidden">Manual</span>
                <span className="max-md:hidden">Add manually</span>
              </Button>
            )}
          </div>
          <div className="py-1">
            {mode === 'add' ? (
              <CategoryChips
                mode="single"
                label="Category to add to"
                className="px-3"
                categories={visibleCategories}
                value={[category]}
                onChange={([next]) => next && chooseCategory(next)}
              />
            ) : (
              <CategoryChips
                mode="search"
                label="Search in"
                className="px-3"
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
                  selected={!touch && index === selectedIndex}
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
