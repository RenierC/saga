// Small pure helpers the providers share (bounded fetch, light parsing). No ctx, no provider imports.
import type { Fetcher } from './types'

export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function text(value: unknown, max = 500): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
}

/** Provider markup as plain text: tags dropped, entities decoded, `<br>` and `</p>` kept as line and paragraph breaks. */
export function htmlText(value: unknown, max = 10_000): string | null {
  if (typeof value !== 'string') return null
  const clean = value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/(?:p|div|h[1-6])\s*>/gi, '\n\n')
    .replace(/<br\s*\/?>|<\/li\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|[lr][sd]quo|[nm]dash|hellip);/gi, (_match, code: string) => {
      if (code[0] === '#') {
        const hex = code[1]?.toLowerCase() === 'x'
        const n = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10)
        return Number.isSafeInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '
      }
      return (
        (
          {
            amp: '&',
            lt: '<',
            gt: '>',
            quot: '"',
            apos: "'",
            nbsp: ' ',
            lsquo: '‘',
            rsquo: '’',
            ldquo: '“',
            rdquo: '”',
            ndash: '–',
            mdash: '—',
            hellip: '…',
          } as Record<string, string>
        )[code.toLowerCase()] ?? ' '
      )
    })
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return clean ? clean.slice(0, max) : null
}

/** The URL if it is a plain https link, else undefined. */
export function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? value : undefined
  } catch {
    return undefined
  }
}

/** `value` without its null and undefined fields (provider output → optional Convex fields). */
export function present<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null && field !== undefined)) as {
    [K in keyof T]?: NonNullable<T[K]>
  }
}

export const MAX_BYTES = 1_000_000

/** Reads a response body, failing once it passes `limit` bytes even when no content-length was sent. */
export async function boundedBody(response: Response, name: string, limit = MAX_BYTES): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel()
    throw new Error(`${name} response exceeds size limit`)
  }
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new Error(`${name} response exceeds size limit`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

/** GET a JSON document: 5 s timeout (or `timeoutMs`), no redirects, 1 MB cap (or `limit`). A 404 is `null`; every other
 * failure throws. */
export async function fetchJson(
  fetcher: Fetcher,
  name: string,
  url: string,
  {
    headers = {},
    timeoutMs = 5_000,
    limit = MAX_BYTES,
  }: { headers?: Record<string, string>; timeoutMs?: number; limit?: number } = {},
): Promise<unknown> {
  let response: Response
  try {
    response = await fetcher(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
      headers: { accept: 'application/json', ...headers },
    })
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
      throw new Error(`${name} request timed out`, { cause: error })
    throw new Error(`${name} could not be reached`, { cause: error })
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel()
    throw new Error(`${name} redirects are not allowed`)
  }
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 404) return null
    throw new Error(`${name} request failed (HTTP ${response.status})`)
  }
  try {
    return JSON.parse(new TextDecoder().decode(await boundedBody(response, name, limit)))
  } catch (error) {
    if (error instanceof Error && error.message.includes('size limit')) throw error
    throw new Error(`${name} returned invalid JSON`, { cause: error })
  }
}
