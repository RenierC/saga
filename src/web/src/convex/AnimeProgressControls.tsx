import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, RotateCcw } from 'lucide-react'

export interface AnimeProgressAction {
  actionId: string
  type: string
  revision?: number
  reversesActionId?: string | null
}

export function AnimeProgressControls({ itemId, frontier, marks, totalEpisodes, completionCount, explicitCompletionCount, actions,
  pending = false, completionUndoPending = false, episodeDisabled = false, currentRevision, error, countControl, legacyPosition, movie = false, tracked, sessionCompletions = [], onNewViewing, onMarkNext, onManualAction, onLogCompletion, onUndo, onRetry }: {
  itemId: string
  frontier: number
  marks: number[]
  totalEpisodes: number | null
  completionCount: number | null
  explicitCompletionCount: number
  actions: AnimeProgressAction[]
  pending?: boolean
  completionUndoPending?: boolean
  episodeDisabled?: boolean
  currentRevision?: number
  error?: string
  countControl?: ReactNode
  legacyPosition?: { season: number | null; episode: number | null } | null
  movie?: boolean
  tracked?: boolean
  sessionCompletions?: string[]
  onNewViewing?: () => void
  onMarkNext: () => void
  onManualAction: (type: 'mark_only' | 'mark_through' | 'unmark', episode: number) => void
  onLogCompletion: () => void
  onUndo: (actionId: string) => void
  onRetry?: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [completionVisible, setCompletionVisible] = useState(false)
  const completionCluster = useRef<HTMLDivElement>(null)
  const dismissAfterPending = useRef(false)
  const [episode, setEpisode] = useState('')
  const reversed = new Set(actions.map(action => action.reversesActionId).filter((id): id is string => Boolean(id)))
  const latest = [...actions].sort((a, b) => (a.revision ?? actions.indexOf(a)) - (b.revision ?? actions.indexOf(b))).reverse()
    .find(action => action.type !== 'undo' && !reversed.has(action.actionId) && (currentRevision === undefined || action.revision === currentRevision))
  const latestCompletion = [...actions].reverse().find(action => action.type === 'log_completion' && sessionCompletions.includes(action.actionId) && !reversed.has(action.actionId))
  useEffect(() => {
    if (sessionCompletions.length > 0) setCompletionVisible(true)
  }, [sessionCompletions[sessionCompletions.length - 1]])
  useEffect(() => {
    if (!completionUndoPending && dismissAfterPending.current) {
      if (!error) setCompletionVisible(false)
      dismissAfterPending.current = false
    }
  }, [completionUndoPending, error])
  const dismissCompletion = () => {
    if (completionUndoPending) dismissAfterPending.current = true
    else if (!error) setCompletionVisible(false)
  }
  useEffect(() => {
    if (!completionVisible) return
    const outside = (event: PointerEvent) => {
      if (!completionCluster.current?.contains(event.target as Node)) dismissCompletion()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [completionVisible, completionUndoPending, error])
  const latestEpisode = latest && ['mark_next', 'mark_only', 'mark_through', 'unmark'].includes(latest.type) ? latest : undefined
  const watched = totalEpisodes === null ? marks.length : Math.min(marks.length, totalEpisodes)
  const percent = totalEpisodes ? Math.round(watched / totalEpisodes * 100) : 0
  const number = Number(episode)
  const validEpisode = Number.isSafeInteger(number) && number > 0 && number <= 10_000 && (totalEpisodes === null || number <= totalEpisodes)
  const countLabel = completionCount === null
    ? `Unknown total · ${explicitCompletionCount} explicit logs`
    : completionCount === 0 ? 'No completions logged' : completionCount === 1 ? 'Watched once' : completionCount === 2 ? 'Watched twice' : `Watched ${completionCount} times`
  const submit = (type: 'mark_only' | 'mark_through' | 'unmark') => {
    if (!validEpisode) return
    onManualAction(type, number)
    setEpisode('')
  }
  return <>
    {!movie && <div className="cmd-tracker"><div className="cmd-tracker-readout">
      <div><button type="button" className="cmd-tracker-position" aria-expanded={expanded} aria-controls={`anime-tracking-${itemId}`} onClick={() => setExpanded(value => !value)}>
        <span aria-live="polite">Episode {frontier}{totalEpisodes === null ? '' : ` of ${totalEpisodes}`}</span><ChevronDown size={13} />
      </button>{legacyPosition && <div className="cmd-tracker-secondary">Saved position{legacyPosition.season ? ` S${legacyPosition.season}` : ''}{legacyPosition.episode !== null ? ` · E${legacyPosition.episode}` : ''} (legacy)</div>}</div>
      <button type="button" className="cmd-tracker-increment" disabled={episodeDisabled || (totalEpisodes !== null ? frontier >= totalEpisodes : frontier >= 10_000)} aria-label={`Mark episode ${frontier + 1} watched`} onClick={onMarkNext}>+1</button>
    </div>
    {totalEpisodes !== null && totalEpisodes > 0 && <div className="cmd-tracker-progress"><div className="cmd-tracker-progress-rail" role="progressbar" aria-label="Episodes watched" aria-valuemin={0} aria-valuemax={totalEpisodes} aria-valuenow={watched} aria-valuetext={`${marks.length} of ${totalEpisodes} episodes watched`}><div className="cmd-tracker-progress-fill" style={{ width: `${percent}%` }} /></div><span className="cmd-tracker-progress-percent" aria-hidden="true">{percent}%</span></div>}
    <div className="cmd-tracker-actions">
      <button type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded} aria-controls={`anime-tracking-${itemId}`}>Episodes <ChevronDown size={13} aria-hidden="true" /></button>
      {latestEpisode && <button type="button" disabled={pending} onClick={() => onUndo(latestEpisode.actionId)}><RotateCcw size={13} aria-hidden="true" />Undo last action</button>}
      {onNewViewing && (confirm ? <div className="cmd-tracker-confirm" role="group" aria-label="Confirm starting a new viewing"><span className="cmd-tracker-confirm-copy"><RotateCcw size={13} aria-hidden="true" /> Start fresh?</span><span className="cmd-tracker-confirm-actions"><button type="button" disabled={pending} onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="cmd-tracker-confirm-start" disabled={pending} onClick={() => { setConfirm(false); onNewViewing() }}>Start</button></span></div> : <span className="cmd-tracker-viewing-actions"><button type="button" disabled={pending || !tracked} onClick={() => totalEpisodes !== null && totalEpisodes > 0 && frontier >= totalEpisodes ? onNewViewing() : setConfirm(true)}><RotateCcw size={13} aria-hidden="true" />New viewing</button>{latest?.type === 'start_new_run' && <button type="button" disabled={pending} onClick={() => onUndo(latest.actionId)}><RotateCcw size={13} aria-hidden="true" />Undo new viewing</button>}</span>)}
    </div>
    {expanded && <div id={`anime-tracking-${itemId}`} className="cmd-series-progress-manual" role="group" aria-label="Mark episodes watched">
      <label htmlFor={`anime-episode-${itemId}`}>Episode</label>
      <input id={`anime-episode-${itemId}`} type="number" min="1" max={totalEpisodes ?? 10_000} inputMode="numeric" value={episode} onChange={event => setEpisode(event.target.value)} />
      <button type="button" disabled={pending || episodeDisabled || !validEpisode} onClick={() => submit('mark_only')}>Only</button>
      <button type="button" disabled={pending || episodeDisabled || !validEpisode} onClick={() => submit('mark_through')}>Through</button>
      <button type="button" disabled={pending || episodeDisabled || !validEpisode || !marks.includes(number)} onClick={() => submit('unmark')}>Unmark</button>
      <div className="cmd-tracker-episodes" aria-label="Watched episodes">{marks.map(mark => <span key={mark}>E{mark} ✓ </span>)}</div>
    </div>}
    </div>}<div ref={completionCluster} className="cmd-detail-history" aria-label="Total times" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dismissCompletion() }}>{countControl ?? <span className="cmd-detail-count-value" aria-label="Completion count">{countLabel}</span>}
      <button type="button" disabled={pending} className="cmd-detail-completion-log" onClick={onLogCompletion}><span aria-hidden="true">+</span> {movie ? 'Log watch' : 'Log completion'}</button>
      {latestCompletion && completionVisible && <button type="button" className="cmd-detail-completion-undo" aria-disabled={pending} aria-label="Undo completion" onClick={() => { if (!pending) onUndo(latestCompletion.actionId) }}><RotateCcw size={13} aria-hidden="true" />Undo</button>}
    </div>
    {error && <p role="alert">{error}{onRetry && <button type="button" onClick={onRetry}>Retry last action</button>}</p>}
  </>
}
