import type { ResolverResult } from '@saga/shared/types'

type KitsuOptions = { fetch?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>; timeoutMs?: number; maxBytes?: number; maxConcurrent?: number; maxQueued?: number }

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

const BASE = 'https://kitsu.io/api/edge'
// Avoid indefinite provider-wide stalls while still honoring ordinary Retry-After values.
const MAX_COOLDOWN_MS = 60 * 60 * 1000
const retryAfterMs = (value: string | null) => {
  if (value === null) return null
  const raw = value.trim()
  const numeric = /^[0-9]+(?:[.][0-9]+)?$/.test(raw)
  const seconds = numeric ? Number(raw) : NaN
  const parsed = numeric
    ? Number.isFinite(seconds) && Number.isFinite(seconds * 1000) ? seconds * 1000 : MAX_COOLDOWN_MS
    : Date.parse(raw) - Date.now()
  return Number.isFinite(parsed) ? Math.min(MAX_COOLDOWN_MS, Math.max(0, parsed)) : null
}

export class KitsuService {
  private readonly fetcher: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
  private readonly timeoutMs: number
  private readonly maxBytes: number
  private readonly maxConcurrent: number
  private readonly maxQueued: number
  private active = 0
  private readonly queue: Array<() => void> = []
  private readonly inflight = new Map<string, Promise<unknown>>()
  private cooldownUntil = 0

  constructor(options: KitsuOptions = {}) {
    this.fetcher = options.fetch ?? fetch
    this.timeoutMs = options.timeoutMs ?? 8_000
    this.maxBytes = options.maxBytes ?? 1_000_000
    this.maxConcurrent = options.maxConcurrent ?? 3
    this.maxQueued = options.maxQueued ?? 20
    if (!Number.isInteger(this.maxConcurrent) || this.maxConcurrent < 1 || !Number.isInteger(this.maxQueued) || this.maxQueued < 0) throw new Error('Kitsu limits must be non-negative integers with at least one concurrent slot')
  }

  private async bounded<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active < this.maxConcurrent) this.active++
    else {
      if (this.queue.length >= this.maxQueued) throw new Error('Kitsu request queue is full')
      await new Promise<void>(resolve => this.queue.push(resolve))
    }
    try { return await operation() } finally {
      const next = this.queue.shift()
      if (next) next()
      else this.active--
    }
  }

  private async request(path: string): Promise<unknown> {
    const url = `${BASE}${path}`
    const existing = this.inflight.get(url)
    if (existing) return existing
    const pending = this.bounded(async () => {
      const remainingCooldown = this.cooldownUntil - Date.now()
      if (remainingCooldown > 0) throw new Error(`Kitsu is in cooldown; retry after ${remainingCooldown}ms`)
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), this.timeoutMs)
      try {
        const response = await this.fetcher(url, { signal: controller.signal, headers: { accept: 'application/vnd.api+json' } })
        if (!response.ok) {
          const retry = response.status === 429 ? retryAfterMs(response.headers.get('retry-after')) : null
          if (retry !== null) this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + retry)
          throw new Error(response.status === 429 ? `Kitsu rate limited${retry === null ? '' : `; retry after ${retry}ms`}` : `Kitsu request failed (${response.status})`)
        }
        const declaredLength = Number(response.headers.get('content-length'))
        if (Number.isFinite(declaredLength) && declaredLength > this.maxBytes) throw new Error('Kitsu response exceeds size limit')
        const reader = response.body?.getReader()
        if (!reader) throw new Error('Kitsu response has no body')
        const chunks: Uint8Array[] = []
        let total = 0
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          total += value.byteLength
          if (total > this.maxBytes) { await reader.cancel(); throw new Error('Kitsu response exceeds size limit') }
          chunks.push(value)
        }
        const bytes = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
        const text = new TextDecoder().decode(bytes)
        try { return JSON.parse(text) as unknown } catch { throw new Error('Kitsu returned malformed JSON') }
      } finally { clearTimeout(timer) }
    })
    this.inflight.set(url, pending)
    try { return await pending } finally { this.inflight.delete(url) }
  }

  private map(value: unknown): ResolverResult {
    if (!isRecord(value) || value.type !== 'anime' || typeof value.id !== 'string' || !/^\d+$/.test(value.id) || !isRecord(value.attributes)) throw new Error('Kitsu returned an invalid anime record')
    const id = value.id
    const a = value.attributes
    const titles = isRecord(a.titles) ? a.titles : {}
    const title = [a.canonicalTitle, titles.en, titles.en_jp].find(v => typeof v === 'string' && v.trim())
    if (typeof title !== 'string') throw new Error('Kitsu anime record has no title')
    const year = typeof a.startDate === 'string' && /^\d{4}/.test(a.startDate) ? Number(a.startDate.slice(0, 4)) : null
    const poster = isRecord(a.posterImage) ? a.posterImage : {}
    const coverImage = [poster.small, poster.medium, poster.large, poster.original].find(v => typeof v === 'string')
    const detail = {
      description: typeof a.synopsis === 'string' ? a.synopsis : null,
      totalEpisodes: typeof a.episodeCount === 'number' && Number.isSafeInteger(a.episodeCount) && a.episodeCount >= 0 ? a.episodeCount : null,
      animeType: typeof a.showType === 'string' ? a.showType : null,
      airingStatus: typeof a.status === 'string' ? a.status : null,
    }
    return { source: 'kitsu', externalId: id, title, year, coverImage: typeof coverImage === 'string' ? coverImage : null, subtitle: null, canonicalUrl: `https://kitsu.io/anime/${id}`, details: detail }
  }

  async searchByTitle(query: string): Promise<ResolverResult[]> {
    const payload = await this.request(`/anime?filter%5Btext%5D=${encodeURIComponent(query)}&page%5Blimit%5D=10`)
    if (!isRecord(payload) || !Array.isArray(payload.data)) throw new Error('Kitsu search returned malformed data')
    return payload.data.map(record => this.map(record))
  }

  async fetchAnimeById(id: string): Promise<Record<string, unknown> | null> {
    if (!/^\d+$/.test(id)) throw new Error('Invalid Kitsu anime ID')
    const payload = await this.request(`/anime/${encodeURIComponent(id)}`)
    if (!isRecord(payload) || !isRecord(payload.data)) throw new Error('Kitsu detail returned malformed data')
    const record = payload.data
    if (record.id !== id || record.type !== 'anime') throw new Error('Kitsu detail identity mismatch')
    const mapped = this.map(record)
    return { title: mapped.title, year: mapped.year, coverImage: mapped.coverImage, canonicalUrl: mapped.canonicalUrl, ...mapped.details }
  }

}

export const kitsuService = new KitsuService()
