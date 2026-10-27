/**
 * CommandPalette — the unified command dialog. One shell, three modes:
 *
 *   default — library search, ↵ opens a library item (in focus mode)
 *   add     — resolver search,  ↵ adds the picked resolver hit
 *   jump    — page destinations, ↵ navigates
 *
 * The input box carries a prefix character (+ or >) which the chip
 * displays instead of letting sit in the raw text. State holds the
 * canonical string ("+ frieren"); the input shows only "frieren".
 *
 * Typeahead filtering (add mode):
 *   +          → category picker (all categories)
 *   + m        → only Movies in picker
 *   + ani      → only Anime in picker
 *   +<space>   → switch to resolver search (all categories fan-out)
 *
 * Side effects:
 *   - portal-mounted overlay; backdrop click + esc dismiss
 *   - ⌘K / `/` opens; ⌘N opens in add mode (see useCommandPalette)
 *   - click on a meta-row inserts the prefix into the input (no picked-form)
 *   - ↵ on a result row opens the picked-state form when action=add,
 *     or sets focus mode + navigates when action=open / jump
 *   - all state changes are optimistic: setSelectedItemId + setDetailLayout
 *     fire synchronously before the navigation, so the detail pane
 *     appears immediately rather than after a re-render cycle.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { detailPath } from '@/lib/utils'
import type { ResolveResponse } from '@/lib/sagaApi'
import { useCommandPalette } from './useCommandPalette'
import { useAllItems, useSearch, useCreateItem } from '@/lib/queryhooks'
import { useHub } from '@/lib/HubContext'
import {
  stripPrefix,
  visibleInput,
  reattachPrefix,
  pickerFilter,
  type Mode,
  type PickedItem,
  type ResolverHit,
  type CategoryKey,
} from './primitives'
import { CATEGORIES, PRIMARY_CATEGORIES } from '@/lib/categories'
import { useSagaApi } from '@/lib/libraryRuntime'
import { buildBody } from './data'
import { PAGES } from './staticPages'
import { buildLibraryLookup, findLibraryMatch } from './libraryMatch'
import {
  EmptyHint,
  InputRow,
  MetaRow,
  PageRow,
  ResultRow,
  SectionLabel,
} from './primitives-ui'
import { PickedForm } from './PickedForm'
import {
  CommandDialog,
} from '@/components/ui/command'

export function CommandPalette() {
  const { isOpen, initialMode, initialQuery, closeCmdK } = useCommandPalette()
  const navigate = useNavigate()
  const api = useSagaApi()
  const location = useLocation()
  const { setSelectedItemId, setDetailLayout } = useHub()
  const createItem = useCreateItem()
  type QuickOperation = {
    token: string
    payload: import('@/lib/sagaApi').CreateItemRequest & { submissionToken: string }
    create: typeof createItem
  }

  // ─── State ──────────────────────────────────────────────────────
  const [query, setQuery] = useState(initialQuery)
  const [mode, setMode] = useState<Mode>(initialMode)
  const [resolverHits, setResolverHits] = useState<ResolverHit[]>([])
  const [picked, setPicked] = useState<PickedItem | null>(null)
  const [manual, setManual] = useState(false)
  const [manualStarted, setManualStarted] = useState(false)
  const [resolverOutcomes, setResolverOutcomes] = useState<Array<{ category: string; status: 'success' | 'unavailable'; message?: string }>>([])
  const [quickError, setQuickError] = useState<{ key: string; message: string } | null>(null)
  const quickOperationRef = useRef(new Map<string, QuickOperation>())
  const quickBusyRef = useRef(new Set<QuickOperation>())
  const openGenerationRef = useRef(0)
  // pendingCategories: array so multi-select (+a+g) is possible in future.
  const [pendingCategories, setPendingCategories] = useState<CategoryKey[]>([])
  // hasLockedCategory: true once user has locked a category in this open session.
  // Used to suppress the picker even when rest === ''.
  const [hasLockedCategory, setHasLockedCategory] = useState(false)
  // isSearching: true while the resolver fetch is in flight (for spinner).
  const [isSearching, setIsSearching] = useState(false)
  // resolverError: set when /api/resolve returns 4xx/5xx or network fails. Surfaces
  // transient failures (AniList rate-limit, etc.) instead of silently showing empty.
  const [resolverError, setResolverError] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // ─── Library cache for "in your library" matching ───────────────
  const allItems = useAllItems()
  const libraryLookup = useMemo(
    () => buildLibraryLookup(allItems.data ?? []),
    [allItems.data],
  )

  // ─── Sync props → state when the dialog opens ───────────────────
  useEffect(() => {
    if (isOpen) {
      openGenerationRef.current += 1
      quickOperationRef.current.clear()
      quickBusyRef.current.clear()
      setQuickError(null)
      setManual(false)
      setManualStarted(false)
      setResolverOutcomes([])
      setResolverError(null)
      setIsSearching(false)
      setQuery(initialQuery)
      setMode(initialMode)
      setResolverHits([])
      setPendingCategories([])
      setHasLockedCategory(false)
      setPicked(null)
      requestAnimationFrame(() => inputRef.current?.focus())
    } else {
      openGenerationRef.current += 1
    }
  }, [isOpen, initialMode, initialQuery])

  // ─── Prefix detection ───────────────────────────────────────────
  const { prefix, rest } = useMemo(() => stripPrefix(query), [query])
  const visible = useMemo(() => visibleInput(query), [query])

  // ─── Picker filter — typeahead letters filter categories in add mode ──
  // pickerFilter returns non-null when the typed text is a category prefix filter.
  // null = user typed a space or resolver-search query, hide picker.
  const pickerFilterValue = mode === 'add' && !hasLockedCategory
    ? pickerFilter(prefix === '+' ? query.slice(query.indexOf('+') + 1) : rest)
    : null
  const showCategoryPicker = pickerFilterValue !== null

  // ─── Auto-lock disabled — typeahead replaces the old `+:anime` auto-lock.
  // The user types letters to filter, Enter locks. No more `+:word` syntax.

  // ─── Mode derivation ─────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return
    if (prefix === '+') setMode('add')
    else if (prefix === '>') setMode('jump')
    else if (query.trim().length >= 2) setMode('default')
    else setMode('idle')
  }, [isOpen, prefix, query])

  // ─── Library search (default mode) ──────────────────────────────
  const libraryQuery = mode === 'default' ? rest : ''
  const search = useSearch(libraryQuery)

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
    const q = rest.trim()
    const qWithoutScope = q.startsWith(':') ? q.replace(/^:\S*\s*/, '') : q
    if (qWithoutScope.length < 2) {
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
        const cats = pendingCategories.length > 0 ? pendingCategories : null
        const requested = cats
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
        const allHits: ResolverHit[] = requested.flatMap(r => r.result?.results ?? []).map(h => ({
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
  }, [isOpen, mode, rest, pendingCategories, api.resolveExternal])

  // ─── Page results (jump mode) ───────────────────────────────────
  const pageHits = useMemo(() => {
    if (mode !== 'jump') return []
    const q = rest.toLowerCase()
    if (!q) return PAGES
    return PAGES.filter(p => p.title.toLowerCase().includes(q))
  }, [mode, rest])

  // ─── Library hits (default mode) ────────────────────────────────
  const libraryHits: ResolverHit[] = useMemo(() => {
    if (mode !== 'default') return []
    const items = search.data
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
  }, [mode, search.data])

  // ─── Build body ─────────────────────────────────────────────────
  const body = useMemo(
    () => buildBody({
      mode,
      query,
      libraryHits,
      resolverHits,
      pageHits,
      showCategoryPicker,
      pickerQuery: showCategoryPicker ? pickerFilterValue : null,
      lockedCategories: pendingCategories,
    }),
    [mode, query, libraryHits, resolverHits, pageHits, showCategoryPicker, pickerFilterValue, pendingCategories],
  )

  // ─── Selectable entries for keyboard nav ────────────────────────
  const selectableEntries = useMemo(
    () =>
      body
        .map((entry, i) => ({ entry, i }))
        .filter(
          x =>
            x.entry.kind !== 'section-label' &&
            x.entry.kind !== 'empty',
        ),
    [body],
  )
  const firstSelectableIndex = selectableEntries[0]?.i ?? 0
  const [selectedIndex, setSelectedIndex] = useState<number>(firstSelectableIndex)
  useEffect(() => { setSelectedIndex(firstSelectableIndex) }, [firstSelectableIndex, mode])

  // ─── Handlers ───────────────────────────────────────────────────

  /** Lock a category (from picker click or Enter on suggestion row). */
  const handleCategoryLock = useCallback((cat: CategoryKey) => {
    setPendingCategories(prev => prev.includes(cat) ? prev : [...prev, cat])
    setHasLockedCategory(true)
    // Clear the `:a` scope text but keep the `+` so add mode stays active.
    setQuery('+')
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  const handleCategoryToggle = useCallback((cat: CategoryKey) => {
    setPendingCategories(prev => prev.includes(cat) ? prev.filter(item => item !== cat) : [...prev, cat])
    setHasLockedCategory(true)
  }, [])

  /** Unlock a category (from the × button). Keeps query text (option B). */
  const handleCategoryUnpick = useCallback((cat: CategoryKey) => {
    setPendingCategories(prev => prev.filter(c => c !== cat))
    // If no categories left, allow the picker to show again.
    setHasLockedCategory(false)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  /** Open a library item with optimistic focus-mode state. */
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
      if (action === 'add') {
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
    [closeCmdK, createItem, location.search, navigate, openLibraryItem, runQuickOperation],
  )

  const handlePageActivate = useCallback(
    (navigateTo: string) => {
      closeCmdK()
      navigate(navigateTo)
    },
    [closeCmdK, navigate],
  )

  // ─── Keyboard ───────────────────────────────────────────────────
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (picked || manual) {
        if (e.key === 'Escape') {
          e.preventDefault()
          setPicked(null)
          setManual(false)
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        // In add mode with a typeahead filter: clear filter (show all categories).
        if (mode === 'add' && showCategoryPicker && rest !== '') {
          setQuery(prefix ?? '+')
          return
        }
        // In picked state: cancel back to results list.
        if (picked) {
          setPicked(null)
          return
        }
        closeCmdK()
        return
      }
      // Backspace on empty input: Discord-style — remove prefix chip first,
      // then fall back to clearing the whole prefix.
      if (e.key === 'Backspace' && visible === '') {
        e.preventDefault()
        if (prefix) {
          // Remove the last locked category chip.
          if (pendingCategories.length > 0) {
            handleCategoryUnpick(pendingCategories[pendingCategories.length - 1])
            return
          }
          // No chips left — remove the prefix itself and switch to default mode.
          setQuery('')
          setMode('default')
        }
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const sel = selectableEntries.map(s => s.i)
        if (sel.length === 0) return
        const currentSelPos = sel.indexOf(selectedIndex)

        let next: number
        if (currentSelPos === -1) {
          // Nothing selected yet: Down → first, Up → stay at -1 (no scroll needed).
          if (e.key === 'ArrowUp') return
          next = sel[0]
        } else {
          // Wrap around at boundaries so arrow keys always move.
          next =
            e.key === 'ArrowDown'
              ? sel[(currentSelPos + 1) % sel.length]
              : sel[Math.max(currentSelPos - 1, 0)]
        }

        setSelectedIndex(next)
        // Scroll newly selected row into view (nearest = no overscroll).
        requestAnimationFrame(() => {
          const body = bodyRef.current
          if (!body) return
          const rows = body.querySelectorAll('[data-ri]')
          for (const row of rows) {
            if (Number((row as HTMLElement).dataset.ri) === next) {
              row.scrollIntoView({ block: 'nearest' })
              break
            }
          }
        })
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        const entry = body[selectedIndex]
        if (!entry) return
        if (entry.kind === 'meta') {
          setQuery(entry.prefix === '+' ? '+' : '>')
          setMode(entry.prefix === '+' ? 'add' : 'jump')
          setSelectedIndex(0)
          requestAnimationFrame(() => inputRef.current?.focus())
          return
        }
        if (entry.kind === 'category-tile') {
          handleCategoryLock(entry.category)
          return
        }
        if (entry.kind === 'row') {
          handleResultActivate(entry.hit, entry.action)
        } else if (entry.kind === 'page') {
          handlePageActivate(entry.hit.navigateTo)
        }
      }
    },
    [
      body,
      selectedIndex,
      picked,
      closeCmdK,
      handleResultActivate,
      handlePageActivate,
      handleCategoryLock,
      handleCategoryUnpick,
      selectableEntries,
      setQuery,
      setMode,
      pendingCategories,
      visible,
      showCategoryPicker,
    ],
  )

  // ─── Contextual footer hints (same for all modes) ────────────
  const footerHints = (() => {
    if (picked || manual) {
      return <><span className="kbd-row"><kbd>[↵]</kbd> add</span><span className="kbd-row"><kbd>esc</kbd> close</span></>
    }
    if (mode === 'idle') {
      return (
        <>
          <span className="kbd-row">
            <kbd>[/]</kbd> search · <kbd>[+]</kbd> add · <kbd>[&gt;]</kbd> jump
          </span>
          <span className="kbd-row"><kbd>esc</kbd> close</span>
        </>
      )
    }
    if (mode === 'add' && pendingCategories.length === 0) {
      return (
        <>
          <span className="kbd-row">
            type a letter to filter categories · <kbd>[↵]</kbd> select
          </span>
          <span className="kbd-row"><kbd>esc</kbd> clear</span>
        </>
      )
    }
    if (mode === 'add' && pendingCategories.length > 0) {
      return (
        <>
          <span className="kbd-row">
            type a letter for more · <kbd>[×]</kbd> unlock category
          </span>
          <span className="kbd-row"><kbd>esc</kbd> close</span>
        </>
      )
    }
    // default / jump
    return (
      <>
        <span className="kbd-row">
          <kbd>[/]</kbd> search · <kbd>[+]</kbd> add · <kbd>[&gt;]</kbd> jump
        </span>
        <span className="kbd-row"><kbd>esc</kbd> close</span>
      </>
    )
  })()

  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={(open: boolean) => {
        if (!open) closeCmdK()
      }}
      className="cmd-dialog-box"
    >
      <div onKeyDown={handleKeyDown}>
        {!(mode === 'add' && manual) && <InputRow
          visibleValue={visible}
          prefix={prefix}
          onInput={text => {
            setPicked(null)
            setQuery(prefix === '+' ? (text.trim() ? `${prefix}${text}` : prefix) : reattachPrefix(prefix, text))
          }}
          inputRef={inputRef as React.RefObject<HTMLInputElement>}
        >
          {pendingCategories.map(cat => {
            const catMeta = CATEGORIES.find(c => c.key === cat)
            return (
              <span key={cat} className="cmd-locked-chip">
                {catMeta?.emoji ?? ''} {catMeta?.label ?? cat}{' '}
                <button
                  type="button"
                  className="cmd-locked-unlock"
                  onClick={() => handleCategoryUnpick(cat)}
                >
                  ×
                </button>
              </span>
            )
          })}
        </InputRow>}

        {mode === 'add' && !picked && <div className="add-flow-tabs" role="tablist" aria-label="Add item mode">
          <button type="button" role="tab" aria-selected={!manual} className={!manual ? 'active' : ''} onClick={() => setManual(false)}>Search providers</button>
          <button type="button" role="tab" aria-selected={manual} className={manual ? 'active' : ''} onClick={() => { setManualStarted(true); setManual(true) }}>Manual entry</button>
          <button type="button" className="add-flow-close" aria-label="Close Add dialog" onClick={closeCmdK}>×</button>
        </div>}

        {picked ? (
          <PickedForm picked={picked} onSubmit={(itemId, _category) => { setSelectedItemId(itemId); setManual(false); setPicked(null); closeCmdK(); queueMicrotask(() => setDetailLayout('focus')) }} onCancel={() => setPicked(null)} />
        ) : <>
          {mode === 'add' && !manual && <div className="add-search-categories" role="group" aria-label="Search categories">
            {PRIMARY_CATEGORIES.map(item => <button key={item.key} type="button" aria-pressed={pendingCategories.includes(item.key as CategoryKey)} className={pendingCategories.includes(item.key as CategoryKey) ? 'selected' : ''} onClick={() => handleCategoryToggle(item.key as CategoryKey)}><span>{item.emoji}</span>{item.label}</button>)}
          </div>}
          <div className="cmd-body" ref={bodyRef as React.RefObject<HTMLDivElement>} hidden={mode === 'add' && manual}>
            {isSearching && <div className="cmd-spinner-row"><svg className="cmd-spinner-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg></div>}
            {mode === 'jump' ? (
              body.map((entry, i) => {
                const sel = i === selectedIndex
                if (entry.kind === 'section-label') {
                  return <SectionLabel key={i} text={entry.text} hint={entry.hint} />
                }
                if (entry.kind === 'page') {
                  return (
                    <PageRow
                      key={i}
                      ri={i}
                      hit={entry.hit}
                      selected={sel}
                      onClick={() => handlePageActivate(entry.hit.navigateTo)}
                      onMouseEnter={() => setSelectedIndex(i)}
                    />
                  )
                }
                if (entry.kind === 'empty') {
                  return <EmptyHint key={i} message={entry.message} hint={entry.hint} />
                }
                return null
              })
            ) : mode === 'default' ? (
              body.map((entry, i) => {
                const sel = i === selectedIndex
                if (entry.kind === 'section-label') {
                  return <SectionLabel key={i} text={entry.text} hint={entry.hint} />
                }
                if (entry.kind === 'row') {
                  const libMatch = findLibraryMatch(entry.hit, libraryLookup)
                  return (
                    <ResultRow
                      key={i}
                      ri={i}
                      hit={entry.hit}
                      action={entry.action}
                      selected={sel}
                      libraryMatch={libMatch}
                      onClick={() => handleResultActivate(entry.hit, entry.action)}
                      onMouseEnter={() => setSelectedIndex(i)}
                    />
                  )
                }
                if (entry.kind === 'empty') {
                  return <EmptyHint key={i} message={entry.message} hint={entry.hint} />
                }
                return null
              })
            ) : mode === 'add' && showCategoryPicker ? (
              <>
              <div className="cmd-empty-state">Choose a category above to search, or use the Manual entry tab.</div>
              </>
            ) : mode === 'add' && !showCategoryPicker ? (
              <>
              {quickError && <div className="cmd-error-row" role="alert"><span>Could not add item: {quickError.message}</span><button type="button" className="cmd-error-retry" onClick={retryQuickOperation}>Retry</button></div>}
              {resolverOutcomes.some(outcome => outcome.status === 'unavailable') && <div className="cmd-error-row" role="status">{resolverHits.length ? 'Some providers are unavailable. Results shown may be partial.' : resolverOutcomes.some(outcome => outcome.status === 'success') ? 'No results; some providers are unavailable.' : 'Search providers are unavailable.'} <button type="button" onClick={() => setQuery(q => `${q} `)}>Retry search</button></div>}
              {resolverOutcomes.length > 0 && resolverOutcomes.every(outcome => outcome.status === 'success') && resolverHits.length === 0 && !resolverError && <div className="cmd-empty-state" role="status">No matches found. Try another search or switch to Manual entry.</div>}
              {body.map((entry, i) => {
                const sel = i === selectedIndex
                if (entry.kind === 'section-label') {
                  return <SectionLabel key={i} text={entry.text} hint={entry.hint} />
                }
                if (entry.kind === 'row') {
                  const libMatch = findLibraryMatch(entry.hit, libraryLookup)
                  return (
                    <ResultRow
                      key={i}
                      ri={i}
                      hit={entry.hit}
                      action={entry.action}
                      selected={sel}
                      libraryMatch={libMatch}
                      onClick={() => handleResultActivate(entry.hit, entry.action)}
                      onMouseEnter={() => setSelectedIndex(i)}
                    />
                  )
                }
                if (entry.kind === 'empty' && resolverError) {
                  return (
                    <div key={i} className="cmd-error-row">
                      <span>Search failed: {resolverError}</span>
                      <button
                        type="button"
                        className="cmd-error-retry"
                        onClick={() => {
                          setQuery(q => q + ' ')
                          requestAnimationFrame(() => setQuery(q => q.slice(0, -1)))
                        }}
                      >
                        Retry
                      </button>
                    </div>
                  )
                }
                if (entry.kind === 'empty') {
                  return <EmptyHint key={i} message={entry.message} hint={entry.hint} />
                }
                return null
              })}
              </>
            ) : (
              body.map((entry, i) => {
                const sel = i === selectedIndex
                if (entry.kind === 'section-label') {
                  return <SectionLabel key={i} text={entry.text} hint={entry.hint} />
                }
                if (entry.kind === 'meta') {
                  return (
                    <MetaRow
                      key={i}
                      ri={i}
                      prefix={entry.prefix}
                      glyph={entry.prefix}
                      title={entry.title}
                      sub={entry.sub}
                      hint={entry.hint}
                      selected={sel}
                      onClick={() => {
                        setQuery(entry.prefix)
                        setMode(entry.prefix === '+' ? 'add' : 'jump')
                        setSelectedIndex(0)
                        requestAnimationFrame(() => inputRef.current?.focus())
                      }}
                      onMouseEnter={() => setSelectedIndex(i)}
                    />
                  )
                }
                if (entry.kind === 'empty') {
                  return <EmptyHint key={i} message={entry.message} hint={entry.hint} />
                }
                return null
              })
            )}
          </div>
          {mode === 'add' && manualStarted && <div className="manual-form-panel" hidden={!manual}>
            <PickedForm picked={null} manual initialManualTitle={rest.trim()} initialManualCategory={pendingCategories[0] ?? 'movies'} onSubmit={itemId => { setSelectedItemId(itemId); setManual(false); closeCmdK(); queueMicrotask(() => setDetailLayout('focus')) }} onCancel={() => setManual(false)} onCategoryChange={category => { setPendingCategories([category]); setHasLockedCategory(true) }} />
          </div>}
        </>}

        {!picked && (
          <div className="cmd-dialog-footer">
            {footerHints}
          </div>
        )}
      </div>
    </CommandDialog>
  )
}
