import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Kbd, platformModifier } from '@/components/saga/ShortcutTooltip'
import { CommandDialog } from '@/components/ui/command'
import { getCategoryLabel, isCategory, type CategoryKey } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { useCommandPalette, usePaletteShortcuts, type PaletteMode } from '@/lib/palette'
import { CategoryChips } from './CategoryChips'
import { ManualForm } from './ManualForm'
import { ResultRow, SearchInput } from './ResultRow'
import {
  hitKey,
  providerRow,
  useAddItem,
  useLibraryMatches,
  useLibrarySearch,
  useProviderSearch,
  type PaletteRow,
  type ProviderHit,
} from './usePaletteData'
import './palette.css'

const ADD_CATEGORY_KEY = 'saga.palette.addCategory'
function rememberedAddCategory(): string | null {
  try {
    return localStorage.getItem(ADD_CATEGORY_KEY)
  } catch {
    return null
  }
}

type ProviderSearch = { status: 'idle' | 'searching' | 'done' | 'failed'; hits: ProviderHit[]; error?: string }

/** The command palette. Search: find items in the library. Add: search one category's provider, or enter an item by hand.
 * Only visible categories are offered. Opening an added result goes to its page. */
export function Palette() {
  usePaletteShortcuts()
  const { isOpen, initialMode, initialQuery, initialRevision, initialAddCategory, closeCmdK, restoreFocus } =
    useCommandPalette()
  const { visibleCategories } = useCategoryPreferences()
  const navigate = useNavigate()
  const add = useAddItem()
  const searchProvider = useProviderSearch()

  const [mode, setMode] = useState<PaletteMode>('default')
  const [searchQuery, setSearchQuery] = useState('')
  const [addQuery, setAddQuery] = useState('')
  const [searchCategories, setSearchCategories] = useState<CategoryKey[]>([])
  const [addPick, setAddPick] = useState<CategoryKey>('movies')
  const [manual, setManual] = useState(false)
  const [provider, setProvider] = useState<ProviderSearch>({ status: 'idle', hits: [] })
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<{ hit: ProviderHit; message: string } | null>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [searchRetry, setSearchRetry] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const keyboardNavigation = useRef(false)
  const stillOpen = useRef(isOpen)
  stillOpen.current = isOpen

  const addCategory = visibleCategories.includes(addPick) ? addPick : visibleCategories[0]
  const scopedCategories = searchCategories.filter((category) => visibleCategories.includes(category))
  const library = useLibrarySearch(
    searchQuery,
    scopedCategories.length ? scopedCategories : visibleCategories,
    isOpen && mode === 'default',
  )
  const providerHits = provider.hits.filter((hit) => hit.category === addCategory)
  const matches = useLibraryMatches(providerHits)

  // A fresh open resets the palette to the requested mode, query and Add category.
  useEffect(() => {
    if (!isOpen) return
    const remembered = rememberedAddCategory()
    setMode(initialMode)
    setSearchQuery(initialMode === 'default' ? initialQuery : '')
    setAddQuery(initialMode === 'add' ? initialQuery : '')
    setSearchCategories([])
    setAddPick(initialAddCategory ?? (isCategory(remembered) ? remembered : 'movies'))
    setManual(false)
    setAddError(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [isOpen, initialMode, initialQuery, initialRevision, initialAddCategory])

  // Provider search: two characters or more, debounced; a newer query or category discards older results.
  const addText = addQuery.trim()
  useEffect(() => {
    if (!isOpen || mode !== 'add' || manual || addText.length < 2) {
      setProvider({ status: 'idle', hits: [] })
      return
    }
    let current = true
    setProvider({ status: 'searching', hits: [] })
    const timer = setTimeout(() => {
      searchProvider(addCategory, addText)
        .then((hits) => {
          if (current) {
            setProvider({ status: 'done', hits })
            setSelectedIndex(0)
          }
        })
        .catch((cause: unknown) => {
          if (current)
            setProvider({ status: 'failed', hits: [], error: cause instanceof Error ? cause.message : 'Search failed' })
        })
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [isOpen, mode, manual, addText, addCategory, searchRetry]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows: PaletteRow[] =
    mode === 'default' ? (library ?? []) : providerHits.map((hit) => providerRow(hit, matches.get(hitKey(hit))))
  useEffect(() => {
    setSelectedIndex(0)
  }, [mode, searchQuery])

  // An add that finishes after the palette was dismissed doesn't pull the user to the new item.
  const open = (category: CategoryKey, itemId: string) => {
    if (!stillOpen.current) return
    closeCmdK()
    void navigate(`/${category}/${itemId}`)
  }
  const addHit = async (hit: ProviderHit) => {
    if (adding) return
    setAdding(true)
    setAddError(null)
    try {
      const itemId = await add.fromProvider(hit)
      toast.success(`Added ${hit.title}`)
      open(hit.category, itemId)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not add item'
      setAddError({ hit, message })
      toast.error(message)
    } finally {
      setAdding(false)
    }
  }
  const activate = (index: number) => {
    const row = rows[index]
    if (!row) return
    if (row.itemId) {
      open(row.category, row.itemId)
      return
    }
    const hit = providerHits.find((candidate) => hitKey(candidate) === row.key)
    if (hit) void addHit(hit)
  }
  const chooseAddCategory = (category: CategoryKey) => {
    setAddPick(category)
    try {
      localStorage.setItem(ADD_CATEGORY_KEY, category)
    } catch {
      /* the choice is optional */
    }
  }
  const switchMode = (next: PaletteMode) => {
    setMode(next)
    setManual(false)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return
    if (event.key === 'Escape') {
      event.preventDefault()
      closeCmdK()
      return
    }
    const target = event.target as HTMLElement
    if (manual || target.closest('button, a, select, textarea, [contenteditable="true"]')) return
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && rows.length) {
      event.preventDefault()
      keyboardNavigation.current = true
      const next = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
      setSelectedIndex(next)
      requestAnimationFrame(() =>
        bodyRef.current?.querySelector(`[data-ri="${next}"]`)?.scrollIntoView({ block: 'nearest' }),
      )
    } else if (event.key === 'Enter' && rows[selectedIndex]) {
      event.preventDefault()
      activate(selectedIndex)
    }
  }
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    const next: PaletteMode =
      event.key === 'Home' ? 'default' : event.key === 'End' ? 'add' : mode === 'add' ? 'default' : 'add'
    switchMode(next)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next === 'add' ? 1 : 0]?.focus()
  }

  const selected = rows[selectedIndex]
  const modifier = platformModifier()
  const addIdle = mode === 'add' && !manual && addText === '' && !addError
  const footerHint =
    mode === 'add' ? (
      manual ? (
        <>
          <Kbd>{modifier}</Kbd>
          <Kbd>↵</Kbd> add item
        </>
      ) : addText.length < 2 ? (
        'Enter at least 2 title characters'
      ) : provider.status === 'searching' ? (
        'Searching providers…'
      ) : rows.length ? (
        <>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> navigate · <Kbd>↵</Kbd> add
        </>
      ) : (
        'No provider matches yet'
      )
    ) : rows.length ? (
      <>
        <Kbd>↑</Kbd>
        <Kbd>↓</Kbd> navigate · <Kbd>↵</Kbd> open
      </>
    ) : (
      'Search titles across your library'
    )

  return (
    <CommandDialog
      open={isOpen}
      className="palette-dialog-box"
      onOpenChange={(next) => {
        if (!next) closeCmdK()
      }}
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        inputRef.current?.focus()
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        restoreFocus()
      }}
    >
      <div
        onKeyDown={onKeyDown}
        onPointerMoveCapture={() => {
          keyboardNavigation.current = false
        }}
      >
        <div className="sr-only" role="status" aria-label="Selected result" aria-live="polite" aria-atomic="true">
          {selected
            ? `Selected result: ${selected.title}, ${getCategoryLabel(selected.category)}${selected.year ? `, ${selected.year}` : ''}`
            : ''}
        </div>
        <div role="tablist" aria-label="Palette mode" className="palette-mode-switch" onKeyDown={onTabKeyDown}>
          <button
            id="palette-tab-search"
            type="button"
            role="tab"
            aria-controls="palette-panel-search"
            aria-selected={mode === 'default'}
            tabIndex={mode === 'default' ? 0 : -1}
            onClick={() => switchMode('default')}
          >
            Search
          </button>
          <button
            id="palette-tab-add"
            type="button"
            role="tab"
            aria-controls="palette-panel-add"
            aria-selected={mode === 'add'}
            tabIndex={mode === 'add' ? 0 : -1}
            onClick={() => switchMode('add')}
          >
            Add
          </button>
        </div>

        {mode === 'add' && manual ? (
          <>
            <button type="button" className="manual-back" onClick={() => setManual(false)}>
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to quick add</span>
            </button>
            <div id="palette-panel-add" role="tabpanel" aria-labelledby="palette-tab-add" className="manual-form-panel">
              <ManualForm
                categories={visibleCategories}
                initialCategory={addCategory}
                initialTitle={addText}
                onCategoryChange={chooseAddCategory}
                onCancel={() => setManual(false)}
                onEscape={closeCmdK}
                onSubmit={async (draft) => {
                  const itemId = await add.manual(draft)
                  toast.success(`Added ${draft.title}`)
                  open(draft.category, itemId)
                }}
              />
            </div>
          </>
        ) : (
          <>
            <div className="palette-query-row">
              <SearchInput
                inputRef={inputRef}
                value={mode === 'add' ? addQuery : searchQuery}
                onInput={mode === 'add' ? setAddQuery : setSearchQuery}
                placeholder={
                  mode === 'add'
                    ? `Search ${getCategoryLabel(addCategory).toLowerCase()} by title…`
                    : 'Search your library…'
                }
              />
              {mode === 'add' && (
                <button type="button" className="add-manually" onClick={() => setManual(true)}>
                  ＋ <span>Add manually</span>
                </button>
              )}
            </div>
            {mode === 'add' ? (
              <CategoryChips
                mode="provider"
                categories={visibleCategories}
                value={[addCategory]}
                onChange={([next]) => {
                  if (next) chooseAddCategory(next)
                }}
              />
            ) : (
              <CategoryChips
                mode="search"
                categories={visibleCategories}
                value={scopedCategories}
                onChange={setSearchCategories}
              />
            )}
            <div
              id={mode === 'default' ? 'palette-panel-search' : 'palette-panel-add'}
              role="tabpanel"
              aria-labelledby={mode === 'default' ? 'palette-tab-search' : 'palette-tab-add'}
              className="palette-body"
              ref={bodyRef}
              hidden={addIdle}
            >
              {mode === 'add' && provider.status === 'searching' && (
                <div className="palette-spinner-row">
                  <LoaderCircle className="palette-spinner-icon" size={16} aria-hidden="true" />
                </div>
              )}
              {mode === 'add' && addError && (
                <div className="palette-error-row" role="alert">
                  <span>Could not add item: {addError.message}</span>{' '}
                  <button type="button" onClick={() => void addHit(addError.hit)}>
                    Retry
                  </button>
                </div>
              )}
              {mode === 'add' && provider.status === 'failed' && (
                <div className="palette-error-row" role="alert">
                  <span>Search failed: {provider.error}</span>{' '}
                  <button type="button" onClick={() => setSearchRetry((count) => count + 1)}>
                    Retry
                  </button>
                </div>
              )}
              {mode === 'add' && provider.status === 'done' && rows.length === 0 && (
                <div className="palette-empty-state" role="status">
                  No matches found. Try another search or switch to Manual entry.
                </div>
              )}
              {mode === 'default' && searchQuery.trim() && library?.length === 0 && (
                <div className="palette-empty">
                  <p>No matches</p>
                  <p className="palette-empty-hint">Nothing in your library matching “{searchQuery}”.</p>
                </div>
              )}
              {rows.map((row, index) => (
                <ResultRow
                  key={row.key}
                  index={index}
                  row={row}
                  selected={index === selectedIndex}
                  showAdded={mode === 'add'}
                  onClick={() => activate(index)}
                  onMouseEnter={() => {
                    if (!keyboardNavigation.current) setSelectedIndex(index)
                  }}
                />
              ))}
            </div>
          </>
        )}

        <div className="palette-dialog-footer">
          <span className="kbd-row">{footerHint}</span>
          <span className="kbd-row">
            <Kbd>Esc</Kbd> close palette
          </span>
        </div>
      </div>
    </CommandDialog>
  )
}
