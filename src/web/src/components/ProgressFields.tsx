import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Pencil, RotateCcw } from 'lucide-react'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { useSagaApi } from '@/lib/libraryRuntime'
import { useQueryClient } from '@tanstack/react-query'
import { useProgressUpdate, useTracking, useTrackingCommand, useUpdateItem, queryKeys, type TrackingCommandInput } from '@/lib/queryhooks'

interface ExternalId {
  source: string
  externalId: string
  canonicalUrl?: string | null
}

interface ProgressFieldProps {
  itemId: string
  details: Record<string, any>
  externalIds?: ExternalId[]
  itemTitle?: string
}

// ─── cva variant declarations ────────────────────────────────────────────────

const seasonTabVariants = cva(
  "h-6 px-2 rounded text-[10px] font-normal border transition-colors",
  {
    variants: {
      state: {
        active: "bg-primary/50 border-primary/40 text-primary-foreground/80",
        inactive: "bg-transparent border-border/50 text-muted-foreground hover:bg-secondary/30 hover:text-foreground/70",
      },
    },
    defaultVariants: {
      state: "inactive",
    },
  },
)

// ─── Season Tab ─────────────────────────────────────────────────────────────

function SeasonTab({
  label,
  isActive,
  onClick,
}: {
  label: string
  isActive: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(seasonTabVariants({ state: isActive ? 'active' : 'inactive' }))}
    >
      {label}
    </button>
  )
}

// ─── Books ───────────────────────────────────────────────────────────────────

export function BookProgressField({ itemId, details }: ProgressFieldProps) {
  const progressUpdate = useProgressUpdate()
  const inputRef = useRef<HTMLInputElement>(null)
  const committing = useRef(false)
  const skipBlurSave = useRef(false)
  const activeItemId = useRef(itemId)
  const commitGeneration = useRef(0)
  const [editing, setEditing] = useState(false)
  const [savedPage, setSavedPage] = useState(Number(details.currentPage ?? 0))
  const [draft, setDraft] = useState(String(details.currentPage ?? 0))
  const [error, setError] = useState('')
  const total = details.totalPages ?? details.metadataTotalPages ?? null

  useEffect(() => {
    const page = Number(details.currentPage ?? 0)
    if (activeItemId.current !== itemId) {
      activeItemId.current = itemId
      commitGeneration.current += 1
      committing.current = false
      skipBlurSave.current = true
      setSavedPage(page)
      setDraft(String(page))
      setError('')
      setEditing(false)
      return
    }
    setSavedPage(page)
    if (!editing) setDraft(String(page))
  }, [details.currentPage, itemId])
  useEffect(() => { if (editing) inputRef.current?.focus() }, [editing])

  const cancel = () => {
    commitGeneration.current += 1
    committing.current = false
    setDraft(String(savedPage)); setError(''); setEditing(false)
  }
  const commit = async () => {
    if (committing.current || skipBlurSave.current) { skipBlurSave.current = false; return }
    const trimmed = draft.trim()
    if (!/^\d+$/.test(trimmed)) { setError('Enter a whole page number.'); return }
    const next = Number(trimmed)
    if (!Number.isSafeInteger(next) || next < 0) { setError('Enter a whole page number.'); return }
    if (total != null && next > total) { setError(`Page must be ${total} or less.`); return }
    if (next === savedPage) { setEditing(false); setError(''); return }
    committing.current = true
    const generation = ++commitGeneration.current
    const targetItemId = itemId
    try {
      await progressUpdate.mutateAsync({ itemId: targetItemId, category: 'books', currentPage: next })
      if (activeItemId.current !== targetItemId || commitGeneration.current !== generation) return
      setSavedPage(next); setDraft(String(next)); setError(''); setEditing(false)
    } catch {
      if (activeItemId.current === targetItemId && commitGeneration.current === generation) setError('Could not save page. Try again.')
    } finally {
      if (commitGeneration.current === generation) committing.current = false
    }
  }

  return <div className="cmd-book-page-row">
    <span className="cmd-detail-field-label">Page</span>
    {editing ? <div className="cmd-book-page-editor">
      <label className="sr-only" htmlFor={`book-page-${itemId}`}>Current page</label>
      <input ref={inputRef} id={`book-page-${itemId}`} inputMode="numeric" value={draft} aria-invalid={Boolean(error)} aria-describedby={error ? `book-page-error-${itemId}` : undefined}
        onChange={event => { setDraft(event.target.value); setError('') }}
        onBlur={event => { if ((event.relatedTarget as HTMLElement | null)?.closest('.cmd-book-page-editor')) return; void commit() }}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void commit() } if (event.key === 'Escape') { event.preventDefault(); skipBlurSave.current = true; cancel() } }} />
      <span>{total == null ? 'pages' : `/ ${total}`}</span>
      <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => void commit()}>Save</button>
      <button type="button" onMouseDown={event => event.preventDefault()} onClick={cancel}>Cancel</button>
      {error && <span id={`book-page-error-${itemId}`} role="alert">{error}</span>}
    </div> : <button className="cmd-book-page-value" type="button" onClick={() => { skipBlurSave.current = false; setEditing(true) }} aria-label={`Edit current page, ${savedPage}${total == null ? '' : ` of ${total}`}`}>
      {savedPage}{total == null ? '' : ` / ${total}`} <span aria-hidden="true">✎</span>
    </button>}
  </div>
}

// ─── Series ──────────────────────────────────────────────────────────────────

export function SeriesProgressField(props: ProgressFieldProps & { countControl?: ReactNode }) {
  return <TrackedSeriesProgressField {...props} />
}

function TrackedSeriesProgressField({ itemId, details, externalIds = [], countControl, anime = false }: ProgressFieldProps & { countControl?: ReactNode; anime?: boolean }) {
  const api = useSagaApi()
  const tracking = useTracking(itemId)
  const commandMutation = useTrackingCommand()
  const queryClient = useQueryClient()
  const dispatchQueue = useRef<Promise<void>>(Promise.resolve())
  const intents = useRef(new Map<string, { itemId: string; runId: string; seasonKey: string }>())
  const inFlight = useRef(new Set<string>())
  const otherPending = useRef(0)
  const [, refreshIntents] = useState(0)
  const refresh = () => refreshIntents(value => value + 1)
  const countMutation = useUpdateItem()
  const [editingCount, setEditingCount] = useState(false)
  const [countDraft, setCountDraft] = useState('')
  const [countError, setCountError] = useState('')
  const [sessionCompletions, setSessionCompletions] = useState<string[]>([])
  const [completionVisible, setCompletionVisible] = useState(false)
  const [completionUndoPending, setCompletionUndoPending] = useState(false)
  const completionClusterRef = useRef<HTMLDivElement>(null)
  const completionUndoPendingRef = useRef(false)
  const completionUndoActionRef = useRef<string | null>(null)
  const completionUndoFailedRef = useRef(false)
  const dismissCompletionAfterUndo = useRef(false)
  const dismissCompletion = () => {
    if (completionUndoPendingRef.current) dismissCompletionAfterUndo.current = true
    else if (!completionUndoFailedRef.current) setCompletionVisible(false)
  }
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!completionClusterRef.current?.contains(event.target as Node)) dismissCompletion()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  const [expanded, setExpanded] = useState(false)
  const [browseSeason, setBrowseSeason] = useState(1)
  const [targetEpisode, setTargetEpisode] = useState('')
  const selectedRowRef = useRef<HTMLDivElement>(null)
  const episodeListRef = useRef<HTMLDivElement>(null)
  const [confirmNewRun, setConfirmNewRun] = useState(false)
  const [error, setError] = useState('')
  const [retryCommands, setRetryCommands] = useState<Array<TrackingCommandInput & { itemId: string }>>([])
  const [episodeMap, setEpisodeMap] = useState<Record<number, { number: number; name?: string }[]>>({})
  const [seasonMetadata, setSeasonMetadata] = useState<{ id: string; totals: Record<number, number | null> } | null>(null)
  const tvmazeId = externalIds.find(entry => entry.source === 'tvmaze')?.externalId
  const seasonTotals = seasonMetadata && seasonMetadata.id === tvmazeId ? seasonMetadata.totals : {}

  useEffect(() => {
    let cancelled = false
    setEpisodeMap({})
    setSeasonMetadata(null)
    if (!tvmazeId) return () => { cancelled = true }
    api.tvMazeSeasons(tvmazeId).then(data => {
      if (!cancelled) setSeasonMetadata({ id: tvmazeId, totals: Object.fromEntries(data.seasons.map(row => [row.season, row.episodeOrder])) })
    }).catch(() => {})
    api.tvMazeEpisodes(tvmazeId).then(data => {
      if (cancelled || !data?.episodes) return
      const grouped: Record<number, { number: number; name?: string }[]> = {}
      for (const row of data.episodes) {
        if (!grouped[row.season]) grouped[row.season] = []
        grouped[row.season].push({ number: row.number, name: row.name })
      }
      setEpisodeMap(grouped)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [api, itemId, tvmazeId])

  const projection = tracking.data
  const activeSeason = projection?.activeRun?.activeSeasonKey.startsWith('s:')
    ? Number(projection.activeRun.activeSeasonKey.slice(2)) : 1
  const seasonOptions = [...new Set([
    1,
    ...Object.keys(episodeMap).map(Number),
    ...Object.keys(seasonTotals).map(Number),
    ...Array.from({ length: Math.max(0, Math.min(details.totalSeasons ?? 0, 100)) }, (_, index) => index + 1),
    activeSeason,
    browseSeason,
  ])].sort((left, right) => left - right)
  const browseKey = anime ? 'anime:main' : `s:${browseSeason}`
  const browsedMarks = projection?.marks.filter(mark => mark.seasonKey === browseKey).map(mark => mark.episodeNumber) ?? []
  const reversedIds = new Set(projection?.actions.filter(action => action.reversesActionId).map(action => action.reversesActionId!) ?? [])
  const latestCompletion = [...(projection?.actions ?? [])].reverse().find(action => action.type === 'log_completion' && sessionCompletions.includes(action.actionId) && !reversedIds.has(action.actionId))
  const mostRecent = [...(projection?.actions ?? [])].reverse().find(action => action.type !== 'undo' && !reversedIds.has(action.actionId))

  useEffect(() => {
    if (projection?.activeRun?.activeSeasonKey.startsWith('s:')) setBrowseSeason(Number(projection.activeRun.activeSeasonKey.slice(2)))
  }, [itemId, projection?.activeRun?.id, projection?.activeRun?.activeSeasonKey])

  const trustedTotal = anime
    ? (Number.isSafeInteger(details.totalEpisodes) && details.totalEpisodes > 0 ? details.totalEpisodes as number : null)
    : (tvmazeId ? seasonTotals[activeSeason] ?? null : (details.totalSeasons === 1 && activeSeason === 1 && Number.isSafeInteger(details.totalEpisodes) && details.totalEpisodes > 0 ? details.totalEpisodes as number : null))
  const perform = async (input: TrackingCommandInput & { itemId: string }) => {
    if (inFlight.current.has(input.actionId)) return
    inFlight.current.add(input.actionId)
    if (input.type !== 'mark_next') otherPending.current++
    refresh()
    setError('')
    const run = async () => {
      const current = queryClient.getQueryData<typeof projection>(queryKeys.tracking(input.itemId))
      if (input.type === 'mark_next' && trustedTotal !== null && current?.tracked && current.frontier >= trustedTotal && !current.actions.some(action => action.actionId === input.actionId)) {
        throw new Error('The episode total has been reached. Retry after changing progress if needed.')
      }
      await commandMutation.mutateAsync(input)
    }
    const result = dispatchQueue.current.then(run, run)
    dispatchQueue.current = result.then(() => undefined, () => undefined)
    try {
      await result
      if (input.type === 'log_completion') { setSessionCompletions(ids => [...ids, input.actionId]); setCompletionVisible(true) }
      if (input.actionId === completionUndoActionRef.current) {
        completionUndoFailedRef.current = false
        if (dismissCompletionAfterUndo.current) setCompletionVisible(false)
        dismissCompletionAfterUndo.current = false
      }
      intents.current.delete(input.actionId)
      setRetryCommands(commands => commands.filter(command => command.actionId !== input.actionId))
      setConfirmNewRun(false)
    } catch (failure) {
      if (input.actionId === completionUndoActionRef.current) { completionUndoFailedRef.current = true; dismissCompletionAfterUndo.current = false; setCompletionVisible(true) }
      setError(failure instanceof Error ? failure.message : 'Could not save tracking action')
      setRetryCommands(commands => commands.some(command => command.actionId === input.actionId) ? commands : [...commands, input])
    } finally {
      if (input.actionId === completionUndoActionRef.current) { completionUndoPendingRef.current = false; completionUndoActionRef.current = null; setCompletionUndoPending(false) }
      inFlight.current.delete(input.actionId)
      if (input.type !== 'mark_next') otherPending.current--
      refresh()
    }
  }
  const send = (command: TrackingCommandInput) => perform({ ...command, itemId })
  const undo = (targetActionId: string) => send({ type: 'undo', actionId: crypto.randomUUID(), targetActionId })
  const selectedUndoTarget = mostRecent && ['mark_only', 'mark_next', 'mark_through', 'unmark', 'start_new_run'].includes(mostRecent.type) ? mostRecent.actionId : null
  const completionUndoTarget = latestCompletion?.actionId ?? null
  const runCompletionUndo = (command: TrackingCommandInput & { itemId: string }) => {
    if (completionUndoPendingRef.current) return
    completionUndoPendingRef.current = true
    completionUndoActionRef.current = command.actionId
    setCompletionUndoPending(true)
    void perform(command)
  }

  const projectedFrontier = () => {
    const current = queryClient.getQueryData<typeof projection>(queryKeys.tracking(itemId))
    const key = current?.activeRun?.activeSeasonKey ?? (anime ? 'anime:main' : 's:1')
    const marks = new Set(current?.marks.filter(mark => mark.seasonKey === key).map(mark => mark.episodeNumber) ?? [])
    let frontier = current?.frontier ?? 0
    for (const [id, intent] of intents.current) {
      if (intent.itemId !== itemId || (intent.runId && intent.runId !== current?.activeRun?.id) || intent.seasonKey !== key || current?.actions.some(action => action.actionId === id)) continue
      marks.add(frontier + 1)
      while (marks.has(frontier + 1)) frontier++
    }
    return frontier
  }
  const markOneMore = () => {
    if (otherPending.current || (trustedTotal !== null && projectedFrontier() >= trustedTotal)) return
    const current = queryClient.getQueryData<typeof projection>(queryKeys.tracking(itemId))
    const actionId = crypto.randomUUID()
    intents.current.set(actionId, { itemId, runId: current?.activeRun?.id ?? '', seasonKey: current?.activeRun?.activeSeasonKey ?? (anime ? 'anime:main' : 's:1') })
    refresh()
    send({ type: 'mark_next', actionId })
  }
  const applyTarget = (type: 'mark_only' | 'mark_through') => {
    const episode = Number(targetEpisode)
    if (!Number.isSafeInteger(episode) || episode < 1 || episode > 10_000) {
      setError('Enter an episode number from 1 to 10,000.')
      return
    }
    send({ type, actionId: crypto.randomUUID(), season: browseSeason, episode })
  }
  useEffect(() => { selectedRowRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [targetEpisode])
  useEffect(() => {
    if (expanded && !targetEpisode) episodeListRef.current?.querySelector<HTMLElement>(`[data-episode="${projection?.frontier || 1}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [expanded, browseSeason, episodeMap, projection?.frontier, targetEpisode])
  const reachedTitle = episodeMap[activeSeason]?.find(row => row.number === projection?.frontier)?.name
  const complete = trustedTotal !== null && !!projection?.tracked && projection.frontier >= trustedTotal
  const startNewRun = () => send({ type: 'start_new_run', actionId: crypto.randomUUID() })
  const activateSeason = () => send({ type: 'activate_season', actionId: crypto.randomUUID(), season: browseSeason })

  if (tracking.isLoading) return <div className="cmd-series-progress-compact" aria-label="Loading series tracking">Loading progress…</div>
  if (tracking.isError || !projection) return <div className="cmd-series-progress-compact"><span role="alert">Could not load series tracking.</span><button type="button" onClick={() => void tracking.refetch()}>Retry</button></div>

  const watched = trustedTotal === null ? 0 : Math.max(0, Math.min(projection.watchedCount, trustedTotal))
  const percent = trustedTotal === null ? 0 : Math.round(watched / trustedTotal * 100)

  return <>
    <div className="cmd-tracker">
      <div className="cmd-tracker-readout"><div><button type="button" className="cmd-tracker-position" aria-expanded={expanded} aria-controls={`series-tracking-${itemId}`} onClick={() => setExpanded(value => !value)}><span aria-live="polite">{anime ? '' : `S${activeSeason} · `}Episode {projection.frontier}{trustedTotal !== null ? ` of ${trustedTotal}` : ''}</span><ChevronDown size={13} /></button>
          {reachedTitle && projection.frontier > 0 && <div className="cmd-tracker-secondary">{reachedTitle}</div>}
          {projection.legacyPosition && <div className="cmd-tracker-secondary">Saved position{projection.legacyPosition.season ? ` S${projection.legacyPosition.season}` : ''}{projection.legacyPosition.episode !== null ? ` · E${projection.legacyPosition.episode}` : ''} (legacy)</div>}</div>
          <button type="button" className="cmd-tracker-increment" onClick={markOneMore} disabled={otherPending.current > 0 || (trustedTotal !== null && projectedFrontier() >= trustedTotal)} aria-label={`Mark episode ${projection.frontier + 1} watched`}>+1</button>
        </div>
        {trustedTotal !== null && <div className="cmd-tracker-progress"><div className="cmd-tracker-progress-rail" role="progressbar" aria-label="Episodes watched" aria-valuemin={0} aria-valuemax={trustedTotal} aria-valuenow={watched} aria-valuetext={`${projection.watchedCount} of ${trustedTotal} episodes watched`}><div className="cmd-tracker-progress-fill" style={{ width: `${percent}%` }} /></div><span className="cmd-tracker-progress-percent" aria-hidden="true">{percent}%</span></div>}
        <div className="cmd-tracker-actions">
          {confirmNewRun ? <div className="cmd-tracker-confirm" role="group" aria-label="Confirm starting a new viewing"><span className="cmd-tracker-confirm-copy"><RotateCcw size={13} aria-hidden="true" /> Start fresh?</span><span className="cmd-tracker-confirm-actions"><button type="button" onClick={() => setConfirmNewRun(false)}>Cancel</button><button type="button" className="cmd-tracker-confirm-start" onClick={startNewRun}>Start</button></span></div> : <>
            <button type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded} aria-controls={`series-tracking-${itemId}`}>Episodes <ChevronDown size={13} aria-hidden="true" /></button>
            <span className="cmd-tracker-viewing-actions"><button type="button" disabled={!projection.tracked} onClick={() => complete ? void startNewRun() : setConfirmNewRun(true)}><RotateCcw size={13} aria-hidden="true" />New viewing</button>
            {selectedUndoTarget && mostRecent?.type === 'start_new_run' && <button type="button" onClick={() => void undo(selectedUndoTarget)}><RotateCcw size={13} aria-hidden="true" />Undo new viewing</button>}</span>
          </>}
        </div>
        {expanded && <div id={`series-tracking-${itemId}`} className="cmd-tracker-guide">
          {!anime && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Browse seasons">
            {seasonOptions.map(season => <SeasonTab key={season} label={`S${season}`} isActive={browseSeason === season} onClick={() => { setBrowseSeason(season); setTargetEpisode('') }} />)}
            {browseSeason !== activeSeason && <button type="button" className="cmd-progress-step" onClick={activateSeason}>Activate S{browseSeason}</button>}
          </div>}
          {browseSeason !== activeSeason && <p className="text-xs text-muted-foreground">Browsing S{browseSeason}; activate it to change watched episodes.</p>}
          {(episodeMap[browseSeason] ?? []).length > 0 ? <div ref={episodeListRef} className="cmd-tracker-episodes" aria-label={`Episodes in season ${browseSeason}`}>
            {(episodeMap[browseSeason] ?? []).map(row => {
              const watched = browsedMarks.includes(row.number), selected = targetEpisode === String(row.number)
              const current = browseSeason === activeSeason && projection.frontier > 0 && row.number === projection.frontier
              return <div key={row.number} data-episode={row.number} ref={selected ? selectedRowRef : undefined} className={cn('cmd-tracker-episode', selected && 'is-expanded', current && 'is-current', watched && 'is-watched')}>
                <button type="button" aria-expanded={selected} aria-label={`Episode ${row.number}${watched ? ', watched' : ''}`} onClick={() => setTargetEpisode(selected ? '' : String(row.number))}>
                  <span className="cmd-tracker-check" aria-hidden="true">{watched ? '✓' : '○'}</span><span className="cmd-tracker-number">E{row.number}</span><span className="cmd-tracker-name">{row.name || `Episode ${row.number}`}</span>{current && <span className="cmd-tracker-current">Current</span>}
                </button>
                {selected && <div className="cmd-tracker-row-actions">{watched ? <button type="button" disabled={browseSeason !== activeSeason} onClick={() => send({ type: 'unmark', actionId: crypto.randomUUID(), season: browseSeason, episode: row.number })}>Unmark E{row.number}</button> : <><button type="button" disabled={browseSeason !== activeSeason} onClick={() => applyTarget('mark_through')}>Through E{row.number}</button><button type="button" disabled={browseSeason !== activeSeason} onClick={() => applyTarget('mark_only')}>Only E{row.number}</button></>}
                  {selectedUndoTarget && mostRecent?.payload?.seasonKey === browseKey && mostRecent?.payload?.episode === row.number && <button type="button" onClick={() => void undo(selectedUndoTarget)}>Undo last action</button>}</div>}
              </div>
            })}
          </div> : <div className="cmd-series-progress-manual" role="group" aria-label="Mark episodes watched">
            <label htmlFor={`series-target-${itemId}`}>Episode</label><input id={`series-target-${itemId}`} type="number" min={1} max={10000} inputMode="numeric" value={targetEpisode} onChange={event => setTargetEpisode(event.target.value)} />
            <button type="button" onClick={() => applyTarget('mark_only')} disabled={browseSeason !== activeSeason || !targetEpisode}>Only</button><button type="button" onClick={() => applyTarget('mark_through')} disabled={browseSeason !== activeSeason || !targetEpisode}>Through</button><button type="button" disabled={!projection.tracked || !targetEpisode || !Number.isSafeInteger(Number(targetEpisode)) || Number(targetEpisode) < 1 || Number(targetEpisode) > 10000 || browseSeason !== activeSeason} onClick={() => send({ type: 'unmark', actionId: crypto.randomUUID(), season: browseSeason, episode: Number(targetEpisode) })}>Unmark</button>
            {selectedUndoTarget && mostRecent?.type !== 'start_new_run' && <button type="button" onClick={() => void undo(selectedUndoTarget)}>Undo last action</button>}
          </div>}
        </div>}
      {(error || retryCommands.length > 0) && <div className="flex flex-wrap items-center gap-2" role="alert"><span>{error || 'A tracking action needs retry.'}</span>{retryCommands.map(command => <button key={command.actionId} type="button" onClick={() => command.type === 'undo' && command.targetActionId === completionUndoTarget ? runCompletionUndo(command) : void perform(command)}>Retry {command.actionId}</button>)}</div>}
    </div>
    {projection.tracked ? <div ref={completionClusterRef} className="cmd-detail-history" aria-label="Total times" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dismissCompletion() }}>
      <button type="button" className="cmd-detail-count-value" aria-label="Correct completion count" disabled={countMutation.isPending} onClick={() => { setCountDraft(projection.completionCount == null ? '' : String(projection.completionCount)); setEditingCount(true) }}>{projection.completionCount === null ? `Unknown total · ${projection.explicitCompletionCount} explicit logs` : projection.completionCount === 0 ? 'No completions logged' : projection.completionCount === 1 ? 'Watched once' : projection.completionCount === 2 ? 'Watched twice' : `Watched ${projection.completionCount} times`} <Pencil size={13} aria-hidden="true" /></button>
      {editingCount && <form className="cmd-detail-count-editor" onSubmit={event => { event.preventDefault(); if (countMutation.isPending) return; const value = Number(countDraft); if (!/^\d+$/.test(countDraft.trim()) || !Number.isSafeInteger(value)) { setCountError('Enter a whole number of zero or more.'); return } void countMutation.mutateAsync({ id: itemId, consumptionCount: value }).then(async () => { await tracking.refetch(); setEditingCount(false); setCountError('') }).catch(() => setCountError('Could not save total. Retry or check the number of explicit completions.')) }}><label className="sr-only" htmlFor={`tracked-count-${itemId}`}>Total times</label><input id={`tracked-count-${itemId}`} type="number" min="0" value={countDraft} disabled={countMutation.isPending} onChange={event => { setCountDraft(event.target.value); setCountError('') }} /><button type="submit" disabled={countMutation.isPending}>Save</button><button type="button" disabled={countMutation.isPending} onClick={() => { setEditingCount(false); setCountError('') }}>Cancel</button>{countError && <span role="alert">{countError}</span>}</form>}
      {completionUndoTarget && completionVisible && <button type="button" className="cmd-detail-completion-undo" aria-label="Undo completion" aria-disabled={completionUndoPending} onClick={() => runCompletionUndo(retryCommands.find(command => command.type === 'undo' && command.targetActionId === completionUndoTarget) ?? { itemId, type: 'undo', actionId: crypto.randomUUID(), targetActionId: completionUndoTarget })}><RotateCcw size={13} aria-hidden="true" /> Undo</button>}
      <button type="button" className="cmd-detail-completion-log" onClick={() => send({ type: 'log_completion', actionId: crypto.randomUUID() })}><span aria-hidden="true">+</span> Log completion</button>
    </div> : countControl}
  </>
}

// ─── Anime ───────────────────────────────────────────────────────────────────

export function AnimeProgressField(props: ProgressFieldProps & { countControl?: ReactNode }) {
  return <TrackedSeriesProgressField {...props} anime />
}
