// Games search: Wikidata knows any platform, Steam is the floor. Takes the two providers as arguments so
// this file imports neither. A failing source leaves the other's results, but a failure with nothing to show
// is an error: an empty list means "no such game", never "Wikidata was rate-limited".
import type { Hit, Provider } from './types'

/** Case-, accent- and punctuation-insensitive title. */
const titleKey = (title: string) =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** The same game when the titles match and the (known) years are within one, since early access and ports shift the date. "Doom" (1993) is not "DOOM" (2016). */
const sameGame = (a: Hit, b: Hit) =>
  a.year !== null && b.year !== null && Math.abs(a.year - b.year) <= 1 && titleKey(a.title) === titleKey(b.title)

/** Wikidata's order; where Steam lists the same game its entry is kept (portrait cover, Steam link). Other Steam games follow. */
export function mergeGames(wikidata: Hit[], steam: Hit[]): Hit[] {
  const used = new Set<Hit>()
  const merged: Hit[] = []
  for (const hit of wikidata) {
    const twin = steam.find((candidate) => sameGame(hit, candidate))
    if (!twin) merged.push(hit)
    else if (!used.has(twin)) {
      used.add(twin)
      merged.push(twin)
    }
  }
  return [...merged, ...steam.filter((hit) => !used.has(hit))]
}

export async function searchGames(text: string, sources: { wikidata: Provider; steam: Provider }): Promise<Hit[]> {
  const [wikidata, steam] = await Promise.allSettled([sources.wikidata.search(text), sources.steam.search(text)])
  const hits = mergeGames(
    wikidata.status === 'fulfilled' ? wikidata.value : [],
    steam.status === 'fulfilled' ? steam.value : [],
  )
  // Exact title matches first; otherwise each source's own order.
  const wanted = titleKey(text)
  hits.sort((a, b) => Number(titleKey(b.title) === wanted) - Number(titleKey(a.title) === wanted))
  if (!hits.length) for (const source of [wikidata, steam]) if (source.status === 'rejected') throw source.reason
  return hits
}
