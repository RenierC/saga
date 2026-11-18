import { useCallback, useEffect, useRef, useState } from 'react'
import { useEnrichItem } from './queryhooks'
import { useLibraryRuntime } from './libraryRuntime'
import { isSelectedSteamHeader } from '@saga/shared/steamCover'

type MetadataInput = {
  itemId: string | undefined
  category: string
  details: Record<string, unknown> | null
  externalIds: readonly { source: string; externalId: string }[]
  coverImage: string | null
}

const supportedCategories = new Set(['series', 'books', 'anime', 'movies', 'games'])
const supportedSources: Record<string, readonly string[]> = {
  anime: ['kitsu'], series: ['tvmaze'], books: ['openlibrary'], movies: ['omdb', 'imdb', 'cinemeta'], games: ['steam'],
}
export function selectMetadataIdentity<T extends { source: string; externalId: string }>(category: string, identities: readonly T[]): T | undefined {
  return identities.find(entry => supportedSources[category]?.includes(entry.source) && entry.externalId.trim())
}

const requiredDetails: Record<string, readonly string[]> = {
  books: ['author', 'totalPages', 'publisher', 'publishedYear'],
  movies: ['runtime', 'director', 'plot', 'genres', 'imdbRating'],
  series: ['network', 'showStatus', 'description', 'genres'],
  anime: ['animeMetadataChecked'],
  games: ['platform', 'description', 'genres'],
}

function hasMeaningfulValue(value: unknown, field: string): boolean {
  if (value == null) return false
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return false
    if (field === 'genres') {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (Array.isArray(parsed)) return parsed.length > 0
      } catch { /* A non-JSON genre string is meaningful text. */ }
    }
    return true
  }
  if (Array.isArray(value)) return value.length > 0
  return true
}

function hasCompleteDetails(category: string, details: Record<string, unknown> | null): boolean {
  const required = requiredDetails[category]
  return Boolean(required && details && required.every(field =>
    hasMeaningfulValue(details[field], field) ||
    (field === 'description' && category === 'games' && details.descriptionChecked === true) ||
    (field === 'genres' && details.genresChecked === true),
  ))
}

type Feedback = { key: string; unavailable: boolean }

export function useDetailMetadata(input: MetadataInput) {
  const runtime = useLibraryRuntime()
  const enrichment = useEnrichItem(input.category === 'series' ? { retry: false } : undefined)
  const providerIdentity = selectMetadataIdentity(input.category, input.externalIds)
  const key = `${runtime.library}:${input.itemId ?? ''}`
  const attemptedKey = useRef<string | null>(null)
  const currentKey = useRef(key)
  const initializedKey = useRef(key)
  const [feedback, setFeedback] = useState<Feedback>({ key, unavailable: false })
  const needsSteamPortraitUpgrade = input.category === 'games' && providerIdentity?.source === 'steam'
    && input.details?.steamPortraitChecked !== true
    && (input.coverImage == null || isSelectedSteamHeader(input.coverImage, providerIdentity.externalId))
  const eligible = Boolean(
    input.itemId && supportedCategories.has(input.category) &&
    providerIdentity &&
    (!hasCompleteDetails(input.category, input.details) || needsSteamPortraitUpgrade),
  )

  const run = useCallback(async (itemId: string, requestKey: string) => {
    try {
      const result = await enrichment.mutateAsync({ id: itemId })
      if (currentKey.current !== requestKey) return
      if (result.error || result.reason === 'no_metadata' || (result.enriched === true && (!result.details || Object.keys(result.details).length === 0))) {
        setFeedback({ key: requestKey, unavailable: true })
      } else {
        setFeedback({ key: requestKey, unavailable: false })
      }
    } catch {
      if (currentKey.current === requestKey) setFeedback({ key: requestKey, unavailable: true })
    }
  }, [enrichment.mutateAsync])

  useEffect(() => {
    currentKey.current = key
    if (initializedKey.current !== key) {
      initializedKey.current = key
      attemptedKey.current = null
    }
    setFeedback({ key, unavailable: false })
  }, [key])

  useEffect(() => {
    if (!eligible || !input.itemId || attemptedKey.current === key) return
    attemptedKey.current = key
    void run(input.itemId, key)
  }, [eligible, input.itemId, key, run])

  const retry = useCallback(async () => {
    if (!eligible || !input.itemId || enrichment.isPending) return
    attemptedKey.current = key
    setFeedback({ key, unavailable: false })
    await run(input.itemId, key)
  }, [eligible, input.itemId, enrichment.isPending, key, run])

  return {
    unavailable: feedback.key === key && feedback.unavailable,
    isPending: enrichment.isPending,
    retry,
  }
}
