/** Keyless, bounded Steam Store search and selected-app metadata lookup. */
import type { ResolverResult } from '@saga/shared/types'

export type ProviderFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

type SteamCandidate = { id: number; name: string; type: 'app' }
type SteamDetails = {
  name: string
  type: string
  steam_appid: number
  header_image?: string
  short_description?: string
  about_the_game?: string
  required_age?: number | string
  release_date?: { date?: string; coming_soon?: boolean }
  genres?: Array<{ description: string }>
  platforms?: { windows?: boolean; mac?: boolean; linux?: boolean }
}

const SEARCH_LIMIT = 10
const DETAIL_BUDGET = 8
const CACHE_TTL_MS = 60_000
const CACHE_MAX = 128
const REQUEST_TIMEOUT_MS = 5_000
const MAX_RETRIES = 2
const MAX_RETRY_WAIT_MS = 5_000
const MAX_CONCURRENT_REQUESTS = 2
const MAX_QUEUED_REQUESTS = 16
const MAX_PORTRAIT_BYTES = 65_536
const PORTRAIT_HOST = 'shared.akamai.steamstatic.com'
const APP_ID_PATTERN = /^[1-9]\d{0,9}$/
type CacheEntry = { expires: number; value: unknown }
type QueuedRequest = { run: () => void; reject: (error: Error) => void }
export type SteamPortrait = { url: string; width: number; height: number }

function imageDimensions(bytes: Uint8Array, contentType: string | null): { width: number; height: number } | null {
  const mime = contentType?.split(';', 1)[0]?.trim().toLowerCase()
  if (mime === 'image/png' && bytes.length >= 33 && [137,80,78,71,13,10,26,10].every((b, i) => bytes[i] === b)
    && bytes[12] === 73 && bytes[13] === 72 && bytes[14] === 68 && bytes[15] === 82) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(16), height = view.getUint32(20)
    const checksum = (start: number, end: number) => {
      let value = 0xffffffff
      for (let i = start; i < end; i++) {
        value ^= bytes[i]
        for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
      }
      return (value ^ 0xffffffff) >>> 0
    }
    let offset = 8, hasImageData = false, ended = false
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset)
      if (length > bytes.length - offset - 12) return null
      const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
      if (view.getUint32(offset + 8 + length) !== checksum(offset + 4, offset + 8 + length)) return null
      if (type === 'IHDR' && length !== 13 || type === 'IDAT' && length === 0) return null
      if (type === 'IDAT') hasImageData = true
      offset += length + 12
      if (type === 'IEND') { ended = length === 0; break }
    }
    if (view.getUint32(8) === 13 && width > 0 && height > 0 && hasImageData && ended) return { width, height }
  }
  if (mime !== 'image/jpeg' || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset++] !== 0xff) return null
    while (offset < bytes.length && bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xd9 || marker === 0xda) return null
    if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue
    if (offset + 2 > bytes.length) return null
    const length = bytes[offset] * 256 + bytes[offset + 1]
    if (length < 2 || offset + length > bytes.length) return null
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      if (length < 7) return null
      if (offset + length >= bytes.length) return null
      return { height: bytes[offset + 3] * 256 + bytes[offset + 4], width: bytes[offset + 5] * 256 + bytes[offset + 6] }
    }
    offset += length
  }
  return null
}

function validAppId(value: string): boolean { return APP_ID_PATTERN.test(value) }
function validCandidate(value: unknown): value is SteamCandidate {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<SteamCandidate>
  return Number.isSafeInteger(candidate.id) && candidate.id! > 0 && APP_ID_PATTERN.test(String(candidate.id)) && typeof candidate.name === 'string' && candidate.name.length > 0 && candidate.type === 'app'
}
function cleanDetails(value: unknown, appId: number): SteamDetails | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  if (typeof input.type !== 'string' || input.steam_appid !== appId || typeof input.name !== 'string' || !input.name) return null
  const result: SteamDetails = { type: input.type, steam_appid: appId, name: input.name }
  if (typeof input.header_image === 'string') {
    try {
      const image = new URL(input.header_image)
      if (image.protocol === 'https:' || image.protocol === 'http:') result.header_image = input.header_image
    } catch { /* Invalid optional URL is omitted. */ }
  }
  if (typeof input.short_description === 'string') result.short_description = input.short_description
  if (typeof input.about_the_game === 'string') result.about_the_game = input.about_the_game
  if (typeof input.required_age === 'number' || typeof input.required_age === 'string') result.required_age = input.required_age
  const date = input.release_date
  if (date && typeof date === 'object' && !Array.isArray(date)) {
    const raw = date as Record<string, unknown>
    const release: NonNullable<SteamDetails['release_date']> = {}
    if (typeof raw.date === 'string') release.date = raw.date
    if (typeof raw.coming_soon === 'boolean') release.coming_soon = raw.coming_soon
    if (Object.keys(release).length) result.release_date = release
  }
  const genres = input.genres
  if (Array.isArray(genres) && genres.every(g => !!g && typeof g === 'object' && typeof (g as { description?: unknown }).description === 'string')) {
    result.genres = genres.map(g => ({ description: (g as { description: string }).description }))
  }
  const platforms = input.platforms
  if (platforms && typeof platforms === 'object' && !Array.isArray(platforms)) {
    const raw = platforms as Record<string, unknown>
    if (['windows', 'mac', 'linux'].every(key => raw[key] === undefined || typeof raw[key] === 'boolean')) {
      result.platforms = {}
      for (const key of ['windows', 'mac', 'linux'] as const) if (typeof raw[key] === 'boolean') result.platforms[key] = raw[key] as boolean
    }
  }
  return result
}
// Avoid indefinite provider-wide stalls while still honoring ordinary Retry-After values.
const MAX_COOLDOWN_MS = 60 * 60 * 1000
function retryAfterMs(response: Response, now: number, attempt: number): number {
  const value = response.headers.get('retry-after')
  if (value === null) return 200 * 2 ** attempt
  const raw = value.trim()
  const numeric = /^[0-9]+(?:[.][0-9]+)?$/.test(raw)
  const seconds = numeric ? Number(raw) : NaN
  const wait = numeric
    ? Number.isFinite(seconds) && Number.isFinite(seconds * 1000) ? seconds * 1000 : MAX_COOLDOWN_MS
    : Date.parse(raw) - now
  return Number.isFinite(wait) ? Math.min(MAX_COOLDOWN_MS, Math.max(0, wait)) : 200 * 2 ** attempt
}

export class SteamStoreService {
  private readonly fetcher: ProviderFetcher
  private readonly cache = new Map<string, CacheEntry>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  private activeRequests = 0
  private readonly requestQueue: QueuedRequest[] = []
  private cooldownUntil = 0

  constructor(
    fetcher: ProviderFetcher = (input, init) => fetch(input, init),
    private readonly delay: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
    private readonly now: () => number = Date.now,
  ) { this.fetcher = fetcher }

  private cached<T>(key: string): T | undefined {
    const entry = this.cache.get(key)
    if (!entry) return undefined
    if (entry.expires <= this.now()) { this.cache.delete(key); return undefined }
    return entry.value as T
  }
  private hasCached(key: string): boolean { return this.cached(key) !== undefined || this.cache.has(key) }
  private store(key: string, value: unknown) {
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(key, { expires: this.now() + CACHE_TTL_MS, value })
  }
  private coalesce<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key)
    if (existing) return existing as Promise<T>
    const pending = operation().finally(() => this.inflight.delete(key))
    this.inflight.set(key, pending)
    return pending
  }
  private runRequest<T>(operation: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const task = { run: () => {
        this.activeRequests++
        operation().then(resolve, reject).finally(() => {
          this.activeRequests--
          this.drainQueue()
        })
      }, reject }
      if (this.cooldownUntil > this.now()) { reject(new Error('Steam rate limited; provider cooldown is active')); return }
      if (this.activeRequests < MAX_CONCURRENT_REQUESTS) task.run()
      else if (this.requestQueue.length < MAX_QUEUED_REQUESTS) this.requestQueue.push(task)
      else reject(new Error('Steam request queue is full'))
    })
  }
  private drainQueue() {
    while (this.activeRequests < MAX_CONCURRENT_REQUESTS && this.requestQueue.length) {
      const task = this.requestQueue.shift()!
      if (this.cooldownUntil > this.now()) task.reject(new Error('Steam rate limited; provider cooldown is active'))
      else task.run()
    }
  }
  private async getJson(url: string): Promise<unknown> {
    return this.runRequest(async () => {
      for (let attempt = 0; ; attempt++) {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), this.timeoutMs)
        try {
          let response: Response
          try { response = await this.fetcher(url, { signal: controller.signal }) }
          catch { throw new Error('Steam request failed') }
          if (response.status === 429) {
            const wait = retryAfterMs(response, this.now(), attempt)
            this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + wait)
            if (attempt >= MAX_RETRIES || wait > MAX_RETRY_WAIT_MS) throw new Error('Steam rate limited; provider cooldown is active')
            clearTimeout(timeout)
            await this.delay(wait)
            if (this.cooldownUntil > this.now()) throw new Error('Steam rate limited; provider cooldown is active')
            continue
          }
          if (!response.ok) throw new Error(`Steam request failed (${response.status})`)
          try { return await response.json() as unknown } catch { throw new Error('Steam response validation failed') }
        } finally { clearTimeout(timeout) }
      }
    })
  }

  private fetchDetails(appId: number): Promise<SteamDetails | null> {
    const key = `details:${appId}`
    if (this.hasCached(key)) return Promise.resolve(this.cached<SteamDetails | null>(key)!)
    return this.coalesce(key, async () => {
      if (this.hasCached(key)) return this.cached<SteamDetails | null>(key)!
      const url = `https://store.steampowered.com/api/appdetails?${new URLSearchParams({ appids: String(appId), cc: 'US', l: 'en' })}`
      const payload = await this.getJson(url)
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Steam response validation failed')
      const entry = (payload as Record<string, unknown>)[String(appId)]
      if (entry === undefined || !entry || typeof entry !== 'object' || typeof (entry as {success?: unknown}).success !== 'boolean') throw new Error('Steam response validation failed')
      const envelope = entry as { success: boolean; data?: unknown }
      if (!envelope.success) return null
      const details = cleanDetails(envelope.data, appId)
      if (!details) throw new Error('Steam response validation failed')
      if (details.type !== 'game') { this.store(key, null); return null }
      this.store(key, details)
      return details
    })
  }

  async fetchGameById(rawId: string): Promise<SteamDetails | null> {
    if (!validAppId(rawId)) throw new Error('Invalid Steam app ID')
    return this.fetchDetails(Number(rawId))
  }

  /** Fetch a single, fixed Steam library portrait for an already-selected app ID. */
  async fetchPortraitById(rawId: string): Promise<SteamPortrait | null> {
    if (!validAppId(rawId)) throw new Error('Invalid Steam app ID')
    const appId = Number(rawId)
    const key = `portrait:${appId}`
    if (this.hasCached(key)) return this.cached<SteamPortrait | null>(key) ?? null
    return this.coalesce(key, async () => {
        if (this.hasCached(key)) return this.cached<SteamPortrait | null>(key) ?? null
        const url = `https://${PORTRAIT_HOST}/store_item_assets/steam/apps/${appId}/library_600x900.jpg`
        const portrait = await this.runRequest(async () => {
          const controller = new AbortController()
          const timeout = setTimeout(() => controller.abort(), this.timeoutMs)
          try {
            const response = await this.fetcher(url, { signal: controller.signal, headers: { Range: `bytes=0-${MAX_PORTRAIT_BYTES - 1}` }, redirect: 'manual' })
            if (response.status === 429) {
              this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + retryAfterMs(response, this.now(), 0))
              throw new Error('Steam rate limited; provider cooldown is active')
            }
            if (response.status === 404 || response.status === 410) return null
            if (response.status < 200 || response.status >= 300) throw new Error(`Steam portrait request failed (${response.status})`)
            const mime = response.headers.get('content-type')
            if (!mime?.toLowerCase().startsWith('image/')) throw new Error('Steam portrait response validation failed')
            const reader = response.body?.getReader()
            if (!reader) throw new Error('Steam portrait response validation failed')
            const chunks: Uint8Array[] = []
            let size = 0
            try {
              while (size < MAX_PORTRAIT_BYTES) {
                const { done, value } = await reader.read()
                if (done) break
                const part = value.subarray(0, MAX_PORTRAIT_BYTES - size)
                chunks.push(part); size += part.length
                if (part.length < value.length || size >= MAX_PORTRAIT_BYTES) { await reader.cancel(); break }
              }
            } finally { reader.releaseLock() }
            const bytes = new Uint8Array(size)
            let at = 0
            for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length }
            const dimensions = imageDimensions(bytes, mime)
            if (!dimensions) throw new Error('Steam portrait response validation failed')
            if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0 || dimensions.width > 4096 || dimensions.height > 4096
              || dimensions.width >= dimensions.height || dimensions.width / dimensions.height > 0.9) return null
            return { url, ...dimensions }
          } finally { clearTimeout(timeout) }
        })
        if (portrait) this.store(key, portrait)
        return portrait
      })
  }

  async searchByTitle(title: string): Promise<ResolverResult[]> {
    const query = title.trim()
    if (!query) return []
    const key = `search:${query.toLowerCase()}`
    if (this.hasCached(key)) return this.cached<ResolverResult[]>(key)!
    return this.coalesce(key, async () => {
      if (this.hasCached(key)) return this.cached<ResolverResult[]>(key)!
      const url = `https://store.steampowered.com/api/storesearch/?${new URLSearchParams({ term: query, cc: 'US', l: 'english' })}`
      const payload = await this.getJson(url)
      if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { items?: unknown }).items)) throw new Error('Steam response validation failed')
      const items = (payload as { items: unknown[] }).items
      if (!items.every(validCandidate)) throw new Error('Steam response validation failed')
      const results: ResolverResult[] = []
      for (const candidate of items.slice(0, Math.min(SEARCH_LIMIT, DETAIL_BUDGET))) {
        if (results.length >= 5) break
        const details = await this.fetchDetails(candidate.id)
        if (!details) continue
        const releaseDate = details.release_date?.date
        const year = typeof releaseDate === 'string' ? releaseDate.match(/\b(18|19|20|21)\d{2}\b/)?.[0] : undefined
        const platforms = details.platforms
        const platform = platforms ? ['windows', 'mac', 'linux'].filter(name => platforms[name as keyof typeof platforms] === true).join(', ') || null : null
        const genres = details.genres?.map(g => g.description) ?? []
        results.push({
          source: 'steam', externalId: String(candidate.id), canonicalUrl: `https://store.steampowered.com/app/${candidate.id}`,
          title: details.name, year: year ? Number(year) : null,
          coverImage: details.header_image ?? null,
          subtitle: genres.filter(Boolean).join(', ') || null,
          author: null,
          details: { platform, description: details.short_description ?? null, genres },
        })
      }
      this.store(key, results)
      return results
    })
  }
}

export const steamStoreService = new SteamStoreService()
