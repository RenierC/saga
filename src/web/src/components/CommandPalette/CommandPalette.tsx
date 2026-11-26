/**
 * CommandPalette — persistent Search and Add surfaces in one dialog.
 * Search scopes library results; Add searches one selected provider category
 * or keeps a separate manual-entry draft.
 *
 * Side effects:
 *   - portal-mounted overlay; backdrop click + Escape dismiss
 *   - ⌘K / `/` opens Search; `+` opens Add (see useCommandPalette)
 *   - selected library items open in focus mode
 *   - resolver result selection creates with provider identity and retry token
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { detailPath } from '@/lib/utils'
import type { ResolveResponse } from '@/lib/sagaApi'
import { useCommandPalette } from './useCommandPalette'
import { useAllItems, useSearch, useCreateItem } from '@/lib/queryhooks'
import { useHub } from '@/lib/HubContext'
import type { Mode, PickedItem, ResolverHit, CategoryKey } from './primitives'
import { getCategoryLabel, PRIMARY_CATEGORIES } from '@/lib/categories'
import { useSagaApi } from '@/lib/libraryRuntime'
import { buildBody, selectRecentLibraryItems, type RecentLibraryItem } from './data'
import { buildLibraryLookup, findLibraryMatch } from './libraryMatch'
import {
  EmptyHint,
  InputRow,
  ResultRow,
} from './primitives-ui'
import { PickedForm, type PickedFormProps } from './PickedForm'
import { CategoryChips } from './CategoryChips'
import { ArrowLeft } from 'lucide-react'
import { Kbd, platformModifier } from '@/components/ui/shortcut-tooltip'
import {
  CommandDialog,
} from '@/components/ui/command'

function readRememberedAddCategory(): CategoryKey {
  try {
    const saved = localStorage.getItem('saga.palette.addCategory')
    return PRIMARY_CATEGORIES.some(category => category.key === saved) ? saved as CategoryKey : 'movies'
  } catch { return 'movies' }
}

export type PaletteHooks = {
  useNavigate: typeof useNavigate
  useAllItems: (categories?: CategoryKey[]) => { data?: RecentLibraryItem[] }
  useSearch: (query: string, category?: CategoryKey, categories?: CategoryKey[]) => { data?: ResolverHit[] }
  useCreateItem: () => { mutateAsync: (payload: import('@/lib/sagaApi').CreateItemRequest & { submissionToken: string }) => Promise<{ item: { id: string } }> }
  useSagaApi: () => Pick<ReturnType<typeof useSagaApi>, 'resolveExternal'>
}

const legacyHooks: PaletteHooks = { useNavigate, useAllItems, useSearch, useCreateItem, useSagaApi }

export function CommandPalette() {
  return <CommandPaletteView hooks={legacyHooks} Form={PickedForm} />
}

export function CommandPaletteView({ hooks, Form, findMatch = findLibraryMatch, allowedCategories }: { hooks: PaletteHooks; Form: React.ComponentType<PickedFormProps>; findMatch?: typeof findLibraryMatch; allowedCategories?: CategoryKey[] }) {
  const visibleCategories = useMemo(() => allowedCategories ?? PRIMARY_CATEGORIES.map(category => category.key), [allowedCategories])
  const visibleSet = useMemo(() => new Set(visibleCategories), [visibleCategories])
  const firstVisible = visibleCategories[0] ?? 'movies'
  const { isOpen, initialMode, initialQuery, initialRevision, initialAddCategory, closeCmdK, restoreFocus } = useCommandPalette()
  const navigate = hooks.useNavigate()
  const api = hooks.useSagaApi()
  const location = useLocation()
  const { setSelectedItemId, setDetailLayout } = useHub()
  const createItem = hooks.useCreateItem()
  type QuickOperation = {
    token: string
    payload: import('@/lib/sagaApi').CreateItemRequest & { submissionToken: string }
    create: typeof createItem
  }

  // ─── State ──────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState('')
  const [addQuery, setAddQuery] = useState('')
  const [mode, setMode] = useState<Mode>(initialMode === 'add' ? 'add' : 'default')
  const [resolverHits, setResolverHits] = useState<ResolverHit[]>([])
  const [picked, setPicked] = useState<PickedItem | null>(null)
  const [manual, setManual] = useState(false)
  const [manualStarted, setManualStarted] = useState(false)
  const [resolverOutcomes, setResolverOutcomes] = useState<Array<{ category: string; status: 'success' | 'unavailable'; message?: string }>>([])
  const [quickError, setQuickError] = useState<{ key: string; message: string } | null>(null)
  const quickOperationRef = useRef(new Map<string, QuickOperation>())
  const quickBusyRef = useRef(new Set<QuickOperation>())
  const openGenerationRef = useRef(0)
  const paletteWasOpenRef = useRef(false)
  const [pendingCategories, setPendingCategories] = useState<CategoryKey[]>(() => {
    try {
      const saved = localStorage.getItem('saga.palette.addCategory')
      return PRIMARY_CATEGORIES.some(category => category.key === saved) && visibleSet.has(saved as CategoryKey) ? [saved as CategoryKey] : [firstVisible]
    } catch { return [firstVisible] }
  })
  const [searchCategories, setSearchCategories] = useState<CategoryKey[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [resolverError, setResolverError] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const keyboardNavigationRef = useRef(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // ─── Library cache for "in your library" matching ───────────────
  const allItems = hooks.useAllItems(allowedCategories ? visibleCategories : undefined)
  const visibleItems = useMemo(() => (allItems.data ?? []).filter(item => visibleSet.has(item.category as CategoryKey)), [allItems.data, visibleSet])
  const libraryLookup = useMemo(
    () => buildLibraryLookup(visibleItems),
    [visibleItems],
  )

  // ─── Sync props → state when the dialog opens ───────────────────
  useEffect(() => {
    if (isOpen) {
      const freshOpen = !paletteWasOpenRef.current
      paletteWasOpenRef.current = true
      setMode(initialMode === 'add' ? 'add' : 'default')
      if (freshOpen) {
        openGenerationRef.current += 1
        quickOperationRef.current.clear()
        quickBusyRef.current.clear()
        setQuickError(null)
        setManual(false)
        setManualStarted(false)
        setResolverOutcomes([])
        setResolverError(null)
        setIsSearching(false)
        setSearchQuery(initialMode === 'add' ? '' : initialQuery)
        setAddQuery(initialMode === 'add' && initialQuery.startsWith('+') ? initialQuery.slice(1).trimStart() : '')
        setResolverHits([])
        const remembered = initialAddCategory ?? readRememberedAddCategory()
        setPendingCategories([visibleSet.has(remembered) ? remembered : firstVisible])
        setSearchCategories([])
        setPicked(null)
      } else {
        setManual(false)
        setPicked(null)
      }
      requestAnimationFrame(() => inputRef.current?.focus())
    } else {
      paletteWasOpenRef.current = false
      openGenerationRef.current += 1
    }
  }, [isOpen, initialMode, initialQuery, initialRevision, initialAddCategory])

  useEffect(() => {
    setPendingCategories(current => {
      const retained = current.filter(category => visibleSet.has(category))
      return retained.length ? retained : [firstVisible]
    })
    setSearchCategories(current => current.filter(category => visibleSet.has(category)))
    setResolverHits(current => current.filter(hit => visibleSet.has(hit.category as CategoryKey)))
    setPicked(current => current && !visibleSet.has(current.category as CategoryKey) ? null : current)
  }, [visibleSet, firstVisible])

  const rest = mode === 'add' ? addQuery : searchQuery
  const visible = rest

  // Search is an explicit shell mode; library search state is independent of Add.
  const libraryQuery = mode === 'default' ? searchQuery : ''
  const retainedSearchCategories = searchCategories.filter(category => visibleSet.has(category))
  const effectiveSearchCategories = allowedCategories
    ? (retainedSearchCategories.length ? retainedSearchCategories : visibleCategories)
    : (searchCategories.length ? searchCategories : undefined)
  const search = hooks.useSearch(libraryQuery, undefined, effectiveSearchCategories)

  // ─── Resolver search (add mode) ────────────────────────────────
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    const ac = new AbortController()
    abortRef.current?.abort()
    abortRef.current = ac
    const resetSearch = () => {
      setResolverHits([])
      setResolverOutcomes([])
      setResolverError(null)
      setIsSearching(false)
    }
    if (!isOpen || mode !== 'add') {
      resetSearch()
      return () => ac.abort()
    }
    const qWithoutScope = addQuery.trim()
    if (qWithoutScope.trim().length < 2 || pendingCategories.length !== 1 || manual) {
      resetSearch()
      return () => ac.abort()
    }

    setResolverHits([])
    setResolverOutcomes([])
    setResolverError(null)
    debounceRef.current = setTimeout(async () => {
      if (ac.signal.aborted) return
      setIsSearching(true)
      try {
        const cats = pendingCategories
        const requested = cats.length
          ? await Promise.all(cats.map(async category => {
              try {
                const result = await api.resolveExternal({ q: qWithoutScope, category }, ac.signal)
                return { result, outcomes: result.outcomes ?? [] }
              } catch (error) {
                if (ac.signal.aborted) throw error
                return { result: null, outcomes: [{ category, status: 'unavailable' as const, message: error instanceof Error ? error.message : 'Search unavailable' }] }
              }
            }))
          : [{ result: await api.resolveExternal({ q: qWithoutScope }, ac.signal), outcomes: [] as ResolveResponse['outcomes'] }]
        if (ac.signal.aborted) return
        const allHits: ResolverHit[] = requested.flatMap(r => r.result?.results ?? []).filter(h => visibleSet.has(h.category as CategoryKey)).map(h => ({
          id: `${h.source || 'unknown'}:${h.externalId || h.title}`,
          category: h.category,
          title: h.title,
          year: h.year ?? null,
          coverImage: h.coverImage ?? null,
          subtitle: h.subtitle ?? null,
          source: h.source,
          externalId: h.externalId ?? null,
          canonicalUrl: h.canonicalUrl ?? null,
          resolveTo: h.category,
        }))
        const outcomes = requested.flatMap(r => r.result?.outcomes?.length ? r.result.outcomes : r.outcomes ?? [])
        setResolverHits(allHits)
        setResolverOutcomes(outcomes as Array<{ category: string; status: 'success' | 'unavailable'; message?: string }>)
        setResolverError(null)
        setSelectedIndex(0)
      } catch (err) {
        if (ac.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return
        setResolverHits([])
        setResolverOutcomes([])
        setResolverError(err instanceof Error ? err.message : 'Search failed')
      } finally {
        if (!ac.signal.aborted) setIsSearching(false)
      }
    }, 200)
    return () => {
      clearTimeout(debounceRef.current!)
      ac.abort()
    }
  }, [isOpen, mode, rest, pendingCategories, manual, api.resolveExternal, visibleSet])

  // ─── Library hits (default mode) ────────────────────────────────
  const libraryHits: ResolverHit[] = useMemo(() => {
    if (mode !== 'default') return []
    const items = search.data?.filter(item => !allowedCategories || visibleSet.has(item.category as CategoryKey))
    if (!items?.length) return []
    return items.map(it => ({
      id: it.id,
      category: it.category,
      title: it.title,
      coverImage: it.coverImage ?? null,
      snippet: it.snippet ?? null,
      rating: it.rating ?? null,
      year: it.year ?? null,
      status: it.status ?? '',
      jumpTarget: `/${it.category}/${it.id}`,
    }))
  }, [mode, search.data, allowedCategories, visibleSet])

  const recentHits = useMemo(
    () => selectRecentLibraryItems(visibleItems, effectiveSearchCategories ?? []),
    [visibleItems, effectiveSearchCategories],
  )

  // ─── Build body ─────────────────────────────────────────────────
  const body = useMemo(
    () => buildBody({
      mode,
      query: mode === 'add' ? addQuery : searchQuery,
      libraryHits,
      recentHits,
      resolverHits: resolverHits.filter(hit => visibleSet.has(hit.category as CategoryKey)),
    }),
    [mode, searchQuery, addQuery, libraryHits, recentHits, resolverHits, visibleSet],
  )

  // ─── Selectable entries for keyboard nav ────────────────────────
  const selectableEntries = useMemo(
    () =>
      body
        .map((entry, i) => ({ entry, i }))
        .filter(
          x =>
            x.entry.kind !== 'empty',
        ),
    [body],
  )
  const firstSelectableIndex = selectableEntries[0]?.i ?? 0
  const [selectedIndex, setSelectedIndex] = useState<number>(firstSelectableIndex)
  useEffect(() => { setSelectedIndex(firstSelectableIndex) }, [firstSelectableIndex, mode])

  // ─── Handlers ───────────────────────────────────────────────────

  const handleCategoryToggle = useCallback((cat: CategoryKey) => {
    if (!visibleSet.has(cat)) return
    setPendingCategories([cat])
    try { localStorage.setItem('saga.palette.addCategory', cat) } catch { /* preference is optional */ }
  }, [visibleSet])
  const handleModeTabKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault(); event.stopPropagation()
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    if (!tabs.length) return
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    tabs[next].focus()
    if (next !== current) {
      setMode(next === 1 ? 'add' : 'default')
      setManual(false)
      setPicked(null)
    }
  }, [])
  const openLibraryItem = useCallback(
    (id: string, category: string) => {
      // Set the selection immediately and imperatively. RouteBridge was
      // removed (App.tsx) because URL-driven selection races with React 18
      // transitions — navigate uses a low-priority transition that processes
      // after useState updates, creating a render window where selection
      // appears cleared, which caused the double-close and autoclose bugs.
      setSelectedItemId(id)
      closeCmdK()
      navigate(detailPath(category, id, location.search))
      // Defer layout to next microtask so the new HubPage's effect cleanup
      // runs first (otherwise it could overwrite 'focus' back to 'split').
      queueMicrotask(() => setDetailLayout('focus'))
    },
    [closeCmdK, location.search, navigate, setDetailLayout, setSelectedItemId],
  )

  const runQuickOperation = useCallback(async (key: string, operation: QuickOperation) => {
    if (quickBusyRef.current.has(operation)) return
    quickBusyRef.current.add(operation)
    const generation = openGenerationRef.current
    setQuickError(null)
    try {
      const data = await operation.create.mutateAsync(operation.payload)
      if (!data?.item) throw new Error('Create returned no saved item')
      if (quickOperationRef.current.get(key) === operation) quickOperationRef.current.delete(key)
      if (openGenerationRef.current !== generation || !isOpen) return
      setSelectedItemId(data.item.id)
      closeCmdK()
      toast.success(`Added ${operation.payload.title}`)
      navigate(detailPath(operation.payload.category, data.item.id, location.search))
      queueMicrotask(() => setDetailLayout('focus'))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not add item'
      if (openGenerationRef.current === generation && isOpen) {
        setQuickError({ key, message })
        toast.error(message)
      }
    } finally {
      quickBusyRef.current.delete(operation)
    }
  }, [closeCmdK, isOpen, location.search, navigate, setDetailLayout, setSelectedItemId])

  const retryQuickOperation = useCallback(() => {
    if (!quickError) return
    const operation = quickOperationRef.current.get(quickError.key)
    if (operation) void runQuickOperation(quickError.key, operation)
  }, [quickError, runQuickOperation])

  const handleResultActivate = useCallback(
    async (hit: ResolverHit, action: 'open' | 'add') => {
      if (!visibleSet.has(hit.category as CategoryKey)) return
      if (action === 'add') {
        const existing = findMatch(hit, libraryLookup)
        if (existing) {
          openLibraryItem(existing.id, existing.category)
          return
        }
        const key = `${hit.category}:${hit.source ?? ''}:${hit.externalId ?? ''}:${hit.title}`
        let operation = quickOperationRef.current.get(key)
        if (!operation) {
          const token = crypto.randomUUID()
          const payload: import('@/lib/sagaApi').CreateItemRequest & { submissionToken: string } = {
            category: hit.category as import('@/lib/sagaApi').CreateItemRequest['category'],
            title: hit.title.trim(), status: 'watchlist',
            coverImage: hit.coverImage ?? null, year: hit.year ?? undefined, notes: '',
            ...(hit.source && hit.externalId ? { providerIdentity: {
              source: hit.source as NonNullable<import('@/lib/sagaApi').CreateItemRequest['providerIdentity']>['source'],
              externalId: hit.externalId, ...(hit.canonicalUrl ? { canonicalUrl: hit.canonicalUrl } : {}),
            } } : {}),
            submissionToken: token,
          }
          operation = { token, payload, create: createItem }
          quickOperationRef.current.set(key, operation)
        }
        void runQuickOperation(key, operation)
        return
      }
      // action === 'open': library search hit or internal jump
      if (hit.id && hit.category) {
        openLibraryItem(hit.id, hit.category)
        return
      }
      if (hit.jumpTarget) {
        const m = /^\/([^/]+)\/([^/]+)$/.exec(hit.jumpTarget)
        if (m) {
          openLibraryItem(m[2], m[1])
          return
        }
        closeCmdK()
        navigate(hit.jumpTarget)
      }
    },
    [closeCmdK, createItem, findMatch, libraryLookup, location.search, navigate, openLibraryItem, runQuickOperation, visibleSet],
  )

  // ─── Keyboard ───────────────────────────────────────────────────
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented) return
    if (e.key === 'Escape') {
      e.preventDefault()
      closeCmdK()
      return
    }
    if (manual) return
    const target = e.target as HTMLElement
    if (target.closest('button, a, select, textarea, [contenteditable="true"]')) return
    if (target.closest('[role="tab"]') && ['ArrowDown', 'ArrowUp'].includes(e.key)) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      keyboardNavigationRef.current = true
      const indices = selectableEntries.map(entry => entry.i)
      if (!indices.length) return
      const position = indices.indexOf(selectedIndex)
      const next = position < 0 ? indices[0]
        : e.key === 'ArrowDown'
          ? indices[(position + 1) % indices.length]
          : indices[(position - 1 + indices.length) % indices.length]
      setSelectedIndex(next)
      requestAnimationFrame(() => {
        const row = bodyRef.current?.querySelector(`[data-ri="${next}"]`)
        row?.scrollIntoView({ block: 'nearest' })
      })
      return
    }
    if (e.key === 'Enter' && (e.target as HTMLElement).closest('[role="tab"], [role="radio"]')) return
    if (e.key === 'Enter') {
      const entry = body[selectedIndex]
      if (entry?.kind === 'row') {
        e.preventDefault()
        void handleResultActivate(entry.hit, entry.action)
      }
    }
  }, [body, selectedIndex, picked, manual, closeCmdK, handleResultActivate, selectableEntries])

  const selectedEntry = body[selectedIndex]
  const selectedAnnouncement = selectedEntry?.kind === 'row'
    ? `Selected result: ${selectedEntry.hit.title}${selectedEntry.hit.category ? `, ${selectedEntry.hit.category}` : ''}${selectedEntry.hit.year ? `, ${selectedEntry.hit.year}` : ''}`
    : ''
  const modifier = platformModifier()

  const quietAddIdle = mode === 'add' && !manual && !picked && addQuery.trim() === '' && !quickError && !isSearching && !resolverError && resolverOutcomes.length === 0 && pendingCategories.length > 0
  const footerHint = mode === 'add'
    ? manual ? <><Kbd>{modifier}</Kbd><Kbd>↵</Kbd> add item</> : pendingCategories.length !== 1 ? 'Choose one category' : rest.trim().length < 2 ? 'Enter at least 2 title characters' : isSearching ? 'Searching providers…' : resolverHits.length ? <><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate · <Kbd>↵</Kbd> add</> : 'No provider matches yet'
    : search.data?.length ? <><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate · <Kbd>↵</Kbd> open</> : 'Search titles across your library'

  return (
    <CommandDialog
      open={isOpen}
      onCloseAutoFocus={event => { event.preventDefault(); restoreFocus() }}
      onOpenChange={(open: boolean) => {
        if (!open) closeCmdK()
      }}
      className="cmd-dialog-box"
    >
      <div onKeyDown={handleKeyDown} onPointerMoveCapture={event => {
        keyboardNavigationRef.current = false
        const row = (event.target as HTMLElement).closest<HTMLElement>('[data-ri]')
        if (row && row.closest('.cmd-body')) setSelectedIndex(Number(row.dataset.ri))
      }}>
        <div className="sr-only" role="status" aria-label="Selected result" aria-live="polite" aria-atomic="true">{selectedAnnouncement}</div>
        <div role="tablist" aria-label="Palette mode" className="palette-mode-switch" onKeyDown={handleModeTabKeyDown}>
          <button id="palette-tab-search" type="button" role="tab" aria-controls="palette-panel-search" aria-selected={mode === 'default'} tabIndex={mode === 'default' ? 0 : -1} className={mode === 'default' ? 'selected' : ''} onClick={() => { setMode('default'); setManual(false); setPicked(null); requestAnimationFrame(() => inputRef.current?.focus()) }}>Search</button>
          <button id="palette-tab-add" type="button" role="tab" aria-controls="palette-panel-add" aria-selected={mode === 'add'} tabIndex={mode === 'add' ? 0 : -1} className={mode === 'add' ? 'selected' : ''} onClick={() => { setMode('add'); setManual(false); setPicked(null); requestAnimationFrame(() => inputRef.current?.focus()) }}>Add</button>
        </div>
        {mode === 'add' && manual && <button type="button" className="manual-back" onClick={() => setManual(false)}><ArrowLeft size={16} aria-hidden="true" /><span>Back to quick add</span></button>}
        {!(mode === 'add' && manual) && <div className="palette-query-row">
          <InputRow
            visibleValue={visible}
            placeholder={mode === 'add' ? `Search ${getCategoryLabel(pendingCategories[0] ?? 'movies').toLowerCase()} by title…` : 'Search your library…'}
            onClear={() => { if (mode === 'add') setAddQuery(''); else setSearchQuery('') }}
            onInput={text => { setPicked(null); if (mode === 'add') setAddQuery(text); else setSearchQuery(text) }}
            inputRef={inputRef as React.RefObject<HTMLInputElement>}
          />
          {mode === 'add' && <button type="button" className="add-manually" onClick={() => { setManualStarted(true); setManual(true) }}>＋ <span>Add manually</span></button>}
        </div>}

        {mode === 'add' && !manual && !picked && <CategoryChips mode="provider" categories={visibleCategories} value={pendingCategories} onChange={categories => { if (categories[0]) handleCategoryToggle(categories[0]) }} />}

        {picked && visibleSet.has(picked.category as CategoryKey) && <Form picked={picked} onSubmit={(itemId, _category) => { setSelectedItemId(itemId); setManual(false); setPicked(null); closeCmdK(); queueMicrotask(() => setDetailLayout('focus')) }} onCancel={() => setPicked(null)} onEscape={closeCmdK} />}
        {!picked && <>
          {mode === 'default' && <CategoryChips mode="search" categories={visibleCategories} value={searchCategories} onChange={categories => setSearchCategories(categories.filter(category => visibleSet.has(category)))} />}
          <div id={mode === 'default' ? 'palette-panel-search' : manual ? undefined : 'palette-panel-add'} className="cmd-body" role="tabpanel" aria-labelledby={mode === 'default' ? 'palette-tab-search' : 'palette-tab-add'} ref={bodyRef as React.RefObject<HTMLDivElement>} hidden={mode === 'add' && (manual || Boolean(picked) || quietAddIdle)}>
            {isSearching && <div className="cmd-spinner-row"><svg className="cmd-spinner-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg></div>}
            {mode === 'default' ? (
              body.map((entry, i) => {
                const sel = i === selectedIndex
                if (entry.kind === 'row') {
                  const libMatch = findMatch(entry.hit, libraryLookup)
                  return (
                    <ResultRow
                      key={i}
                      ri={i}
                      hit={entry.hit}
                      selected={sel}
                      libraryMatch={libMatch}
                      onClick={() => handleResultActivate(entry.hit, entry.action)}
                      onMouseEnter={() => { if (!keyboardNavigationRef.current) setSelectedIndex(i) }}
                    />
                  )
                }
                if (entry.kind === 'empty') {
                  return <EmptyHint key={i} message={entry.message} hint={entry.hint} />
                }
                return null
              })
            ) : mode === 'add' ? (
              <>
              {quickError && <div className="cmd-error-row" role="alert"><span>Could not add item: {quickError.message}</span><button type="button" className="cmd-error-retry" onClick={retryQuickOperation}>Retry</button></div>}
              {pendingCategories.length === 0 && <div className="cmd-empty-state" role="status">Choose a category to search providers, or open Manual entry.</div>}
              {resolverOutcomes.some(outcome => outcome.status === 'unavailable') && <div className="cmd-error-row" role="status">{resolverHits.length ? 'Some providers are unavailable. Results shown may be partial.' : resolverOutcomes.some(outcome => outcome.status === 'success') ? 'No results; some providers are unavailable.' : 'Search providers are unavailable.'} <button type="button" onClick={() => setAddQuery(q => `${q} `)}>Retry search</button></div>}
              {resolverOutcomes.length > 0 && resolverOutcomes.every(outcome => outcome.status === 'success') && resolverHits.length === 0 && !resolverError && <div className="cmd-empty-state" role="status">No matches found. Try another search or switch to Manual entry.</div>}
              {resolverError && <div className="cmd-error-row" role="alert"><span>Search failed: {resolverError}</span><button type="button" className="cmd-error-retry" onClick={() => setAddQuery(q => `${q} `)}>Retry</button></div>}
              {pendingCategories.length === 1 && addQuery.trim().length >= 2 && body.map((entry, i) => {
                const sel = i === selectedIndex
                if (entry.kind === 'row') {
                  const libMatch = findMatch(entry.hit, libraryLookup)
                  return (
                    <ResultRow
                      key={i}
                      ri={i}
                      hit={entry.hit}
                      selected={sel}
                      libraryMatch={libMatch}
                      showAdded
                      onClick={() => handleResultActivate(entry.hit, entry.action)}
                      onMouseEnter={() => { if (!keyboardNavigationRef.current) setSelectedIndex(i) }}
                    />
                  )
                }
                if (entry.kind === 'empty') return null
                return null
              })}
              </>
            ) : null}
          </div>
        </>}
        <div id={mode === 'add' && manual ? 'palette-panel-add' : undefined} role="tabpanel" aria-labelledby="palette-tab-add" className="manual-form-panel" hidden={mode !== 'add' || !manual || Boolean(picked)}>
          {isOpen && manualStarted && <Form picked={null} manual allowedCategories={allowedCategories ? visibleCategories : undefined} initialManualTitle={addQuery.trim()} initialManualCategory={pendingCategories[0] ?? firstVisible} onSubmit={itemId => { setSelectedItemId(itemId); setManual(false); closeCmdK(); queueMicrotask(() => setDetailLayout('focus')) }} onCancel={() => setManual(false)} onEscape={closeCmdK} onCategoryChange={handleCategoryToggle} />}
        </div>

        <div className="cmd-dialog-footer"><span className="kbd-row">{footerHint}</span><span className="kbd-row"><Kbd>Esc</Kbd> close palette</span></div>
      </div>
    </CommandDialog>
  )
}
