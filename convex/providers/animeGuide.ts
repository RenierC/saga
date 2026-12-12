// An anime's episode guide from two sources: TVmaze, which lists many anime as shows with English names and air dates,
// and Kitsu, the item's own source, whose names are often empty. Takes both providers as arguments so this file
// imports neither (like games.ts). TVmaze only lends names: the item stays linked to the Kitsu entry the owner picked.
import { sameTitle } from '../shared/titles'
import type { Guide, Hit, KitsuEntry, KitsuEpisode } from './types'

type Episodes = Guide['episodes']

export type AnimeSources = {
  kitsu: { entry(id: string): Promise<KitsuEntry | null>; episodes(id: string): Promise<KitsuEpisode[]> }
  tvmaze: {
    search(text: string): Promise<Hit[]>
    showForTvdb(tvdbId: string): Promise<string | null>
    episodes(id: string): Promise<Episodes>
  }
}

/** How many days two air dates of the same episode may differ: Japan's and TVmaze's can be a day apart across time
 * zones. */
const AIRDATE_SLACK_DAYS = 2
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/** No name at all, or a stand-in such as "Episode 5" or "TBA". */
export const placeholder = (name: string | null) => !name?.trim() || /^(episode \d+|tba|tbd)$/i.test(name.trim())
/** A name in Japanese script ("コレマデ×ト×コレカラ"), which TVmaze sometimes has where Kitsu has it in English. */
const inJapanese = (name: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name)

/**
 * The TVmaze episodes that are this Kitsu entry's, numbered as Kitsu numbers them (1, 2, … in every entry). Kitsu
 * often splits a show into entries by season or cour where TVmaze has one show with seasons, so the entry is placed
 * by date: its episode 1 is the TVmaze episode that aired on its start date (in TheTVDB's season when Kitsu's mapping
 * names one), and the rest follow in airing order, as many as the entry has (to the end of that season while it airs
 * with no count). Once Kitsu has an end date the whole run must check out at its end too: TVmaze has all of the
 * entry's episodes, and the last aired on that end date or the run is exactly one TVmaze season (a show released all
 * at once). So a recap one source counts and the other doesn't can't shift the names: no guide beats a wrong one.
 * While an entry airs (no end date) TVmaze may simply not list the rest yet.
 */
export function alignEpisodes(entry: KitsuEntry, show: Episodes): Episodes {
  const { startDate, endDate, episodeCount } = entry
  if (!startDate) return []
  const ordered = [...show].sort((a, b) => a.season - b.season || a.number - b.number)
  const onStart = (row: Episodes[number]) => !!row.airdate && daysApart(row.airdate, startDate) <= AIRDATE_SLACK_DAYS
  const season = entry.tvdb?.season
  let first = season ? ordered.findIndex((row) => row.season === season && onStart(row)) : -1
  if (first < 0) first = ordered.findIndex(onStart)
  const anchor = ordered[first]
  if (!anchor) return []
  const ofSeason = ordered.filter((row) => row.season === anchor.season)
  const seasonEnd = first - ofSeason.indexOf(anchor) + ofSeason.length
  const run = ordered.slice(first, episodeCount ? first + episodeCount : seasonEnd)
  const last = run[run.length - 1]
  if (endDate && episodeCount) {
    const endsOnTime = !!last?.airdate && daysApart(last.airdate, endDate) <= AIRDATE_SLACK_DAYS
    const wholeSeason = run.length === ofSeason.length && anchor === ofSeason[0]
    if (run.length < episodeCount || (!endsOnTime && !wholeSeason)) return []
  }
  return run.map(({ name, airdate }, i) => ({ season: 1, number: i + 1, name, ...(airdate ? { airdate } : {}) }))
}

/**
 * One guide from both: per episode number, TVmaze's name when it has a real one (it is English and filled where
 * Kitsu's are often empty or romanized), else Kitsu's, but a name in Japanese script gives way to the other source's
 * English one; TVmaze's air date, else Kitsu's. An episode neither names is left out, so the tracker shows its number
 * as it does for any anime without a guide.
 */
export function mergeGuide(tvmaze: Episodes, kitsu: KitsuEpisode[]): Guide {
  const numbers = [...new Set([...tvmaze, ...kitsu].map((row) => row.number))].sort((a, b) => a - b)
  const episodes = numbers.flatMap((number) => {
    const fromTvmaze = tvmaze.find((row) => row.number === number)
    const fromKitsu = kitsu.find((row) => row.number === number)
    const names = [fromTvmaze?.name, fromKitsu?.name].filter((name): name is string => !placeholder(name ?? null))
    const name = names.find((candidate) => !inJapanese(candidate)) ?? names[0]
    const airdate = fromTvmaze?.airdate ?? fromKitsu?.airdate ?? undefined
    return name ? [{ season: 1, number, name, ...(airdate ? { airdate } : {}) }] : []
  })
  return { seasons: [], episodes }
}

/** How many prequels a sequel looks through for the entry TVmaze knows (Dr. STONE's third cour of its fourth season is
 * six back). */
const MAX_PREQUELS = 8

/** The TVmaze show for an entry: by Kitsu's TheTVDB mapping, else the one search hit with the same title and year.
 * Null rather than a near match. */
async function showOf(entry: KitsuEntry, tvmaze: AnimeSources['tvmaze']): Promise<string | null> {
  const byTvdb = entry.tvdb && (await tvmaze.showForTvdb(entry.tvdb.series))
  if (byTvdb) return byTvdb
  const year = entry.startDate ? Number(entry.startDate.slice(0, 4)) : null
  const title = entry.titles[0]
  if (!year || !title) return null
  const same = (await tvmaze.search(title)).filter(
    (hit) => hit.year === year && entry.titles.some((candidate) => sameTitle(candidate, hit.title)),
  )
  return same.length === 1 && same[0] ? same[0].id : null
}

/** The show of the entry or, for a sequel Kitsu maps to nothing ("Dr. STONE New World"), of the nearest prequel that
 * maps to one, nearest first (a recut prequel that leads nowhere doesn't hide the original). Being the same franchise
 * is not enough: `alignEpisodes` still needs this entry's start date there. */
async function franchiseShow({ kitsu, tvmaze }: AnimeSources, entry: KitsuEntry): Promise<string | null> {
  const show = await showOf(entry, tvmaze)
  if (show) return show
  const queue = [...entry.prequels]
  let looked = 0
  for (const id of queue) {
    if (looked++ >= MAX_PREQUELS) break
    const prequel = await kitsu.entry(id)
    if (!prequel) continue
    const found = await showOf(prequel, tvmaze)
    if (found) return found
    queue.push(...prequel.prequels.filter((next) => !queue.includes(next)))
  }
  return null
}

/** A Kitsu anime's guide. Kitsu's episodes are read only when TVmaze leaves names missing. Any source failing only
 * costs its names; no match at all is an empty guide (plain numbers). */
export async function animeGuide(kitsuId: string, { kitsu, tvmaze }: AnimeSources): Promise<Guide> {
  const entry = await kitsu.entry(kitsuId)
  if (!entry) return { seasons: [], episodes: [] }
  const fromTvmaze = await franchiseShow({ kitsu, tvmaze }, entry)
    .then(async (show) => (show ? alignEpisodes(entry, await tvmaze.episodes(show)) : []))
    .catch(() => [])
  const named = fromTvmaze.filter((row) => !placeholder(row.name) && !inJapanese(row.name)).length
  const complete = entry.episodeCount !== null && named >= entry.episodeCount
  const fromKitsu = complete ? [] : await kitsu.episodes(kitsuId).catch(() => [])
  return mergeGuide(fromTvmaze, fromKitsu)
}
