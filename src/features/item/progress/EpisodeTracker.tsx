import { useEffect, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { FunctionArgs } from 'convex/server'
import { ChevronDown, RotateCcw, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { plural } from '@/lib/format'
import './progress.css'

type Command = FunctionArgs<typeof api.progress.episodeCommand>['command']
type Guide = {
  seasons: { season: number; episodeOrder: number | null }[]
  episodes: { season: number; number: number; name: string }[]
}
type Range = { from: number; to: number }

const isMarked = (ranges: Range[], episode: number) =>
  ranges.some((range) => range.from <= episode && episode <= range.to)
const frontierOf = (ranges: Range[]) => (ranges[0]?.from === 1 ? ranges[0].to : 0)
const countOf = (ranges: Range[]) => ranges.reduce((sum, range) => sum + range.to - range.from + 1, 0)

/** Series and anime: mark episodes in the current viewing. Series browse seasons and episode names from TVmaze. */
export function EpisodeTracker({
  id,
  category,
  source,
  totalEpisodes,
  totalSeasons,
}: {
  id: Id<'items'>
  category: 'series' | 'anime'
  source: { provider: string; id: string } | null
  totalEpisodes?: number
  totalSeasons?: number
}) {
  const viewing = useQuery(api.progress.viewing, { id })
  const send = useMutation(api.progress.episodeCommand)
  const loadGuide = useAction(api.providers.index.guide)
  const [guide, setGuide] = useState<Guide | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [browse, setBrowse] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [confirmNew, setConfirmNew] = useState(false)
  const [busy, setBusy] = useState(false)

  const hasGuide = category === 'series' && source?.provider === 'tvmaze'
  useEffect(() => {
    if (!hasGuide) return
    let current = true
    void loadGuide({ itemId: id })
      .then((value) => {
        if (current) setGuide(value)
      })
      .catch(() => {
        /* names are optional */
      })
    return () => {
      current = false
    }
  }, [hasGuide, id, loadGuide])

  const run = async (command: Command) => {
    setBusy(true)
    try {
      await send({ id, command })
    } catch (cause) {
      toast.error(
        cause instanceof Error && !cause.message.includes('[CONVEX') ? cause.message : 'Could not save that change',
      )
    } finally {
      setBusy(false)
    }
  }

  if (viewing === undefined) return <div className="tracker">Loading progress…</div>
  const season = category === 'anime' ? 1 : (viewing?.season ?? 1)
  const shown = category === 'anime' ? 1 : (browse ?? season)
  const marks = (seasonNumber: number) => viewing?.marks.find((entry) => entry.season === seasonNumber)?.ranges ?? []
  const watched = frontierOf(marks(season))
  const total =
    category === 'anime'
      ? (totalEpisodes ?? null)
      : (guide?.seasons.find((row) => row.season === season)?.episodeOrder ?? null)
  const percent = total ? Math.round((Math.min(countOf(marks(season)), total) / total) * 100) : 0
  const seasonNumbers =
    category === 'anime'
      ? []
      : [
          ...new Set([
            1,
            season,
            ...(guide?.seasons.map((row) => row.season) ?? []),
            ...Array.from({ length: Math.min(totalSeasons ?? 0, 100) }, (_, i) => i + 1),
          ]),
        ].sort((a, b) => a - b)
  const rows = (guide?.episodes ?? []).filter((row) => row.season === shown).sort((a, b) => a.number - b.number)
  const typedNumber = Number(typed)
  const typedValid = Number.isSafeInteger(typedNumber) && typedNumber >= 1 && typedNumber <= 10_000
  const target = (episode: number) => (category === 'anime' ? { episode } : { episode, season: shown })

  return (
    <div className="tracker">
      <div className="tracker-readout">
        <div>
          <button
            type="button"
            className="tracker-position"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            <span aria-live="polite">
              {category === 'series' ? `S${season} · ` : ''}Episode {watched}
              {total !== null ? ` of ${total}` : ''}
            </span>
            <ChevronDown size={13} />
          </button>
          {viewing && viewing.number > 1 && <span className="tracker-secondary"> Viewing {viewing.number}</span>}
        </div>
        <button
          type="button"
          className="tracker-increment"
          disabled={busy || (total !== null && countOf(marks(season)) >= total)}
          aria-label="Mark next episode watched"
          onClick={() => void run({ type: 'next' })}
        >
          +1
        </button>
      </div>
      {total !== null && (
        <div className="tracker-progress">
          <div
            className="tracker-progress-rail"
            role="progressbar"
            aria-label="Episodes watched"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={Math.min(countOf(marks(season)), total)}
          >
            <div className="tracker-progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <span className="tracker-progress-percent">{percent}%</span>
        </div>
      )}
      <div className="tracker-actions">
        {confirmNew ? (
          <div className="tracker-confirm" role="group" aria-label="Confirm starting a new viewing">
            <span className="tracker-confirm-copy">
              <RotateCcw size={13} />
              Start fresh?
            </span>
            <span className="tracker-confirm-actions">
              <button type="button" onClick={() => setConfirmNew(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="tracker-confirm-start"
                disabled={busy}
                onClick={() => {
                  setConfirmNew(false)
                  void run({ type: 'newViewing' })
                }}
              >
                Start new viewing
              </button>
            </span>
          </div>
        ) : (
          <>
            <span className="tracker-secondary">
              {viewing
                ? plural(countOf(viewing.marks.flatMap((entry) => entry.ranges)), 'episode') + ' marked'
                : 'Nothing marked yet'}
            </span>
            <span className="tracker-viewing-actions">
              <button type="button" disabled={busy || !viewing} onClick={() => void run({ type: 'undo' })}>
                <Undo2 size={13} />
                Undo
              </button>
              <button type="button" disabled={busy || !viewing?.marks.length} onClick={() => setConfirmNew(true)}>
                <RotateCcw size={13} />
                New viewing
              </button>
            </span>
          </>
        )}
      </div>
      {expanded && (
        <div className="tracker-guide">
          {seasonNumbers.length > 1 && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Browse seasons">
              {seasonNumbers.map((value) => (
                <button key={value} type="button" aria-pressed={value === shown} onClick={() => setBrowse(value)}>
                  {value === shown ? <strong>S{value}</strong> : `S${value}`}
                </button>
              ))}
            </div>
          )}
          {rows.length > 0 && (
            <div className="tracker-episodes" aria-label={`Episodes in season ${shown}`}>
              {rows.map((row) => {
                const watchedRow = isMarked(marks(shown), row.number)
                return (
                  <div
                    key={row.number}
                    className={`tracker-episode${selected === row.number ? ' is-expanded' : ''}${watchedRow ? ' is-watched' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelected((current) => (current === row.number ? null : row.number))}
                    >
                      <span className="tracker-check" aria-hidden="true">
                        {watchedRow ? '✓' : ''}
                      </span>
                      <span className="tracker-number">{row.number}</span>
                      <span className="tracker-name">{row.name}</span>
                    </button>
                    {selected === row.number && (
                      <div className="tracker-row-actions">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void run({ type: 'through', ...target(row.number) })}
                        >
                          Mark through here
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void run({ type: watchedRow ? 'unmark' : 'only', ...target(row.number) })}
                        >
                          {watchedRow ? 'Unmark' : 'Mark only this'}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <form className="tracker-row-actions" onSubmit={(event) => event.preventDefault()}>
            <label className="sr-only" htmlFor={`episode-${id}`}>
              Episode number
            </label>
            <input
              id={`episode-${id}`}
              className="w-24 rounded border border-border bg-background p-1.5"
              inputMode="numeric"
              placeholder="Episode #"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
            <button
              type="button"
              disabled={busy || !typedValid}
              onClick={() => void run({ type: 'through', ...target(typedNumber) })}
            >
              Mark through
            </button>
            <button
              type="button"
              disabled={busy || !typedValid}
              onClick={() => void run({ type: 'only', ...target(typedNumber) })}
            >
              Mark only
            </button>
            <button
              type="button"
              disabled={busy || !typedValid}
              onClick={() => void run({ type: 'unmark', ...target(typedNumber) })}
            >
              Unmark
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
