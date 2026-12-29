import { useEffect, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { OptimisticLocalStore } from 'convex/browser'
import type { FunctionArgs } from 'convex/server'
import { api } from '@convex/_generated/api'
import { categoryFacts, isEpisodic } from '@convex/shared/categories'
import { applyMark, nextUnmarked, rangesOf, type Range } from '@convex/shared/episodes'
import { hasGuide } from '@convex/shared/providers'
import type { ItemDoc } from '@/features/item/facts'
import { tick } from '@/lib/haptics'
import { saveFailed } from '@/lib/toasts'
import { errorText } from '@/lib/utils'

type EpisodeCommandArgs = FunctionArgs<typeof api.progress.episodeCommand>
export type Command = EpisodeCommandArgs['command']
type Guide = {
  seasons: { season: number; episodeOrder: number | null }[]
  episodes: { season: number; number: number; name: string }[]
}

export const isMarked = (ranges: Range[], episode: number) => ranges.some((r) => r.from <= episode && episode <= r.to)
export const countOf = (ranges: Range[]) => ranges.reduce((sum, r) => sum + r.to - r.from + 1, 0)

/** Shows a mark before the server answers, by the server's own rule, so a quick second click works from the first one
 * (at a season's end it moves on, never past the last episode). Convex takes it back if the save fails. Undo and a
 * new viewing depend on stored history, so they wait for the server. */
function showMark(store: OptimisticLocalStore, { id, command }: EpisodeCommandArgs) {
  if (command.type === 'undo' || command.type === 'newViewing') return
  const viewing = store.getQuery(api.progress.viewing, { id })
  if (viewing === undefined) return
  const current = viewing ?? { number: 1, season: 1, marks: [], startedAt: Date.now() }
  const { season, marks } = applyMark(current, command)
  store.setQuery(api.progress.viewing, { id }, { ...current, season, marks, canUndo: true })
}

/** Episode names when the source has a guide (`shared/providers.ts`): series from TVmaze get seasons and names, anime
 * from Kitsu get names (Kitsu's, or TVmaze's where it lists the same show). Without one, or while it loads or when it
 * fails, episodes are plain numbers. */
function useGuide(item: ItemDoc) {
  const loadGuide = useAction(api.providers.index.guide)
  const [guide, setGuide] = useState<Guide | null>(null)
  const guided = hasGuide(item.source)
  useEffect(() => {
    if (!guided) return
    let current = true
    void loadGuide({ itemId: item._id })
      .then((value) => current && setGuide(value))
      .catch(() => {
        /* names are optional */
      })
    return () => {
      current = false
    }
  }, [guided, item._id, loadGuide])
  return guide
}

/** Where you are in a series or anime, and the commands that move it: one per item page, shared by the tracker and
 * the phone's +1 so both mark the same episode. `null` while loading and for other categories.
 * Next episode: the first unmarked episode of this season, else the next aired season's (no prompt: Undo covers a
 * slip), else nothing (all caught up). Stand-in for air dates (backlog): a season whose episodes are all
 * placeholders ("Episode 1", "TBA") is only announced. */
export function useEpisodes(item: ItemDoc) {
  const episodic = isEpisodic(item.category)
  const viewing = useQuery(api.progress.viewing, episodic ? { id: item._id } : 'skip')
  const send = useMutation(api.progress.episodeCommand).withOptimisticUpdate(showMark)
  const guide = useGuide(item)
  // A season picked in the tracker's tabs; it lapses as soon as Next episode moves (new season, new viewing), so the
  // pips and the list always follow what you're watching.
  const [browse, setBrowse] = useState<{ anchor: string; season: number } | null>(null)
  if (!episodic || viewing === undefined) return null

  const oneSeason = !categoryFacts(item.category).seasons
  const { details } = item
  const totalEpisodes = (details.category === 'anime' ? details.totalEpisodes : undefined) ?? null
  const totalSeasons = (details.category === 'series' ? details.totalSeasons : undefined) ?? 0
  const run = async (command: Command): Promise<void> => {
    try {
      await send({ id: item._id, command })
    } catch (cause) {
      saveFailed(errorText(cause, 'Couldn’t save that.'), () => void run(command))
    }
  }

  const season = oneSeason ? 1 : (viewing?.season ?? 1)
  const marks = (s: number) => rangesOf(viewing?.marks ?? [], s)
  const totalOf = (s: number) =>
    oneSeason
      ? totalEpisodes
      : (guide?.seasons.find((row) => row.season === s)?.episodeOrder ??
        (guide?.episodes.filter((row) => row.season === s).length || null))
  const seasons = oneSeason
    ? [1]
    : [
        ...new Set([
          season,
          ...(guide?.seasons.map((row) => row.season) ?? []),
          ...Array.from({ length: Math.min(totalSeasons, 100) }, (_, i) => i + 1),
        ]),
      ].sort((a, b) => a - b)
  const nameOf = (s: number, episode: number) =>
    guide?.episodes.find((row) => row.season === s && row.number === episode)?.name ?? null

  const placeholder = (name: string) => /^(episode \d+|tba)$/i.test(name.trim())
  const aired = (s: number) => !guide || guide.episodes.some((row) => row.season === s && !placeholder(row.name))
  const done = (s: number) => totalOf(s) !== null && nextUnmarked(marks(s)) > totalOf(s)!
  const seasonDone = done(season)
  const following = seasons.find((s) => s > season && aired(s) && !done(s))
  const announced = seasons.find((s) => s > season && !aired(s))
  const upNext = !seasonDone
    ? { season, episode: nextUnmarked(marks(season)) }
    : following !== undefined
      ? { season: following, episode: nextUnmarked(marks(following)) }
      : null
  const where = (s: number) => (oneSeason ? {} : { season: s })
  const label = (s: number, episode: number) => (oneSeason ? `E${episode}` : `S${s} E${episode}`)
  const markNext = () => {
    if (!upNext) return
    tick()
    setBrowse(null) // +1 is about what you're watching: show that season again
    void run(
      upNext.season === season ? { type: 'next' } : { type: 'only', episode: upNext.episode, ...where(upNext.season) },
    )
  }

  return {
    item,
    viewing,
    oneSeason,
    run,
    season,
    seasons,
    seasonDone,
    announced,
    upNext,
    marks,
    totalOf,
    nameOf,
    where,
    label,
    markNext,
    browse,
    setBrowse,
  }
}

export type Episodes = NonNullable<ReturnType<typeof useEpisodes>>
