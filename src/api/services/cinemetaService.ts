import type { ResolverResult } from '@saga/shared/types'

type ProviderFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
type MovieMeta = {
  id: string; type: 'movie'; name: string; year?: number | string | null; releaseInfo?: unknown; poster?: string | null; description?: string | null
  runtime?: string | null; imdbRating?: number | string | null; genres?: string[] | null; director?: string[] | string | null
  cast?: string[] | null; writer?: string[] | null; country?: string[] | string | null; released?: string | null
}
const HOST = 'https://v3-cinemeta.strem.io'
const ID_PATTERN = /^tt[0-9]{7,10}$/
const MAX_RESULTS = 8
const MAX_BODY_BYTES = 1_000_000
const MAX_CACHE = 128
const MAX_QUEUE = 32
const DEFAULT_TTL_MS = 30 * 60_000
const MAX_TTL_MS = 6 * 60 * 60_000

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function validMeta(value: unknown): value is MovieMeta {
  return record(value) && typeof value.id === 'string' && ID_PATTERN.test(value.id)
    && value.type === 'movie' && typeof value.name === 'string' && value.name.trim().length > 0
}
function normalizeYear(meta: MovieMeta): number | null {
  if (meta.releaseInfo !== undefined) {
    if (typeof meta.releaseInfo !== 'string') return null
    const match = /^\s*(\d{4})\s*$/.exec(meta.releaseInfo)
    if (!match) return null
    const year = Number(match[1])
    return year >= 1800 && year <= 2100 ? year : null
  }
  return typeof meta.year === 'number' && Number.isInteger(meta.year) && meta.year >= 1800 && meta.year <= 2100 ? meta.year : null
}
function optionalFieldsValid(meta: Record<string, unknown>): boolean {
  const stringFields = ['poster', 'description', 'runtime', 'released']
  const scalarFields = ['year', 'imdbRating']
  const arrayFields = ['genres', 'director', 'cast', 'writer', 'country']
  return stringFields.every(key => meta[key] == null || typeof meta[key] === 'string')
    && scalarFields.every(key => meta[key] == null || typeof meta[key] === 'number' || typeof meta[key] === 'string')
    && arrayFields.every(key => meta[key] == null || (Array.isArray(meta[key]) && meta[key].every(value => typeof value === 'string'))
      || ((key === 'director' || key === 'country') && typeof meta[key] === 'string'))
}

export class CinemetaService {
  private readonly cache = new Map<string, { expiresAt: number; value: unknown }>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  private active = 0
  private readonly waiters: Array<() => void> = []
  private cooldownUntil = 0

  constructor(private readonly fetcher: ProviderFetcher = fetch, private readonly timeoutMs = 5_000,
    private readonly now: () => number = Date.now) {}

  async searchByTitle(query: string): Promise<ResolverResult[]> {
    const q = query.trim()
    if (!q) return []
    if (q.length > 200) throw new Error('Cinemeta search query exceeds size limit')
    const key = `search:${q.toLocaleLowerCase()}`
    const payload = await this.requestJson(key, `${HOST}/catalog/movie/top/search=${encodeURIComponent(q)}.json`)
    try {
      if (!record(payload) || !Array.isArray(payload.metas)) throw new Error('Malformed Cinemeta search response')
      const metas = payload.metas
      if (metas.some(value => !record(value) || typeof value.id !== 'string' || !ID_PATTERN.test(value.id)
        || typeof value.type !== 'string' || typeof value.name !== 'string' || !value.name.trim() || !optionalFieldsValid(value))) throw new Error('Malformed Cinemeta search candidate')
      return metas.filter(validMeta).slice(0, MAX_RESULTS).map((movie): ResolverResult => ({
        source: 'cinemeta', externalId: movie.id, canonicalUrl: `https://www.imdb.com/title/${movie.id}/`,
        title: movie.name, year: normalizeYear(movie),
        coverImage: typeof movie.poster === 'string' && movie.poster.startsWith('https://') ? movie.poster : null,
        subtitle: normalizeYear(movie)?.toString() ?? null, details: null,
      }))
    } catch (error) {
      this.cache.delete(key)
      throw error
    }
  }

  async getMovieById(id: string): Promise<MovieMeta> {
    if (!ID_PATTERN.test(id)) throw new Error('Invalid IMDb movie ID')
    const key = `detail:${id}`
    const payload = await this.requestJson(key, `${HOST}/meta/movie/${encodeURIComponent(id)}.json`)
    try {
      if (!record(payload) || !validMeta(payload.meta) || payload.meta.id !== id || !optionalFieldsValid(payload.meta)) throw new Error('Cinemeta returned a mismatched movie identity')
      return payload.meta
    } catch (error) {
      this.cache.delete(key)
      throw error
    }
  }

  private async requestJson(key: string, url: string): Promise<unknown> {
    const cached = this.cache.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached.value
    if (cached) this.cache.delete(key)
    const pending = this.inflight.get(key)
    if (pending) return pending
    const operation = this.performRequest(url).then(({ body, ttl }) => {
      this.cache.set(key, { expiresAt: Date.now() + ttl, value: body })
      while (this.cache.size > MAX_CACHE) this.cache.delete(this.cache.keys().next().value!)
      return body
    }).finally(() => this.inflight.delete(key))
    this.inflight.set(key, operation)
    return operation
  }

  private async performRequest(url: string): Promise<{ body: unknown; ttl: number }> {
    const controller = new AbortController()
    let rejectTimeout!: (error: Error) => void
    const timeoutPromise = new Promise<never>((_resolve, reject) => { rejectTimeout = reject })
    void timeoutPromise.catch(() => {})
    const timer = setTimeout(() => { controller.abort(); rejectTimeout(new Error('Cinemeta operation timed out')) }, this.timeoutMs)
    let acquired = false
    try {
      await this.acquire(this.now() + this.timeoutMs)
      acquired = true
      const response = await Promise.race([this.fetcher(url, { signal: controller.signal, redirect: 'manual', headers: { accept: 'application/json' } }), timeoutPromise])
      if (response.status === 429 || response.status === 503) {
        const retryAfter = response.headers.get('retry-after')
        const numericDelay = retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter) ? Number(retryAfter) * 1000 : NaN
        const dateDelay = retryAfter ? Date.parse(retryAfter) - this.now() : NaN
        const delay = Number.isFinite(numericDelay) ? numericDelay : Number.isFinite(dateDelay) ? Math.max(0, dateDelay) : 2_000
        this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + delay)
      }
      if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new Error('Cinemeta redirects are not allowed') }
      if (!response.ok) { await response.body?.cancel(); throw new Error(`Cinemeta request failed (${response.status})`) }
      const length = Number(response.headers.get('content-length'))
      if (Number.isFinite(length) && length > MAX_BODY_BYTES) { await response.body?.cancel(); throw new Error('Cinemeta response exceeds size limit') }
      const reader = response.body?.getReader()
      if (!reader) throw new Error('Cinemeta response body is missing')
      const chunks: Uint8Array[] = []
      let total = 0
      while (true) {
        const { done, value } = await Promise.race([reader.read(), timeoutPromise])
        if (done) break
        total += value.byteLength
        if (total > MAX_BODY_BYTES) { await reader.cancel(); throw new Error('Cinemeta response exceeds size limit') }
        chunks.push(value)
      }
      const bytes = new Uint8Array(total)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
      let body: unknown
      try { body = JSON.parse(new TextDecoder().decode(bytes)) } catch { throw new Error('Malformed Cinemeta JSON') }
      const rawTtl = record(body) && typeof body.cacheMaxAge === 'number' && Number.isFinite(body.cacheMaxAge) ? body.cacheMaxAge : DEFAULT_TTL_MS / 1000
      return { body, ttl: Math.max(0, Math.min(MAX_TTL_MS, rawTtl * 1000)) }
    } finally { clearTimeout(timer); if (acquired) this.release() }
  }

  private async acquire(deadline: number): Promise<void> {
    if (this.cooldownUntil > this.now()) throw new Error('Cinemeta provider cooldown is active')
    if (this.active < 2) { this.active++; return }
    if (this.waiters.length >= MAX_QUEUE) throw new Error('Cinemeta request queue is full')
    await new Promise<void>((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        const index = this.waiters.indexOf(activate)
        if (index >= 0) this.waiters.splice(index, 1)
        reject(new Error('Cinemeta request queue wait timed out'))
      }, Math.max(0, deadline - this.now()))
      const activate = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (this.now() >= deadline) { this.release(); reject(new Error('Cinemeta request queue wait timed out')); return }
        if (this.cooldownUntil > this.now()) { this.release(); reject(new Error('Cinemeta provider cooldown is active')); return }
        resolve()
      }
      this.waiters.push(activate)
    })
  }
  private release(): void {
    const next = this.waiters.shift()
    if (next) next()
    else this.active--
  }
}

export const cinemetaService = new CinemetaService()
