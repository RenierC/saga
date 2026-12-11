import { useState } from 'react'
import { Check, ChevronDown, Plus, RotateCcw, Undo2, X } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { plural, shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { countOf, isMarked, nextUnmarked, type Episodes } from './episodes'

/** Pips past this many episodes are too narrow to tap on a phone, so they only show progress there. */
const TAPPABLE_PIPS = 24

/** +1 on the phone's strip beside Status: the same next episode the tracker names. Gone when all caught up. */
export function NextEpisodeButton({ episodes }: { episodes: Episodes }) {
  const { upNext, busy, markNext, label } = episodes
  if (!upNext) return null
  return (
    <button
      type="button"
      disabled={busy}
      onClick={markNext}
      aria-label={`Mark ${label(upNext.season, upNext.episode)} watched`}
      className={cn(buttonVariants({ variant: 'primary' }), 'h-touch shrink-0 gap-1.5 px-4')}
    >
      <Plus aria-hidden="true" />
      <span className="t-value">{label(upNext.season, upNext.episode)}</span>
    </button>
  )
}

/** The episode tracker (decided: compact, pips, list folded):
 * - "Next episode" leads: its name, then "S2 E2" quieter, and +1 marks it (see `useEpisodes`). When everything is
 *   watched it says so and +1 goes away. Undo shows only when there's something to undo. On phones +1 lives in the
 *   strip beside Status instead (`phone`).
 * - Pips: one segment per episode; hovering fills up to that one and names it, a click marks through it. More than 60
 *   episodes: a bar instead. On phones, more than 24 only show progress (too narrow to tap): mark with +1 or the list.
 *   After a season's last episode they stay on that season, full with a ✓, until you watch the next one, so finishing
 *   a season gets its moment.
 * - The episode list is a checklist: a checked row unchecks on click; an unchecked row that is next checks; an
 *   unchecked row with gaps before it asks "Through here" or "Just this one". Same on desktop and phone (no hover).
 * - Without an episode list (manual series, no provider data) it's a counter: +1 counts up the current season and
 *   "Next season" starts the following one, since there are no bounds to move on by itself.
 * - Compact: one header line (it names the hovered pip instead), thin pips, one footer line. */
export function EpisodeTracker({ episodes, phone = false }: { episodes: Episodes; phone?: boolean }) {
  const { item, viewing, oneSeason, busy, run, season, seasons, seasonDone, announced, upNext, browse, setBrowse } =
    episodes
  const { marks, totalOf, nameOf, where, label, markNext } = episodes
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  const [asking, setAsking] = useState<number | null>(null)
  const [confirmNew, setConfirmNew] = useState(false)

  // Just finished a season, with the next one aired: hold shows the finished season until you start the next.
  const finished = seasonDone && upNext !== null ? season : null
  const anchor = `${viewing?.number ?? 0}:${upNext?.season ?? 'done'}`
  const shown = oneSeason ? 1 : browse?.anchor === anchor ? browse.season : (finished ?? upNext?.season ?? season)
  const shownTotal = totalOf(shown)
  const shownMarks = marks(shown)
  const watched = Math.min(countOf(shownMarks), shownTotal ?? Infinity)
  const numbers = Array.from({ length: Math.min(shownTotal ?? 0, 500) }, (_, i) => i + 1)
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
      {upNext && !phone && (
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
            : plural(countOf(viewing?.marks.flatMap((m) => m.ranges) ?? []), 'episode')}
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
        {countOf(shownMarks)} watched{oneSeason ? '' : ` in season ${shown}`}. No episode list: add episode counts in
        Edit details to see them here.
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
    ) : phone && shownTotal > TAPPABLE_PIPS ? (
      <div
        className="flex h-4 flex-1 gap-0.5"
        role="progressbar"
        aria-label="Episodes watched"
        aria-valuemin={0}
        aria-valuemax={shownTotal}
        aria-valuenow={watched}
      >
        {numbers.map((episode) => (
          <span
            key={episode}
            className={cn(
              'h-full flex-1 rounded-[2px]',
              isMarked(shownMarks, episode) ? 'bg-status-active' : 'bg-foreground/15',
            )}
          />
        ))}
      </div>
    ) : (
      <div className="flex flex-1 gap-1" role="group" aria-label="Episodes" onPointerLeave={() => setHover(null)}>
        {numbers.map((episode) => {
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
  const list = numbers.length > 0 && (
    <ol className="divide-y divide-border" aria-label={oneSeason ? 'Episodes' : `Episodes in season ${shown}`}>
      {numbers.map((episode) => {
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
      ) : !oneSeason && shownTotal === null ? (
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
              <Button variant="quiet" size="sm" className="t-label" onClick={() => setConfirmNew(true)}>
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
