import { useEffect, useMemo, useState } from 'react'
import { BookOpen, ChevronDown, Minus, Play, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { useSagaApi } from '@/lib/libraryRuntime'
import { useProgressUpdate } from '@/lib/queryhooks'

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

const progressBarVariants = cva(
  "h-full rounded-full transition-all duration-300",
  {
    variants: {
      accent: {
        primary: "bg-primary",
        blue: "bg-blue-400",
        pink: "bg-pink-400",
      },
    },
    defaultVariants: {
      accent: "primary",
    },
  },
)

const guideButtonVariants = cva(
  "h-8 min-w-[2rem] rounded-md border text-center text-xs transition-colors",
  {
    variants: {
      state: {
        current: "border-emerald-400 bg-emerald-500/20 text-emerald-300 font-medium",
        watched: "border-primary/40 bg-primary/60 text-primary-foreground",
        unwatched: "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground",
      },
    },
    defaultVariants: {
      state: "unwatched",
    },
  },
)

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

// ─── Shared Progress Bar ─────────────────────────────────────────────────────

function ProgressBar({
  current,
  total,
  accent = 'primary',
}: {
  current: number
  total: number | null
  accent?: 'primary' | 'blue' | 'pink'
}) {
  const pct = total ? Math.round((current / total) * 100) : 0
  return (
    <div>
      <div className="h-[3px] rounded-full bg-secondary overflow-hidden">
        <div
          className={progressBarVariants({ accent })}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

// ─── Guide Button ─────────────────────────────────────────────────────────────

export type { VariantProps as GuideButtonVariantProps }

export function GuideButton({
  ep,
  state,
  label,
  onClick,
}: {
  ep: number
  state?: 'watched' | 'current' | 'unwatched'
  label?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label ?? String(ep)}
      className={guideButtonVariants({ state })}
      aria-current={state === 'current' ? 'step' : undefined}
      aria-pressed={state === 'current'}
    >
      {ep}
    </button>
  )
}

function ProgressStepper({
  label,
  current,
  total,
  name,
  onDecrease,
  onIncrease,
  onToggle,
  expanded,
  guideId,
  decreaseDisabled = false,
  increaseDisabled = false,
}: {
  label: string
  current: number
  total: number | null
  name?: string
  onDecrease: () => void
  onIncrease: () => void
  onToggle: () => void
  expanded: boolean
  guideId: string
  decreaseDisabled?: boolean
  increaseDisabled?: boolean
}) {
  return (
    <div className="cmd-progress-summary">
      <button type="button" className="cmd-progress-step" onClick={onDecrease} disabled={decreaseDisabled} aria-label={`Decrease ${label.toLowerCase()}`} title={`Previous ${label.toLowerCase()}`}>
        <Minus size={15} />
      </button>
      <button type="button" className="cmd-progress-summary-main" onClick={onToggle} aria-expanded={expanded} aria-controls={guideId}>
        <span className="cmd-progress-summary-label">{label}</span>
        <strong>{current}{total != null ? ` / ${total}` : ''}</strong>
        {name && <span className="cmd-progress-summary-name">{name}</span>}
        <ChevronDown className={cn('cmd-progress-disclosure-icon', expanded && 'rotate-180')} size={14} aria-hidden="true" />
      </button>
      <button type="button" className="cmd-progress-step" onClick={onIncrease} disabled={increaseDisabled} aria-label={`Increase ${label.toLowerCase()}`} title={label.startsWith('Chapter') ? 'Advance to next chapter' : `Advance to next ${label.toLowerCase()}`}>
        <Plus size={15} />
      </button>
    </div>
  )
}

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

// ─── Movies ──────────────────────────────────────────────────────────────────
// Movies: no progress card. Status change IS the progress.
// This export exists as a no-op placeholder — component not rendered in practice.

export function MovieProgressField() {
  return null
}

// ─── Books ───────────────────────────────────────────────────────────────────

export function BookProgressField({ itemId, details }: ProgressFieldProps) {
  const progressUpdate = useProgressUpdate()
  const [expanded, setExpanded] = useState(false)
  const [currentPage, setCurrentPage] = useState(details.currentPage ?? 0)
  const [totalPages, setTotalPages] = useState(details.totalPages ?? null)
  const [currentChapter, setCurrentChapter] = useState(details.currentChapter ?? null)
  const [totalChapters, setTotalChapters] = useState(details.totalChapters ?? null)

  useEffect(() => {
    setCurrentPage(details.currentPage ?? 0)
    setTotalPages(details.totalPages ?? null)
    setCurrentChapter(details.currentChapter ?? null)
    setTotalChapters(details.totalChapters ?? null)
  }, [details.currentPage, details.totalPages, details.currentChapter, details.totalChapters])

  const save = async (next: { currentPage: number; totalPages: number | null; currentChapter: number | null; totalChapters: number | null }) => {
    try {
      await progressUpdate.mutateAsync({
        itemId,
        category: 'books',
        currentPage: next.currentPage,
        ...(next.totalPages != null ? { totalPages: next.totalPages } : {}),
        ...(next.currentChapter != null ? { currentChapter: next.currentChapter } : {}),
        ...(next.totalChapters != null ? { totalChapters: next.totalChapters } : {}),
      })
    } catch { toast.error('Could not save progress') }
  }

  // Build chapter grid
  const chapterCount = totalChapters ?? 0
  const currentCh = Math.min(totalChapters ?? Number.MAX_SAFE_INTEGER, Math.max(1, currentChapter ?? 1))
  const chapterOptions = Array.from(
    { length: Math.max(chapterCount, Math.min(currentCh + 5, 30), 1) },
    (_, i) => i + 1,
  )

  const saveChapter = (next: number) => {
    const clamped = Math.min(totalChapters ?? Number.MAX_SAFE_INTEGER, Math.max(1, next))
    if (clamped === currentCh) return
    setCurrentChapter(clamped)
    save({ currentPage, totalPages, currentChapter: clamped, totalChapters })
  }

  return (
    <div className="cmd-progress-field">
      <div className="cmd-progress-field-head"><span><BookOpen size={14} /> Reading</span></div>
      <ProgressStepper
        label="Chapter"
        current={currentCh}
        total={totalChapters}
        onDecrease={() => saveChapter(currentCh - 1)}
        onIncrease={() => saveChapter(currentCh + 1)}
        onToggle={() => setExpanded(value => !value)}
        expanded={expanded}
        guideId="book-progress-guide"
        decreaseDisabled={currentCh <= 1}
        increaseDisabled={totalChapters != null && currentCh >= totalChapters}
      />
      {expanded && (
        <div id="book-progress-guide" className="cmd-progress-guide">
        {/* Progress bar — only when total is known */}
        {totalPages && (
          <ProgressBar current={currentPage} total={totalPages} accent="blue" />
        )}

        {/* Chapter guide */}
        {chapterOptions.length > 0 && (
          <div>
            <p className="text-[10px] text-muted-foreground mb-2 font-medium uppercase tracking-wider">
              Chapters {totalChapters ? `(of ${totalChapters})` : ''}
            </p>
            <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto">
              {chapterOptions.map(ch => {
                const isCurrent = ch === currentCh
                const isWatched = ch < currentCh
                return (
                  <GuideButton
                    key={ch}
                    ep={ch}
                    state={isCurrent ? 'current' : isWatched ? 'watched' : 'unwatched'}
                    onClick={() => { setCurrentChapter(ch); save({ currentPage, totalPages, currentChapter: ch, totalChapters }) }}
                  />
                )
              })}
            </div>
          </div>
        )}
        </div>
      )}
    </div>
  )
}

// ─── Series ──────────────────────────────────────────────────────────────────

export function SeriesProgressField({ itemId, details, externalIds = [] }: ProgressFieldProps) {
  const api = useSagaApi()
  const progressUpdate = useProgressUpdate()
  const [expanded, setExpanded] = useState(false)
  const [season, setSeason] = useState(details.season ?? 1)
  const [episode, setEpisode] = useState(details.episode ?? 1)
  const [episodeMap, setEpisodeMap] = useState<Record<number, { number: number; name?: string }[]>>({})

  const tvmazeId = externalIds.find(e => e.source === 'tvmaze')?.externalId

  useEffect(() => {
    setSeason(details.season ?? 1)
    setEpisode(details.episode ?? 1)
  }, [itemId, details.season, details.episode])

  // Fetch episode list from TVMaze
  useEffect(() => {
    let cancelled = false
    setEpisodeMap({})
    if (!tvmazeId) return () => { cancelled = true }
    api.tvMazeEpisodes(tvmazeId)
      .then(data => {
        if (cancelled || !data?.episodes) return
        const grouped: Record<number, { number: number; name?: string }[]> = {}
        for (const ep of data.episodes) {
          if (!grouped[ep.season]) grouped[ep.season] = []
          grouped[ep.season].push({ number: ep.number, name: ep.name })
        }
        setEpisodeMap(grouped)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [itemId, tvmazeId])

  const seasonOptions = useMemo(() => {
    const fromApi = Object.keys(episodeMap).map(Number).sort((a, b) => a - b)
    const fromDetails = Array.from({ length: Math.max(details.totalSeasons ?? 0, 0) }, (_, i) => i + 1)
    return [...new Set([...fromApi, ...fromDetails, season, 1])].sort((a, b) => a - b)
  }, [details.totalSeasons, episodeMap, season])

  const guidedEpisodes = useMemo(
    () => (episodeMap[season] ?? []).map(ep => ep.number).sort((a, b) => a - b),
    [episodeMap, season],
  )

  const totalInSeason = guidedEpisodes.length || (seasonOptions.length === 1 ? details.totalEpisodes ?? null : null)
  const seasonIndex = seasonOptions.indexOf(season)
  const previousSeason = seasonIndex > 0 ? seasonOptions[seasonIndex - 1] : null
  const nextSeason = seasonIndex >= 0 && seasonIndex < seasonOptions.length - 1 ? seasonOptions[seasonIndex + 1] : null
  const firstKnownEpisode = guidedEpisodes[0] ?? 1
  const lastKnownEpisode = guidedEpisodes[guidedEpisodes.length - 1] ?? null
  const lastBoundary = lastKnownEpisode ?? totalInSeason
  const previousKnownEpisode = guidedEpisodes
    .filter(number => number < episode)
    .pop() ?? null
  const nextKnownEpisode = guidedEpisodes.find(number => number > episode) ?? null

  const save = async (nextSeason = season, nextEpisode = episode) => {
    try {
      await progressUpdate.mutateAsync({ itemId, category: 'series', season: nextSeason, episode: nextEpisode })
    } catch { toast.error('Could not save progress') }
  }

  const handleSeasonChange = (newSeason: number) => {
    const nextEpisode = episodeMap[newSeason]?.[0]?.number ?? 1
    setSeason(newSeason)
    setEpisode(nextEpisode)
    save(newSeason, nextEpisode)
  }

  return (
    <div className="cmd-progress-field">
      <div className="cmd-progress-field-head"><span><Play size={14} /> Progress</span></div>
      <ProgressStepper
        label={`Episode · S${season}`}
        current={episode}
        total={totalInSeason}
        name={episodeMap[season]?.find(row => row.number === episode)?.name}
        onDecrease={() => {
          if (guidedEpisodes.length > 0 && previousKnownEpisode != null) {
            setEpisode(previousKnownEpisode)
            save(season, previousKnownEpisode)
          } else if (guidedEpisodes.length === 0 && episode > 1) {
            const next = episode - 1
            if (next !== episode) { setEpisode(next); save(season, next) }
          } else if (previousSeason) {
            const previousEpisodes = episodeMap[previousSeason] ?? []
            const previousEpisode = previousEpisodes.reduce((last, current) => Math.max(last, current.number), 1)
            setSeason(previousSeason)
            setEpisode(previousEpisode)
            save(previousSeason, previousEpisode)
          }
        }}
        onIncrease={() => {
          if (guidedEpisodes.length > 0 && nextKnownEpisode != null) {
            setEpisode(nextKnownEpisode)
            save(season, nextKnownEpisode)
          } else if (guidedEpisodes.length > 0 && nextSeason) {
            const nextEpisode = episodeMap[nextSeason]?.[0]?.number ?? 1
            setSeason(nextSeason)
            setEpisode(nextEpisode)
            save(nextSeason, nextEpisode)
          } else if (guidedEpisodes.length === 0) {
            if (lastBoundary != null && episode >= lastBoundary) return
            const next = episode + 1
            setEpisode(next)
            save(season, next)
          }
        }}
        onToggle={() => setExpanded(value => !value)}
        expanded={expanded}
        guideId="series-progress-guide"
        decreaseDisabled={(guidedEpisodes.length > 0 ? previousKnownEpisode == null : episode <= firstKnownEpisode) && !previousSeason}
        increaseDisabled={(guidedEpisodes.length > 0 ? nextKnownEpisode == null : lastBoundary != null && episode >= lastBoundary) && !nextSeason}
      />
      {expanded && (
        <div id="series-progress-guide" className="cmd-progress-guide">
        {/* Progress bar */}
        {totalInSeason && (
          <ProgressBar
            current={guidedEpisodes.filter(number => number <= episode).length || 1}
            total={totalInSeason}
          />
        )}

        {/* Season tabs */}
        {seasonOptions.length > 1 && (
          <div className="flex gap-1 flex-wrap">
            {seasonOptions.map(s => (
              <SeasonTab
                key={s}
                label={`S${s}${episodeMap[s] ? ` ${episodeMap[s].length}eps` : ''}`}
                isActive={s === season}
                onClick={() => handleSeasonChange(s)}
              />
            ))}
          </div>
        )}

        {/* Episode guide */}
        {guidedEpisodes.length > 0 && (
          <div>
            <p className="text-[10px] text-muted-foreground mb-2 font-medium uppercase tracking-wider">
              Episodes {guidedEpisodes.length > 0 ? `(${guidedEpisodes.length} known)` : ''}
            </p>
            <div className="grid grid-cols-8 gap-1.5 max-h-40 overflow-y-auto">
              {guidedEpisodes.map(ep => {
                const meta = episodeMap[season]?.find(row => row.number === ep)
                const isCurrent = ep === episode
                const isWatched = ep < episode
                return (
                  <GuideButton
                    key={ep}
                    ep={ep}
                    state={isCurrent ? 'current' : isWatched ? 'watched' : 'unwatched'}
                    label={meta?.name ?? `Episode ${ep}`}
                    onClick={() => { setEpisode(ep); save(season, ep) }}
                  />
                )
              })}
            </div>
          </div>
        )}
        </div>
      )}
    </div>
  )
}

// ─── Anime ───────────────────────────────────────────────────────────────────

export function AnimeProgressField({ itemId, details }: ProgressFieldProps) {
  const progressUpdate = useProgressUpdate()
  const [expanded, setExpanded] = useState(false)
  const [episode, setEpisode] = useState(details.episode ?? 1)
  const [totalEpisodes, setTotalEpisodes] = useState(details.totalEpisodes ?? null)


  useEffect(() => {
    setEpisode(details.episode ?? 1)
    setTotalEpisodes(details.totalEpisodes ?? null)
  }, [itemId, details.episode, details.totalEpisodes])


  const displayTotal = totalEpisodes
  const saveEpisode = async (ep: number) => {
    try {
      await progressUpdate.mutateAsync({ itemId, category: 'anime', episode: ep })
    } catch { toast.error('Could not save episode') }
  }

  const episodeOptions = displayTotal
    ? Array.from({ length: displayTotal }, (_, i) => i + 1)
    : Array.from({ length: Math.max(episode + 5, 20) }, (_, i) => i + 1)
  const atMinimum = episode <= 1
  const atMaximum = displayTotal != null && episode >= displayTotal

  return (
    <div className="cmd-progress-field">
      <div className="cmd-progress-field-head"><span><Play size={14} /> Watching</span></div>
      <ProgressStepper
        label="Episode"
        current={episode}
        total={displayTotal}
        
        onDecrease={() => {
          if (atMinimum) return
          const next = episode - 1
          setEpisode(next)
          saveEpisode(next)
        }}
        onIncrease={() => {
          if (atMaximum) return
          const next = displayTotal ? Math.min(displayTotal, episode + 1) : episode + 1
          setEpisode(next)
          saveEpisode(next)
        }}
        onToggle={() => setExpanded(value => !value)}
        expanded={expanded}
        guideId="anime-progress-guide"
        decreaseDisabled={atMinimum}
        increaseDisabled={atMaximum}
      />
      {expanded && (
        <div id="anime-progress-guide" className="cmd-progress-guide">
        {/* Progress bar */}
        {displayTotal && (
          <ProgressBar current={episode} total={displayTotal} accent="pink" />
        )}

        {/* Episode guide */}
        {episodeOptions.length > 0 && (
          <div>
            <p className="text-[10px] text-muted-foreground mb-2 font-medium uppercase tracking-wider">
              Episode guide {displayTotal ? `(${displayTotal} eps)` : ''}
            </p>
            <div className="grid grid-cols-8 gap-1.5 max-h-40 overflow-y-auto">
              {episodeOptions.map((ep: number) => {
                const isCurrent = ep === episode
                const isWatched = displayTotal ? ep < episode : false
                return (
                  <GuideButton
                    key={ep}
                    ep={ep}
                    state={isCurrent ? 'current' : isWatched ? 'watched' : 'unwatched'}
                    label={`Episode ${ep}`}
                    onClick={() => { setEpisode(ep); saveEpisode(ep) }}
                  />
                )
              })}
            </div>
          </div>
        )}
        </div>
      )}
    </div>
  )
}
