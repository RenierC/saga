// Games: Steam store. Search probes each candidate's details, so only real games come back.
import type { Fetcher, Hit, Metadata, Provider } from './types'
import { boundedBody, fetchJson, httpsUrl, present, record } from './util'

const STORE = 'https://store.steampowered.com'
const SEARCH_LIMIT = 8
const RESULT_LIMIT = 5
const PORTRAIT_HOST = 'shared.akamai.steamstatic.com'
const PORTRAIT_MAX_BYTES = 65_536
/** Steam's store search often takes 3–5 s. */
const TIMEOUT_MS = 10_000
const APP_ID = /^[1-9][0-9]{0,9}$/

type Game = {
  id: string
  title: string
  year: number | null
  url: string
  headerImage: string | null
  metadata: Metadata
}

function yearOf(value: unknown): number | null {
  if (!record(value) || typeof value.date !== 'string') return null
  const match = /\b(18|19|20|21)\d{2}\b/.exec(value.date)
  return match ? Number(match[0]) : null
}

function isOtherKind(id: string, value: unknown): boolean {
  return (
    record(value) &&
    value.steam_appid === Number(id) &&
    typeof value.type === 'string' &&
    value.type !== 'game' &&
    typeof value.name === 'string' &&
    !!value.name.trim()
  )
}

function parseGame(id: string, value: unknown): Game | null {
  if (
    !record(value) ||
    value.type !== 'game' ||
    value.steam_appid !== Number(id) ||
    typeof value.name !== 'string' ||
    !value.name.trim()
  )
    return null
  const platforms = record(value.platforms) ? value.platforms : null
  const platform = platforms
    ? ['windows', 'mac', 'linux'].filter((key) => platforms[key] === true).join(', ') || null
    : null
  const source =
    typeof value.short_description === 'string' && value.short_description.trim()
      ? value.short_description
      : typeof value.about_the_game === 'string'
        ? value.about_the_game
        : ''
  const description =
    source
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 10_000) || null
  const genres = Array.isArray(value.genres)
    ? value.genres
        .slice(0, 50)
        .flatMap((genre) =>
          record(genre) && typeof genre.description === 'string' && genre.description.trim()
            ? [genre.description.trim().slice(0, 100)]
            : [],
        )
    : []
  const year = yearOf(value.release_date)
  return {
    id,
    title: value.name.trim().slice(0, 500),
    year,
    url: `${STORE}/app/${id}/`,
    headerImage: httpsUrl(value.header_image) ?? null,
    metadata: {
      ...present({ year, description }),
      ...(genres.length ? { genres } : {}),
      details: { category: 'games', ...present({ platform }) },
    },
  }
}

/** Width and height from a JPEG or PNG header; zeros when unreadable. */
function imageSize(bytes: Uint8Array, mime: string | undefined) {
  if (mime === 'image/jpeg' && bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2
    while (at + 4 <= bytes.length) {
      if (bytes[at++] !== 0xff) throw new Error('Invalid Steam portrait JPEG')
      while (at < bytes.length && bytes[at] === 0xff) at++
      const marker = bytes[at++]!
      if (marker === 0xda || marker === 0xd9) break
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
      const length = bytes[at]! * 256 + bytes[at + 1]!
      if (length < 2 || at + length > bytes.length) throw new Error('Invalid Steam portrait JPEG')
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 7) throw new Error('Invalid Steam portrait JPEG')
        return { height: bytes[at + 3]! * 256 + bytes[at + 4]!, width: bytes[at + 5]! * 256 + bytes[at + 6]! }
      }
      at += length
    }
  } else if (
    mime === 'image/png' &&
    bytes.length >= 33 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) &&
    bytes[12] === 73 &&
    bytes[13] === 72 &&
    bytes[14] === 68 &&
    bytes[15] === 82
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint32(16), height: view.getUint32(20) }
  }
  return { width: 0, height: 0 }
}

export function createSteam(fetcher: Fetcher = fetch): Provider {
  const get = (path: string) => fetchJson(fetcher, 'Steam', `${STORE}${path}`, {}, TIMEOUT_MS)
  const details = (id: string) => get(`/api/appdetails?${new URLSearchParams({ appids: id, cc: 'US', l: 'en' })}`)

  /** Steam's vertical art, which fits a gallery card better than the wide header. Null when there is none. */
  async function portrait(id: string): Promise<string | null> {
    const url = `https://${PORTRAIT_HOST}/store_item_assets/steam/apps/${id}/library_600x900.jpg`
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(5_000),
      redirect: 'manual',
      headers: { Range: `bytes=0-${PORTRAIT_MAX_BYTES - 1}` },
    })
    if (response.status === 404 || response.status === 410) return null
    if (response.status < 200 || response.status >= 300)
      throw new Error(`Steam portrait request failed (HTTP ${response.status})`)
    const type = response.headers.get('content-type')?.toLowerCase()
    if (!type?.startsWith('image/')) throw new Error('Steam portrait response is not an image')
    const bytes = await boundedBody(response, 'Steam', PORTRAIT_MAX_BYTES)
    if (!bytes.length) throw new Error('Steam portrait exceeded its byte limit')
    const { width, height } = imageSize(bytes, type.split(';', 1)[0])
    if (!width || !height || width > 4096 || height > 4096) throw new Error('Steam portrait dimensions are invalid')
    return width >= height || width / height > 0.9 ? null : url
  }

  /** One app's details: the game, or null when it is missing or not a game. */
  async function game(id: string): Promise<Game | null> {
    const payload = await details(id)
    if (!record(payload) || !record(payload[id]) || typeof payload[id].success !== 'boolean')
      throw new Error('Steam returned invalid game details')
    if (!payload[id].success || isOtherKind(id, payload[id].data)) return null
    const found = parseGame(id, payload[id].data)
    if (!found) throw new Error('Steam game identity did not match the selected result')
    return found
  }

  return {
    async search(text) {
      const query = text.trim()
      if (!query) return []
      if (query.length > 120) throw new Error('Search text must be 120 characters or fewer')
      const payload = await get(`/api/storesearch/?${new URLSearchParams({ term: query, cc: 'US', l: 'english' })}`)
      if (!record(payload) || !Array.isArray(payload.items))
        throw new Error('Steam returned an invalid search response')
      const candidates = payload.items.slice(0, 50)
      if (
        candidates.some(
          (row) =>
            !record(row) ||
            !Number.isSafeInteger(row.id) ||
            Number(row.id) <= 0 ||
            typeof row.type !== 'string' ||
            typeof row.name !== 'string',
        )
      )
        throw new Error('Steam returned an invalid game candidate')
      const games: Game[] = []
      for (const candidate of candidates
        .filter((row): row is Record<string, unknown> => record(row) && row.type === 'app')
        .slice(0, SEARCH_LIMIT)) {
        const found = await game(String(candidate.id))
        if (found) games.push(found)
        if (games.length >= RESULT_LIMIT) break
      }
      return Promise.all(
        games.map(async (found): Promise<Hit> => {
          const art = await portrait(found.id).catch(() => null)
          return {
            provider: 'steam',
            id: found.id,
            title: found.title,
            year: found.year,
            coverUrl: art ?? found.headerImage,
            url: found.url,
          }
        }),
      )
    },
    async lookup(id) {
      if (!APP_ID.test(id)) throw new Error('Invalid Steam app ID')
      const found = await game(id)
      if (!found) return null
      const art = await portrait(id).catch(() => null)
      return { ...found.metadata, ...present({ coverUrl: art ?? found.headerImage }) }
    },
  }
}
