import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useAction, useMutation, usePaginatedQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { api } from '../../../..//convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { normalizeBookCover } from './normalizeBookCover'
import { useExpectedGeneration, withExpectedGeneration } from './restoreLifecycle'

export type ConvexBook = FunctionReturnType<typeof api.books.list>['page'][number]

type BooksPort = {
  books: ConvexBook[] | undefined
  loading: boolean
  loadMore?: () => void
  error: Error | null
  create: (input: { title: string; author: string; totalPages?: number; publishedYear?: number; description?: string; retryKey: string; source: { provider: string; id: string; summary: string; canonicalUrl?: string; coverId?: string } }) => Promise<{ id: Id<'items'>; created: boolean }>
  saveDetails: (input: { id: Id<'items'>; expectedRevision: number; title?: string; author?: string | null; publishedYear?: number | null; publisher?: string | null; totalPages?: number | null; isbn?: string | null; edition?: string | null; language?: string | null; description?: string | null; genres?: string[] }) => Promise<null>
  savePage: (input: { id: Id<'items'>; page: number; expectedPage: number | null }) => Promise<null>
  saveStatus: (input: { id: Id<'items'>; status: 'watchlist' | 'in_progress' | 'completed' | 'dropped' | 'paused' }) => Promise<null>
  saveRating: (input: { id: Id<'items'>; rating: number | null }) => Promise<null>
  saveRevisit: (input: { id: Id<'items'>; revisit: boolean | null }) => Promise<null>
  saveNote: (input: { id: Id<'items'>; note: string; expectedNote: string }) => Promise<null>
  saveCount: (input: { id: Id<'items'>; consumptionCount: number | null; expectedCount: number | null }) => Promise<null>
  logRead: (input: { id: Id<'items'>; intentId: string }) => Promise<null>
  remove: (input: { id: Id<'items'> }) => Promise<null>
  saveCover: (id: Id<'items'>, file: File) => Promise<void>
  removeCover: (input: { id: Id<'items'> }) => Promise<null>
  restoreProviderCover: (input: { id: Id<'items'> }) => Promise<string>
  loadProviderCover: (input: { id: Id<'items'>; retry: boolean }) => Promise<string>
  resetDemo: () => Promise<null>
  searchProvider: (input: { query: string }) => Promise<Array<{ provider: string; id: string; title: string; author: string; summary: string; canonicalUrl: string; publishedYear?: number; coverId?: string }>>
}
const BooksContext = createContext<BooksPort | null>(null)

export function BooksPortProvider({ children }: { children: ReactNode }) {
  const expectedGeneration = useExpectedGeneration()
  const booksPage = usePaginatedQuery(api.books.list, {}, { initialNumItems: 50 })
  const books = booksPage.results
  const createMutation = useMutation(api.books.create)
  const saveDetailsMutation = useMutation(api.books.saveDetails)
  const savePageMutation = useMutation(api.books.savePage)
  const saveStatusMutation = useMutation(api.books.saveStatus)
  const saveRatingMutation = useMutation(api.books.saveRating)
  const saveRevisitMutation = useMutation(api.books.saveRevisit)
  const saveNoteMutation = useMutation(api.books.saveNote)
  const saveCountMutation = useMutation(api.books.saveCount)
  const logReadMutation = useMutation(api.books.logRead)
  const removeMutation = useMutation(api.books.remove)
  const removeCoverMutation = useMutation(api.books.removeCover)
  const saveCoverAction = useAction(api.bookCovers.saveCustom)
  const loadProviderCoverAction = useAction(api.bookCovers.loadProvider)
  const restoreProviderCoverAction = useAction(api.bookCovers.restoreProvider)
  const resetMutation = useMutation(api.books.resetDemo)
  const providerSearch = useAction(api.books.providerSearch)
  const value = useMemo<BooksPort>(() => ({
    books,
    loading: booksPage.status === 'LoadingFirstPage',
    loadMore: booksPage.status === 'CanLoadMore' ? () => booksPage.loadMore(50) : undefined,
    error: null,
    create: async input => {
      const result = await createMutation(withExpectedGeneration(input, expectedGeneration))
      if (result.created && input.source.provider === 'openlibrary') void loadProviderCoverAction({ id: result.id, retry: false }).catch(() => undefined)
      return result
    },
    saveDetails: input => saveDetailsMutation(input),
    savePage: input => savePageMutation(input),
    saveStatus: input => saveStatusMutation(input),
    saveRating: input => saveRatingMutation(input),
    saveRevisit: input => saveRevisitMutation(input),
    saveNote: input => saveNoteMutation(input),
    saveCount: input => saveCountMutation(input),
    logRead: input => logReadMutation(input),
    remove: input => removeMutation(input),
    saveCover: async (id, file) => {
      const normalized = await normalizeBookCover(file)
      await saveCoverAction({ id, bytes: await normalized.arrayBuffer() })
    },
    removeCover: input => removeCoverMutation(input),
    restoreProviderCover: input => restoreProviderCoverAction(input),
    loadProviderCover: input => loadProviderCoverAction(input),
    resetDemo: () => resetMutation({ confirmation: 'RESET_FICTIONAL_BOOKS_DEMO' }),
    searchProvider: input => providerSearch(input),
  }), [books, booksPage.status, booksPage.loadMore, createMutation, saveDetailsMutation, savePageMutation, saveStatusMutation, saveRatingMutation, saveRevisitMutation, saveNoteMutation, saveCountMutation, logReadMutation, removeMutation, removeCoverMutation, saveCoverAction, loadProviderCoverAction, restoreProviderCoverAction, resetMutation, providerSearch, expectedGeneration])
  return <BooksContext.Provider value={value}>{children}</BooksContext.Provider>
}

export function useBooksPort() {
  const port = useContext(BooksContext)
  if (!port) throw new Error('BooksPortProvider is required')
  return port
}

export function bookId(value: string) { return value as Id<'items'> }
