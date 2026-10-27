import { useCallback, useEffect, useRef, useState } from 'react'
import { useEnrichItem } from './queryhooks'
import { useLibraryRuntime } from './libraryRuntime'
import { isSelectedSteamHeader } from '@saga/shared/steamCover'

type MetadataInput = {
  itemId: string | undefined
  category: string
  details: Record<string, unknown> | null
  providerIdentity: { source: string; externalId: string } | null
  coverImage: string | null
}

const supportedCategories = new Set(['series', 'books', 'anime', 'movies', 'games'])
const supportedSources: Record<string, readonly string[]> = {
  anime: ['kitsu'], series: ['tvmaze'], books: ['openlibrary'], movies: ['omdb', 'imdb', 'cinemeta'], games: ['steam'],
}
const requiredDetails: Record<string, readonly string[]> = {
  books: ['author', 'totalPages', 'publisher', 'publishedYear'],
  movies: ['runtime', 'director', 'plot', 'genres', 'imdbRating'],
  series: ['totalSeasons', 'totalEpisodes', 'network', 'showStatus'],
  anime: ['animeMetadataChecked'],
  games: ['description'],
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
  if (category === 'games' && details?.descriptionChecked === true) return true
  return Boolean(required && details && required.every(field => hasMeaningfulValue(details[field], field)))
}

type Feedback = { key: string; unavailable: boolean }

export function syncDetailDraftsFromItem(
  item: { notes: string | null; rating: number | null },
  editing: boolean,
  setNotes: (value: string) => void,
  setRating: (value: number | null) => void,
) {
  if (editing) return
  setNotes(item.notes || '')
  setRating(item.rating ?? null)
}

export function useDetailMetadata(input: MetadataInput) {
  const runtime = useLibraryRuntime()
  const enrichment = useEnrichItem()
  const key = `${runtime.library}:${input.itemId ?? ''}`
  const attemptedKey = useRef<string | null>(null)
  const currentKey = useRef(key)
  const initializedKey = useRef(key)
  const [feedback, setFeedback] = useState<Feedback>({ key, unavailable: false })
  const needsSteamPortraitUpgrade = input.category === 'games' && input.providerIdentity?.source === 'steam'
    && input.details?.steamPortraitChecked !== true
    && (input.coverImage == null || isSelectedSteamHeader(input.coverImage, input.providerIdentity.externalId))
  const eligible = Boolean(
    input.itemId && supportedCategories.has(input.category) &&
    input.providerIdentity?.source && supportedSources[input.category]?.includes(input.providerIdentity.source) && input.providerIdentity.externalId.trim() &&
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
