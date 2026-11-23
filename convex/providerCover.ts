export const OPEN_LIBRARY_COVER_TIMEOUT_MS = 6_000
export const OPEN_LIBRARY_COVER_MAX_BYTES = 8 * 1024 * 1024
export type CoverFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export function mayRetryProviderCover(state: string | undefined, retries: number): boolean {
  return state === 'failed' && Number.isInteger(retries) && retries < 1
}

async function boundedBody(response: Response, maximum: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maximum) throw new Error('Open Library cover exceeds the 8 MiB download limit.')
  if (!response.body) throw new Error('Open Library returned an empty cover response.')
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maximum) { await reader.cancel(); throw new Error('Open Library cover exceeds the 8 MiB download limit.') }
      parts.push(value)
    }
  } finally { reader.releaseLock() }
  const result = new Uint8Array(size)
  let offset = 0
  for (const part of parts) { result.set(part, offset); offset += part.byteLength }
  return result
}

export async function fetchOpenLibraryCover(coverId: string, fetcher: CoverFetch = fetch): Promise<Uint8Array | null> {
  if (!/^\d{1,12}$/.test(coverId)) throw new Error('Open Library cover identifier is invalid.')
  const url = new URL(`https://covers.openlibrary.org/b/id/${coverId}-L.jpg`)
  url.searchParams.set('default', 'false')
  const paddedId = coverId.padStart(10, '0')
  const signal = AbortSignal.timeout(OPEN_LIBRARY_COVER_TIMEOUT_MS)
  const request = {
    headers: { Accept: 'image/jpeg', 'User-Agent': 'Saga local Books experiment (selected cover)' },
    signal,
  } satisfies RequestInit
  let response: Response
  try {
    response = await fetcher(url, { ...request, redirect: 'manual' })
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('limit')) throw cause
    if (cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError')) throw new Error('Open Library cover request timed out. Retry once from artwork settings.')
    throw new Error('Open Library cover could not be reached. Retry once from artwork settings.')
  }
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get('location')
    if (!location) throw new Error('Open Library cover redirect omitted its destination.')
    const archiveUrl = new URL(location, url)
    const archivePattern = /^\/download\/l_covers_(\d{4})\/l_covers_\1_\d{1,3}\.zip\/(\d{10})-L\.jpg$/
    const archiveMatch = archivePattern.exec(archiveUrl.pathname)
    if (archiveUrl.origin !== 'https://archive.org' || archiveMatch?.[2] !== paddedId || archiveUrl.search) {
      throw new Error('Open Library cover redirected outside its validated archive mirror path.')
    }
    try { response = await fetcher(archiveUrl, { ...request, redirect: 'manual' }) }
    catch (cause) {
      if (cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError')) throw new Error('Open Library cover download timed out. Retry once from artwork settings.')
      throw new Error('Open Library cover download could not be reached. Retry once from artwork settings.')
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const mirrorLocation = response.headers.get('location')
      if (!mirrorLocation) throw new Error('Open Library cover mirror omitted its file destination.')
      const mirrorUrl = new URL(mirrorLocation, archiveUrl)
      const archivePath = new RegExp(`^/\\d+/items/l_covers_${archiveMatch[1]}/l_covers_${archiveMatch[1]}_\\d{1,3}\\.zip$`)
      if (!/^https:\/\/ia\d{6}\.us\.archive\.org$/.test(mirrorUrl.origin) || mirrorUrl.pathname !== '/view_archive.php' ||
        [...mirrorUrl.searchParams.keys()].sort().join(',') !== 'archive,file' || mirrorUrl.searchParams.get('file') !== `${paddedId}-L.jpg` ||
        !archivePath.test(mirrorUrl.searchParams.get('archive') ?? '')) {
        throw new Error('Open Library cover archive mirror destination was not valid for the selected cover ID.')
      }
      try { response = await fetcher(mirrorUrl, { ...request, redirect: 'error' }) }
      catch (cause) {
        if (cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError')) throw new Error('Open Library cover download timed out. Retry once from artwork settings.')
        throw new Error('Open Library cover download could not be reached. Retry once from artwork settings.')
      }
      if (response.url) {
        const finalUrl = new URL(response.url)
        if (!/^ia\d{6}\.us\.archive\.org$/.test(finalUrl.hostname) || finalUrl.pathname !== '/view_archive.php' || finalUrl.searchParams.get('file') !== `${paddedId}-L.jpg`) {
          throw new Error('Open Library cover mirror redirected outside its validated archive path.')
        }
      }
    } else if (response.url && new URL(response.url).origin !== 'https://archive.org') {
      throw new Error('Open Library cover mirror redirected outside its allowed host.')
    }
  }
  if (response.status === 404 || response.status === 204) return null
  if (!response.ok) throw new Error(`Open Library cover request failed (HTTP ${response.status}). Retry once from artwork settings.`)
  if (response.url && !['https://covers.openlibrary.org', 'https://archive.org'].includes(new URL(response.url).origin) &&
    !/^ia\d{6}\.us\.archive\.org$/.test(new URL(response.url).hostname)) throw new Error('Open Library cover redirected outside its allowed host.')
  const type = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (type && type !== 'image/jpeg' && type !== 'application/octet-stream') throw new Error('Open Library returned an unexpected cover media type.')
  return await boundedBody(response, OPEN_LIBRARY_COVER_MAX_BYTES)
}
