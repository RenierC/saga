import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { FunctionArgs } from 'convex/server'
import { Check, ChevronDown, RotateCcw, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import type { ItemDoc } from '@/features/item/facts'
import { cn } from '@/lib/utils'
import { shortDate } from './parts'

type Command = FunctionArgs<typeof api.progress.episodeCommand>['command']
type Guide = {
  seasons: { season: number; episodeOrder: number | null }[]
  episodes: { season: number; number: number; name: string }[]
}
type Range = { from: number; to: number }

const isMarked = (ranges: Range[], episode: number) => ranges.some((r) => r.from <= episode && episode <= r.to)
const countOf = (ranges: Range[]) => ranges.reduce((sum, r) => sum + r.to - r.from + 1, 0)
const nextUnmarked = (ranges: Range[]) => {
  let episode = 1
  while (isMarked(ranges, episode)) episode++
  return episode
}

/** Series from TVmaze get season and episode names; everything else counts plain numbers. */
function useGuide(item: ItemDoc) {
  const loadGuide = useAction(api.providers.index.guide)
  const [guide, setGuide] = useState<Guide | null>(null)
  const hasGuide = item.category === 'series' && item.source?.provider === 'tvmaze'
  useEffect(() => {
    if (!hasGuide) return
    let current = true
    void loadGuide({ itemId: item._id })
      .then((value) => current && setGuide(value))
      .catch(() => {
        /* names are optional */
      })
    return () => {
      current = false
    }
  }, [hasGuide, item._id, loadGuide])
  return guide
}

/** Outlined so it reads as clickable: the episode list fold and New viewing. */
const quietButton =
  't-body inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-muted-foreground transition-colors duration-150 ease-out hover:border-selected-border hover:bg-hover hover:text-foreground'

/** The episode tracker (decided: compact, pips, list folded):
 * - "Next episode" leads: its name, then "S2 E2" quieter, and +1 marks it. At the end of a season +1 moves on to the next
 *   aired season (no prompt: Undo covers a slip); when everything is watched it says so and +1 goes away. Undo shows only when there's something to undo.
 * - Pips: one segment per episode; hovering fills up to that one and names it, a click marks through it. More than 60
 *   episodes: a bar instead. After a season's last episode they stay on that season, full with a ✓, until you watch the
 *   next one, so finishing a season gets its moment.
 * - The episode list is a checklist: a checked row unchecks on click; an unchecked row that is next checks; an
 *   unchecked row with gaps before it asks "Through here" or "Just this one". Same on desktop and phone (no hover).
 * - Without an episode list (manual series, no provider data) it's a counter: +1 counts up the current season and
 *   "Next season" starts the following one, since there are no bounds to move on by itself.
 * - Compact: one header line (it names the hovered pip instead), thin pips, one footer line. */
/** `bar` (phones): +1 and Undo move into a fixed bar above the bottom navigation, next to `bar.status`, rendered into
 * `bar.slot`; the card keeps the line, pips and list. */
export function TrackerVariant({
  item,
  canUndo,
  noData,
  bar,
  touch = false,
}: {
  item: ItemDoc
  canUndo: boolean
  noData: boolean
  bar?: { slot: HTMLElement | null; status: ReactNode }
  /** Phones: +1 and Undo at 44 px. */
  touch?: boolean
}) {
  const viewing = useQuery(api.progress.viewing, { id: item._id })
  const send = useMutation(api.progress.episodeCommand)
  const loaded = useGuide(item)
  const guide = noData ? null : loaded
  // A season picked in the tabs; it lapses as soon as Next episode moves (new season, new viewing), so the pips and the
  // list always follow what you're watching.
  const [browse, setBrowse] = useState<{ anchor: string; season: number } | null>(null)
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  const [asking, setAsking] = useState<number | null>(null)
  const [confirmNew, setConfirmNew] = useState(false)
  const [busy, setBusy] = useState(false)
  const [marked, setMarked] = useState<string | null>(null)
  const anime = item.category === 'anime'
  const stored = item.details as Record<string, unknown>
  const number = (key: string) => (!noData && typeof stored[key] === 'number' ? (stored[key] as number) : null)

  const run = async (command: Command) => {
    setBusy(true)
    try {
      await send({ id: item._id, command })
    } catch (cause) {
      toast.error(cause instanceof Error && !cause.message.includes('[CONVEX') ? cause.message : 'Could not save that')
    } finally {
      setBusy(false)
    }
  }

  if (viewing === undefined) return <div className="h-24 rounded-md bg-surface" />
  const season = anime ? 1 : (viewing?.season ?? 1)
  const marks = (s: number) => viewing?.marks.find((entry) => entry.season === s)?.ranges ?? []
  const totalOf = (s: number) =>
    anime
      ? number('totalEpisodes')
      : (guide?.seasons.find((row) => row.season === s)?.episodeOrder ??
        (guide?.episodes.filter((row) => row.season === s).length || null))
  const seasons = anime
    ? [1]
    : [
        ...new Set([
          season,
          ...(guide?.seasons.map((row) => row.season) ?? []),
          ...Array.from({ length: Math.min(number('totalSeasons') ?? 0, 100) }, (_, i) => i + 1),
        ]),
      ].sort((a, b) => a - b)
  const nameOf = (s: number, episode: number) =>
    guide?.episodes.find((row) => row.season === s && row.number === episode)?.name ?? null

  // Next episode: the first unmarked episode of this season, else the next aired season's, else nothing (caught up).
  // Prototype stand-in for air dates: a season whose episodes are all placeholders ("Episode 1", "TBA") is only
  // announced. The build should read TVmaze's airdate instead, and can say when it starts.
  const placeholder = (name: string) => /^(episode \d+|tba)$/i.test(name.trim())
  const aired = (s: number) => !guide || guide.episodes.some((row) => row.season === s && !placeholder(row.name))
  const done = (s: number) => totalOf(s) !== null && nextUnmarked(marks(s)) > totalOf(s)!
  const firstGap = nextUnmarked(marks(season))
  const seasonDone = done(season)
  const following = seasons.find((s) => s > season && aired(s) && !done(s))
  const announced = seasons.find((s) => s > season && !aired(s))
  const upNext = !seasonDone
    ? { season, episode: firstGap }
    : following !== undefined
      ? { season: following, episode: nextUnmarked(marks(following)) }
      : null
  const where = (s: number) => (anime ? {} : { season: s })
  const markNext = () => {
    if (!upNext) return
    setBrowse(null) // +1 is about what you're watching: show that season again
    // In the bar the tracker may be off screen, so the bar itself says what was marked for a moment.
    if (bar) {
      const marked = [label(upNext.season, upNext.episode), nameOf(upNext.season, upNext.episode)].filter(Boolean)
      setMarked(marked.join(' · '))
      setTimeout(() => setMarked(null), 2500)
    }
    void run(
      upNext.season === season ? { type: 'next' } : { type: 'only', episode: upNext.episode, ...where(upNext.season) },
    )
  }
  const label = (s: number, episode: number) => (anime ? `E${episode}` : `S${s} E${episode}`)

  // Just finished a season, with the next one aired: hold shows the finished season until you start the next.
  const finished = seasonDone && upNext !== null ? season : null
  const anchor = `${viewing?.number ?? 0}:${upNext?.season ?? 'done'}`
  const shown = anime ? 1 : browse?.anchor === anchor ? browse.season : (finished ?? upNext?.season ?? season)
  const shownTotal = totalOf(shown)
  const shownMarks = marks(shown)
  const watched = Math.min(countOf(shownMarks), shownTotal ?? Infinity)
  const episodes = Array.from({ length: Math.min(shownTotal ?? 0, 500) }, (_, i) => i + 1)
  const isNext = (episode: number) => upNext?.season === shown && upNext.episode === episode

  const actions = (
    <div className="flex shrink-0 items-center gap-1.5">
      {canUndo && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run({ type: 'undo' })}
          aria-label="Undo"
          title="Undo"
          className={cn(
            't-label inline-flex items-center justify-center rounded-md hover:bg-hover hover:text-foreground',
            touch ? 'size-11' : 'size-7',
          )}
        >
          <Undo2 size={13} aria-hidden="true" />
        </button>
      )}
      {upNext && (
        <button
          type="button"
          disabled={busy}
          onClick={markNext}
          aria-label={`Mark ${label(upNext.season, upNext.episode)} watched`}
          className={cn(
            't-value inline-flex items-center justify-center rounded-md bg-primary font-semibold text-primary-foreground transition-colors duration-150 ease-out hover:bg-primary/85 disabled:opacity-50',
            touch ? 'h-11 min-w-16 px-3 text-base' : 'h-7 min-w-10 px-2',
          )}
        >
          +1
        </button>
      )}
    </div>
  )

  // One line (decided): a quiet label, the episode's name, then "S2 E2" muted; the count lives at the end of the pips.
  // While hovering a pip the same line names that episode instead.
  const episodeLine = (prefix: string, s: number, episode: number) => {
    const name = nameOf(s, episode)
    return (
      <>
        <span className="t-label mr-2.5">{prefix}</span>
        {name && <span className="t-caption mr-2 text-foreground">{name}</span>}
        <span className={cn('t-value', name ? 'text-muted-foreground' : 'text-foreground')}>{label(s, episode)}</span>
      </>
    )
  }
  const line =
    hover !== null ? (
      episodeLine(isMarked(shownMarks, hover) ? 'Watched' : 'Mark through', shown, hover)
    ) : upNext ? (
      episodeLine('Next episode', upNext.season, upNext.episode)
    ) : (
      <>
        <span className="t-label mr-2.5">All caught up</span>
        <span className="t-value text-muted-foreground">
          {announced !== undefined
            ? `Season ${announced} is announced`
            : `${countOf(viewing?.marks.flatMap((m) => m.ranges) ?? [])} episodes`}
        </span>
      </>
    )
  const miniBar =
    bar?.slot &&
    createPortal(
      <div className="flex items-center gap-2 border-t border-border bg-card px-3 py-2">
        <div className="min-w-0 flex-1">
          {marked ? (
            <p className="t-body flex h-11 items-center gap-2 text-status-completed" role="status">
              <Check size={16} aria-hidden="true" className="shrink-0" />
              <span className="truncate">Marked {marked}</span>
            </p>
          ) : (
            bar.status
          )}
        </div>
        {canUndo && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run({ type: 'undo' })}
            aria-label="Undo"
            className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground"
          >
            <Undo2 size={16} aria-hidden="true" />
          </button>
        )}
        {!upNext && <span className="t-label shrink-0 px-2">All caught up</span>}
        {upNext && (
          <button
            type="button"
            disabled={busy}
            onClick={markNext}
            aria-label={`Mark ${label(upNext.season, upNext.episode)} watched`}
            className="flex h-11 shrink-0 items-center gap-2 rounded-md bg-primary px-4 text-primary-foreground transition-colors duration-150 hover:bg-primary/85 disabled:opacity-60"
          >
            <span className="t-value font-semibold">+1</span>
            <span className="t-value text-xs opacity-80">{label(upNext.season, upNext.episode)}</span>
          </button>
        )}
      </div>,
      bar.slot,
    )
  const header = (
    <div className="flex min-h-7 items-center justify-between gap-3">
      {miniBar}
      <p className="t-body min-w-0 truncate">{line}</p>
      {!bar && actions}
    </div>
  )

  const seasonTabs = seasons.length > 1 && (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Seasons">
      {seasons.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={s === shown}
          onClick={() => setBrowse({ anchor, season: s })}
          className={cn(
            't-body rounded-md text-muted-foreground hover:bg-hover hover:text-foreground',
            'h-6 px-2',
            s === shown && 'bg-selected text-foreground',
          )}
        >
          S{s}
        </button>
      ))}
    </div>
  )

  const count = shownTotal !== null && (
    <span className="t-value inline-flex shrink-0 items-center gap-1 text-muted-foreground">
      {watched === shownTotal && <Check size={13} aria-hidden="true" className="text-status-completed" />}
      {watched}/{shownTotal}
    </span>
  )

  // One segment per episode; hovering previews "through here", a click marks it. Too many episodes: a bar.
  const track =
    shownTotal === null ? (
      <p className="t-body text-muted-foreground">
        {countOf(shownMarks)} watched{anime ? '' : ` in season ${shown}`}. No episode list: add episode counts in Edit
        details to see them here.
      </p>
    ) : shownTotal > 60 ? (
      <div
        className={'h-1 flex-1 overflow-hidden rounded-full bg-foreground/10'}
        role="progressbar"
        aria-label="Episodes watched"
        aria-valuemin={0}
        aria-valuemax={shownTotal}
        aria-valuenow={watched}
      >
        <div className="h-full rounded-full bg-status-active" style={{ width: `${(watched / shownTotal) * 100}%` }} />
      </div>
    ) : (
      <div className="flex flex-1 gap-1" role="group" aria-label="Episodes" onPointerLeave={() => setHover(null)}>
        {episodes.map((episode) => {
          const marked = isMarked(shownMarks, episode)
          return (
            <button
              key={episode}
              type="button"
              disabled={busy}
              aria-label={`Mark through ${label(shown, episode)}`}
              aria-pressed={marked}
              onPointerEnter={() => setHover(episode)}
              onFocus={() => setHover(episode)}
              onBlur={() => setHover(null)}
              onClick={() => void run({ type: 'through', episode, ...where(shown) })}
              className={'grid h-5 flex-1 place-items-center'}
            >
              <span
                className={cn(
                  'w-full rounded-[2px] transition-colors duration-150 ease-out',
                  'h-2.5',
                  marked
                    ? 'bg-status-active'
                    : hover !== null && episode <= hover
                      ? 'bg-status-active/45'
                      : 'bg-foreground/15',
                  isNext(episode) && !marked && 'ring-1 ring-status-active ring-offset-1 ring-offset-surface',
                )}
              />
            </button>
          )
        })}
      </div>
    )

  // The list as a checklist (see above). The row being asked about shows its two choices on the right.
  const rowClick = (episode: number) => {
    if (isMarked(shownMarks, episode)) return void run({ type: 'unmark', episode, ...where(shown) })
    if (nextUnmarked(shownMarks) === episode) return void run({ type: 'only', episode, ...where(shown) })
    setAsking(episode)
  }
  const list = episodes.length > 0 && (
    <ol className="divide-y divide-border" aria-label={anime ? 'Episodes' : `Episodes in season ${shown}`}>
      {episodes.map((episode) => {
        const marked = isMarked(shownMarks, episode)
        const ask = asking === episode
        return (
          <li key={episode} className="relative">
            <button
              type="button"
              disabled={busy}
              aria-pressed={marked}
              onClick={() => rowClick(episode)}
              className={cn(
                'grid w-full grid-cols-[1.25rem_2.25rem_minmax(0,1fr)] items-center gap-2 px-2 py-1.5 text-left transition-colors duration-150 ease-out hover:bg-hover',
                isNext(episode) && 'bg-selected/60',
                ask && 'bg-hover pr-60',
              )}
            >
              <span
                className={cn(
                  'grid size-4 place-items-center rounded-sm',
                  marked ? 'bg-status-active text-status-active-foreground' : 'border border-foreground/30',
                )}
              >
                {marked && <Check size={11} strokeWidth={3} aria-hidden="true" />}
              </span>
              <span className="t-value text-muted-foreground">{episode}</span>
              <span className={cn('t-body truncate', marked && 'text-muted-foreground')}>
                {nameOf(shown, episode) ?? `Episode ${episode}`}
                {isNext(episode) && <span className="t-label ml-2 text-status-active">Next</span>}
              </span>
            </button>
            {ask && (
              <span className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1">
                <button
                  type="button"
                  className="t-label rounded-md bg-selected px-2 py-1 text-foreground hover:bg-hover"
                  onClick={() => {
                    setAsking(null)
                    void run({ type: 'through', episode, ...where(shown) })
                  }}
                >
                  Through here
                </button>
                <button
                  type="button"
                  className="t-label rounded-md border border-border px-2 py-1 hover:bg-hover hover:text-foreground"
                  onClick={() => {
                    setAsking(null)
                    void run({ type: 'only', episode, ...where(shown) })
                  }}
                >
                  Just this one
                </button>
                <button
                  type="button"
                  aria-label="Cancel"
                  className="grid size-6 place-items-center rounded-md hover:bg-hover hover:text-foreground"
                  onClick={() => setAsking(null)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {list ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={quietButton}>
          Episodes
          <ChevronDown size={14} aria-hidden="true" className={cn('transition-transform', open && 'rotate-180')} />
        </button>
      ) : !anime && shownTotal === null ? (
        // Counter mode has no season bounds, so moving on is the user's call.
        <button
          type="button"
          disabled={busy}
          className={quietButton}
          onClick={() => void run({ type: 'only', episode: 1, season: season + 1 })}
        >
          Next season
        </button>
      ) : (
        <span />
      )}
      {viewing &&
        (confirmNew ? (
          <span className="t-body flex flex-wrap items-center gap-1.5">
            <span>Start a fresh viewing? This one stays in History.</span>
            <button type="button" className={quietButton} onClick={() => setConfirmNew(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={cn(quietButton, 'border-selected-border bg-selected text-foreground')}
              onClick={() => {
                setConfirmNew(false)
                void run({ type: 'newViewing' })
              }}
            >
              Start
            </button>
          </span>
        ) : (
          <span className="flex items-center gap-3">
            <span className="t-label font-normal">
              {viewing.number > 1 ? `Viewing ${viewing.number} · ` : ''}since {shortDate(viewing.startedAt)}
            </span>
            {viewing.marks.length > 0 && (
              <button type="button" className={quietButton} onClick={() => setConfirmNew(true)}>
                <RotateCcw size={13} aria-hidden="true" /> New viewing
              </button>
            )}
          </span>
        ))}
    </div>
  )

  return (
    <section aria-label="Episodes" className="space-y-2.5 rounded-md bg-surface px-3 py-2.5">
      {header}
      <div className="flex items-center gap-3">
        {seasons.length > 1 && shownTotal !== null && <span className="t-label shrink-0">S{shown}</span>}
        {track}
        {count}
      </div>
      {open && list && (
        <div className="space-y-3">
          {seasonTabs}
          {list}
        </div>
      )}
      {footer}
    </section>
  )
}
