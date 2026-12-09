import { useEffect, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { FunctionArgs } from 'convex/server'
import { Check, ChevronDown, RotateCcw, Undo2, X } from 'lucide-react'
import { api } from '@convex/_generated/api'
import type { ItemDoc } from '@/features/item/facts'
import { Button } from '@/components/ui/button'
import { shortDate } from '@/lib/format'
import { saveFailed } from '@/lib/toasts'
import { cn, errorText } from '@/lib/utils'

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
/** On phones (`max-md`) +1, Undo and the episode pips get 44 px to hit. */
export function EpisodeTracker({ item }: { item: ItemDoc }) {
  const viewing = useQuery(api.progress.viewing, { id: item._id })
  const send = useMutation(api.progress.episodeCommand)
  const guide = useGuide(item)
  // A season picked in the tabs; it lapses as soon as Next episode moves (new season, new viewing), so the pips and the
  // list always follow what you're watching.
  const [browse, setBrowse] = useState<{ anchor: string; season: number } | null>(null)
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  const [asking, setAsking] = useState<number | null>(null)
  const [confirmNew, setConfirmNew] = useState(false)
  const [busy, setBusy] = useState(false)
  const anime = item.category === 'anime'
  const stored = item.details as Record<string, unknown>
  const number = (key: string) => (typeof stored[key] === 'number' ? (stored[key] as number) : null)

  const run = async (command: Command): Promise<void> => {
    setBusy(true)
    try {
      await send({ id: item._id, command })
    } catch (cause) {
      saveFailed(errorText(cause, 'Couldn’t save that.'), () => void run(command))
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
  // Stand-in for air dates (backlog): a season whose episodes are all placeholders ("Episode 1", "TBA") is only
  // announced.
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
      {viewing?.canUndo && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run({ type: 'undo' })}
          aria-label="Undo"
          title="Undo"
          className="t-label relative inline-flex size-7 items-center justify-center rounded-md hover:bg-hover hover:text-foreground max-md:size-9 max-md:after:absolute max-md:after:-inset-1 max-md:after:content-['']"
        >
          <Undo2 size={13} aria-hidden="true" />
        </button>
      )}
      {upNext && (
        <Button
          disabled={busy}
          onClick={markNext}
          aria-label={`Mark ${label(upNext.season, upNext.episode)} watched`}
          className="t-value relative h-7 min-w-10 px-2 max-md:h-9 max-md:min-w-12 max-md:px-3 max-md:after:absolute max-md:after:-inset-1 max-md:after:content-['']"
        >
          +1
        </Button>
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
  const header = (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <p className="t-body min-w-0 truncate">{line}</p>
      {actions}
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
            't-body h-6 rounded-md px-2 text-muted-foreground hover:bg-hover hover:text-foreground max-md:h-touch max-md:px-3',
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
              className="grid h-5 flex-1 place-items-center max-md:h-touch"
            >
              <span
                className={cn(
                  'h-2.5 w-full rounded-[2px] transition-colors duration-fast ease-out max-md:h-4',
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
                'grid w-full grid-cols-[1.25rem_2.25rem_minmax(0,1fr)] items-center gap-2 px-2 py-1.5 text-left transition-colors duration-fast ease-out hover:bg-hover',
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
        <Button variant="secondary" size="sm" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          Episodes
          <ChevronDown aria-hidden="true" className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      ) : !anime && shownTotal === null ? (
        // Counter mode has no season bounds, so moving on is the user's call.
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void run({ type: 'only', episode: 1, season: season + 1 })}
        >
          Next season
        </Button>
      ) : (
        <span />
      )}
      {viewing &&
        (confirmNew ? (
          <span className="t-body flex flex-wrap items-center gap-1.5">
            <span>Start a fresh viewing? This one stays in History.</span>
            <Button variant="secondary" size="sm" onClick={() => setConfirmNew(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="border-selected-border bg-selected"
              onClick={() => {
                setConfirmNew(false)
                void run({ type: 'newViewing' })
              }}
            >
              Start
            </Button>
          </span>
        ) : (
          <span className="flex items-center gap-3">
            <span className="t-label font-normal">
              {viewing.number > 1
                ? `${item.status === 'active' ? 'Watching again · viewing' : 'Viewing'} ${viewing.number} · `
                : ''}
              since {shortDate(viewing.startedAt)}
            </span>
            {viewing.marks.length > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setConfirmNew(true)}>
                <RotateCcw aria-hidden="true" /> New viewing
              </Button>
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
