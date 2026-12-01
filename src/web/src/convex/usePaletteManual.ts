import { useMutation } from 'convex/react'
import { useRef } from 'react'
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import type { CreateItemRequest } from '@/lib/domain'

type Payload = CreateItemRequest & { submissionToken: string }
type Progress = { id?: Id<'items'>; covered: boolean }

export function validatePaletteManual(payload: CreateItemRequest) {
  const remote = payload.coverImage?.trim() || null
  if (remote) {
    const managedRemote = payload.category === 'books' || payload.category === 'anime'
    if (remote.length > 2000) throw new Error('Artwork URL is too long')
    let url: URL
    try { url = new URL(remote) } catch { throw new Error('Enter a valid HTTPS cover URL.') }
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Cover URL must use HTTPS without credentials.')
    if (managedRemote && ((url.port && url.port !== '443') || url.hash)) throw new Error('Artwork URL must use HTTPS on port 443 without a fragment')
  }
}

export function usePaletteManual() {
  const createBook = useMutation(api.books.create)
  const createAnime = useMutation(api.anime.create)
  const createMovie = useMutation(api.movies.create)
  const createSeries = useMutation(api.series.create)
  const createGame = useMutation(api.games.create)
  const bookRemote = useMutation(api.books.setRemoteCover)
  const animeRemote = useMutation(api.animeArtwork.setArtwork)
  const movieRemote = useMutation(api.movies.setArtwork)
  const seriesRemote = useMutation(api.series.setArtwork)
  const gameRemote = useMutation(api.games.setArtwork)
  const progress = useRef(new Map<string, Progress>())

  return async (payload: Payload) => {
    const token = payload.submissionToken
    const status = payload.status ?? 'watchlist'
    const note = payload.notes ?? ''
    const remote = payload.coverImage?.trim() || null
    validatePaletteManual(payload)
    let operation = progress.current.get(token)
    if (!operation) { operation = { covered: false }; progress.current.set(token, operation) }
    if (!operation.id) {
      const fields = { title: payload.title, status, note }
      switch (payload.category) {
        case 'books': operation.id = (await createBook({ ...fields, author: '', ...(payload.year == null ? {} : { publishedYear: payload.year }), retryKey: token, source: { provider: 'manual', id: '', summary: '' } })).id; break
        case 'anime': operation.id = (await createAnime({ ...fields, year: payload.year ?? null, totalEpisodes: null, intentId: token })).id; break
        case 'movies': operation.id = (await createMovie({ ...fields, ...(payload.year == null ? {} : { year: payload.year }), intentId: token })).id; break
        case 'series': operation.id = (await createSeries({ ...fields, ...(payload.year === undefined ? {} : { year: payload.year }), intentId: token })).id; break
        case 'games': operation.id = (await createGame({ ...fields, ...(payload.year === undefined ? {} : { year: payload.year }), intentId: token })).id; break
      }
    }
    const id = operation.id
    if (!id) throw new Error('Choose a supported category.')
    if (!operation.covered && remote) {
      try {
        const args = { id, intentId: `${token}:cover`, expectedRevision: 0, choice: { kind: 'remote' as const, url: remote } }
        switch (payload.category) {
          case 'books': await bookRemote({ id, url: remote }); break
          case 'anime': await animeRemote(args); break
          case 'movies': await movieRemote(args); break
          case 'series': await seriesRemote(args); break
          case 'games': await gameRemote(args); break
        }
        operation.covered = true
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Could not save cover.'
        throw new Error(`Item created, but its cover could not be saved: ${message} Retry to finish.`)
      }
    }
    return { item: { id: String(id) } }
  }
}
