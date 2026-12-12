// Games: Wikidata knows any game on any platform; Wikipedia supplies the box art.
// Search is two light requests (Wikimedia rate-limits hard). Platforms, genres and the cover are
// fetched in `lookup`, which runs once per added game.
import { normalizeGenres } from '../shared/genres'
import type { Fetcher, Hit, ProviderDetails, Provider } from './types'
import { fetchJson, httpsUrl, present, record, text } from './util'

const WIKIDATA = 'https://www.wikidata.org/w/api.php'
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php'
const VIDEO_GAME = 'Q7889'
const RESULT_LIMIT = 6
const MAX_QUERY_LENGTH = 120
const ENTITY_ID = /^Q[1-9][0-9]{0,12}$/

/** A game's own page: its English Wikipedia article, else its Wikidata item. For its hits and its lookup. */
const page = (id: string, article: string | null) =>
  article
    ? `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}`
    : `https://www.wikidata.org/wiki/${id}`
const HEADERS = { 'user-agent': 'Saga personal media tracker' }

type Entity = {
  id: string
  title: string | null
  description: string | null
  /** Title of the English Wikipedia article, when there is one. */
  article: string | null
  claims: Record<string, unknown>
}

const strings = (params: Record<string, string>) =>
  new URLSearchParams({ format: 'json', formatversion: '2', ...params })

/** Wikidata describes games as "2017 video game by …", so the release year leads the description. */
function yearOf(description: string | null): number | null {
  const match = /^(1[89]\d\d|20\d\d)\b/.exec(description ?? '')
  return match ? Number(match[1]) : null
}

/** The main values of a property's statements, skipping deprecated ones. */
function claimValues(entity: Entity, property: string): unknown[] {
  const claims = entity.claims[property]
  return Array.isArray(claims)
    ? claims.flatMap((claim) =>
        record(claim) && claim.rank !== 'deprecated' && record(claim.mainsnak) && record(claim.mainsnak.datavalue)
          ? [claim.mainsnak.datavalue.value]
          : [],
      )
    : []
}

const itemIds = (values: unknown[]) =>
  values.flatMap((value) =>
    record(value) && typeof value.id === 'string' && ENTITY_ID.test(value.id) ? [value.id] : [],
  )

/** The first release year across platforms. */
function releaseYear(entity: Entity): number | null {
  const years = claimValues(entity, 'P577').flatMap((value) => {
    const match = record(value) && typeof value.time === 'string' ? /^\+(\d{4})-/.exec(value.time) : null
    return match ? [Number(match[1])] : []
  })
  return years.length ? Math.min(...years) : null
}

/** "role-playing video game" → "Role-playing", so genres read like the other providers'. */
function genreName(label: string): string {
  const name = label.replace(/\s+(video )?game$/i, '').trim() || label
  return name.charAt(0).toUpperCase() + name.slice(1)
}

export function createWikidata(fetcher: Fetcher = fetch): Provider {
  const get = (name: string, base: string, params: Record<string, string>) =>
    fetchJson(fetcher, name, `${base}?${strings(params)}`, { headers: HEADERS })

  async function entities(ids: string[], props: string): Promise<Entity[]> {
    const payload = await get('Wikidata', WIKIDATA, {
      action: 'wbgetentities',
      ids: ids.join('|'),
      props,
      languages: 'en',
      languagefallback: '1', // many labels are stored as "mul"
      sitefilter: 'enwiki',
    })
    if (!record(payload) || !record(payload.entities)) throw new Error('Wikidata returned an invalid entity response')
    return Object.values(payload.entities).flatMap((value): Entity[] => {
      if (!record(value) || typeof value.id !== 'string' || 'missing' in value) return []
      const labels = record(value.labels) && record(value.labels.en) ? text(value.labels.en.value) : null
      const description =
        record(value.descriptions) && record(value.descriptions.en) ? text(value.descriptions.en.value, 10_000) : null
      const sitelink = record(value.sitelinks) && record(value.sitelinks.enwiki) ? value.sitelinks.enwiki : null
      return [
        {
          id: value.id,
          title: labels,
          description,
          article: sitelink ? text(sitelink.title) : null,
          claims: record(value.claims) ? value.claims : {},
        },
      ]
    })
  }

  /** The article's lead image (box art, often landscape for older consoles; game covers are shown whole). Failures mean "no cover", never a failed add. */
  async function cover(article: string): Promise<string | null> {
    const payload = await get('Wikipedia', WIKIPEDIA, {
      action: 'query',
      titles: article,
      redirects: '1',
      prop: 'pageimages',
      piprop: 'thumbnail',
      pithumbsize: '600',
      pilicense: 'any', // box art is non-free, which the default filter hides
    })
    const page =
      record(payload) && record(payload.query) && Array.isArray(payload.query.pages) ? payload.query.pages[0] : null
    const thumbnail = record(page) && record(page.thumbnail) ? page.thumbnail : null
    if (!thumbnail || typeof thumbnail.source !== 'string') return null
    const { width, height } = thumbnail
    if (typeof width !== 'number' || typeof height !== 'number' || !width || !height) return null
    const url = new URL(thumbnail.source)
    url.search = '' // drop the tracking parameters
    return httpsUrl(url.toString()) ?? null
  }

  return {
    async search(input) {
      const query = input.trim()
      if (!query) return []
      if (query.length > MAX_QUERY_LENGTH)
        throw new Error(`Search text must be ${MAX_QUERY_LENGTH} characters or fewer`)
      const payload = await get('Wikidata', WIKIDATA, {
        action: 'query',
        list: 'search',
        srsearch: `${query} haswbstatement:P31=${VIDEO_GAME}`,
        srlimit: String(RESULT_LIMIT),
      })
      if (!record(payload) || !record(payload.query) || !Array.isArray(payload.query.search))
        throw new Error('Wikidata returned an invalid search response')
      const ids = payload.query.search.flatMap((row) =>
        record(row) && typeof row.title === 'string' && ENTITY_ID.test(row.title) ? [row.title] : [],
      )
      if (!ids.length) return []
      const found = new Map((await entities(ids, 'labels|descriptions|sitelinks')).map((entity) => [entity.id, entity]))
      return ids.flatMap((id): Hit[] => {
        const entity = found.get(id)
        if (!entity?.title) return []
        return [
          {
            provider: 'wikidata',
            id,
            title: entity.title,
            year: yearOf(entity.description),
            coverUrl: null,
            url: page(id, entity.article),
          },
        ]
      })
    },

    async lookup(id) {
      if (!ENTITY_ID.test(id)) throw new Error('Invalid Wikidata item ID')
      const [entity] = await entities([id], 'labels|descriptions|sitelinks|claims')
      if (!entity || !itemIds(claimValues(entity, 'P31')).includes(VIDEO_GAME)) return null
      const platformIds = itemIds(claimValues(entity, 'P400'))
      const genreIds = itemIds(claimValues(entity, 'P136'))
      const [names, coverUrl] = await Promise.all([
        platformIds.length || genreIds.length
          ? entities([...new Set([...platformIds, ...genreIds])], 'labels')
          : Promise.resolve([]),
        entity.article ? cover(entity.article).catch(() => null) : Promise.resolve(null),
      ])
      const label = new Map(names.map((name) => [name.id, name.title]))
      const named = (ids: string[]) =>
        ids.flatMap((itemId) => {
          const title = label.get(itemId)
          return title ? [title] : []
        })
      const platform = named(platformIds).join(', ') || null
      const genres = normalizeGenres(named(genreIds).map(genreName)).slice(0, 5)
      return {
        url: page(id, entity.article),
        ...present({
          year: releaseYear(entity) ?? yearOf(entity.description),
          description: entity.description,
          coverUrl,
        }),
        ...(genres.length ? { genres } : {}),
        details: { category: 'games', ...present({ platform }) },
      } satisfies ProviderDetails
    },
  }
}
