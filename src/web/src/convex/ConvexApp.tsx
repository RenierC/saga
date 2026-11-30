import { SafeSelection } from './SafeSelection'
import { useQuery } from 'convex/react'
import { useGalleryParams } from './galleryParams'
import { usePaginatedQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { useLibraryNavigate } from './useLibraryNavigate'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { ConvexClientGate } from './ConvexClientGate'
import { useBooksPort } from './BooksContext'
import { BooksDetailRoute } from './BooksDetailRoute'
import { ConvexLayout as Layout } from './ConvexLayout'
import { HubProvider, useHub } from '@/lib/HubContext'
import { CommandPaletteProvider, useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { GalleryResultsView } from '@/components/GalleryPresentation'
import { mapBookToGallery } from './booksPresentation'
import { useGalleryContinuity } from '@/lib/galleryContinuity'
import { AnimeRoute } from './AnimeRoutes'
import { MoviesRoute } from './MoviesRoute'
import { GamesRoute } from './GamesRoute'
import { SeriesRoute } from './SeriesRoutes'
import { ActivityOverviewRoute } from './ActivityOverviewRoute'
import { ConvexReactClient } from 'convex/react'
import { ConvexPalette } from './ConvexPalette'
import { SettingsRoute } from './SettingsRoute'
import { useCategoryPreferences } from '@/lib/CategoryPreferences'
import { getCategoryLabel, PRIMARY_CATEGORIES } from '@/lib/categories'
import { Layout as AppLayout, type ConvexBooksShellData } from '@/components/Layout'

type BooksPage = ReturnType<typeof usePaginatedQuery<typeof api.books.list>>

function BooksGallery({ onAdd, page }: { onAdd: () => void; page: BooksPage }) {
  const books = page.results
  const loading = page.status === 'LoadingFirstPage'
  const onLoadMore = page.status === 'CanLoadMore' ? () => page.loadMore(50) : undefined
  const location = useLocation()
  const navigate = useLibraryNavigate()
  const [searchParams] = useSearchParamsCompat()
  const { selectedItemId, setSelectedItemId, setItemCount, viewMode } = useHub()
  const { capture } = useGalleryContinuity()
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set())
  const statusFilter = searchParams.get('status') ?? ''
  const allBooks = books ?? []
  const visible = useMemo(() => allBooks.map(mapBookToGallery), [allBooks])
  useEffect(() => { setItemCount(books?.length ?? null) }, [books?.length, setItemCount])
  const hasStatusFilter = ['watchlist', 'in_progress', 'completed', 'dropped', 'paused'].includes(statusFilter)
  const hasItems = useQuery(api.runtime.categoryHasItems, hasStatusFilter ? {category:'books'} : 'skip')
  const showFilteredEmpty = hasStatusFilter && hasItems === true
  return <div className="flex h-full min-h-0 flex-1 flex-col min-w-0">
    <GalleryResultsView items={visible} isLoading={loading || (hasStatusFilter && hasItems === undefined)} isFetching={false} error={null} viewMode={viewMode}
      selectedItemId={selectedItemId} activeCategory="books" showFilteredEmpty={showFilteredEmpty} imgErrors={imgErrors}
      onOpen={item => { capture(item.id); setSelectedItemId(item.id); navigate(`/books/${item.id}${location.search}`) }}
      onImgError={id => setImgErrors(current => new Set(current).add(id))} onRetry={() => {}}
      onAdd={onAdd} onClearFilter={() => { const params = new URLSearchParams(location.search); params.delete('status'); navigate({ pathname: '/books', search: params.toString() ? `?${params}` : '' }) }} />
    {onLoadMore && <button type="button" className="cmd-detail-disclosure mx-auto my-3" onClick={onLoadMore}>Load more books</button>}
  </div>
}

function useSearchParamsCompat() {
  const location = useLocation()
  return [useMemo(() => new URLSearchParams(location.search), [location.search])] as const
}

export function BooksRoute() {
  const gallery = useGalleryParams()
  const page = usePaginatedQuery(api.books.list, gallery, { initialNumItems: 50 })
  const { id } = useParams<{ id: string }>()
  const port = useBooksPort()
  const { setSelectedItemId } = useHub()
  const { openCmdK } = useCommandPalette()
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])
  const shell: ConvexBooksShellData = {
    itemCount: port.books?.length ?? 0,
    categoryCounts: { books: port.books?.length ?? 0, anime: 0, movies: 0, series: 0, games: 0 },
  }
  return <Layout convexBooks={shell}
      overrideContent={<BooksGallery page={page} onAdd={() => openCmdK({ mode: 'add' })} />}
      detailContent={id ? <SafeSelection key={id} id={id} category="books"><BooksDetailRoute id={id} /></SafeSelection> : undefined} />
}

export function FirstVisibleCategory() {
  const { visibleCategories } = useCategoryPreferences()
  return <Navigate to={`/${visibleCategories[0] ?? PRIMARY_CATEGORIES[0].key}`} replace />
}

export function CategoryVisibilityGuard({ children }: { children: ReactNode }) {
  const { isVisible } = useCategoryPreferences()
  const { pathname } = useLocation()
  const category = pathname.split('/').filter(Boolean)[0]
  if (PRIMARY_CATEGORIES.some(value => value.key === category) && !isVisible(category)) {
    const shell: ConvexBooksShellData = { itemCount: null, categoryCounts: {} }
    const content = <div className="flex h-full min-h-0 items-center justify-center p-6 text-center"><section className="max-w-md space-y-3"><h1 className="text-lg font-semibold">This item’s category is hidden</h1><p>Show {getCategoryLabel(category)} in Settings to view this item again.</p><Link className="text-sm text-primary underline" to="/settings#visible-categories">Manage visible categories</Link></section></div>
    return <AppLayout convexBooks={shell} overrideContent={content} detailContent={content} />
  }
  return children
}

function CategoryRoute({ children }: { children: ReactNode }) { return <CategoryVisibilityGuard>{children}</CategoryVisibilityGuard> }

function ConvexRoutes() {
  return <Routes>
    <Route path="/" element={<FirstVisibleCategory />} />
    <Route path="/books" element={<CategoryRoute><BooksRoute /></CategoryRoute>} />
    <Route path="/books/:id" element={<CategoryRoute><BooksRoute /></CategoryRoute>} />
    <Route path="/anime" element={<CategoryRoute><AnimeRoute /></CategoryRoute>} />
    <Route path="/anime/:id" element={<CategoryRoute><AnimeRoute /></CategoryRoute>} />
    <Route path="/movies" element={<CategoryRoute><MoviesRoute /></CategoryRoute>} />
    <Route path="/movies/:id" element={<CategoryRoute><MoviesRoute /></CategoryRoute>} />
    <Route path="/games" element={<CategoryRoute><GamesRoute /></CategoryRoute>} />
    <Route path="/games/:id" element={<CategoryRoute><GamesRoute /></CategoryRoute>} />
    <Route path="/series" element={<CategoryRoute><SeriesRoute /></CategoryRoute>} />
    <Route path="/series/:id" element={<CategoryRoute><SeriesRoute /></CategoryRoute>} />
    <Route path="/activity" element={<ActivityOverviewRoute />} />
    <Route path="/settings" element={<SettingsRoute />} />
    <Route path="/settings/*" element={<SettingsRoute />} />
    <Route path="/:category" element={<FirstVisibleCategory />} />
    <Route path="/:category/:id" element={<FirstVisibleCategory />} />
    <Route path="*" element={<FirstVisibleCategory />} />
  </Routes>
}

// A tab owns one client for its entire lifetime.
const clients = new Map<string, ConvexReactClient>()
export function ConvexApp() {
  const endpoint = import.meta.env.VITE_CONVEX_URL
  if (endpoint !== 'http://127.0.0.1:3220') return <div className="p-6 text-sm text-muted-foreground" role="alert">Saga needs its local library. Start it with `bun run dev`.</div>
  let client = clients.get(endpoint)
  if (!client) { client = new ConvexReactClient(endpoint); clients.set(endpoint, client) }
  return <ConvexClientGate client={client}><HubProvider><CommandPaletteProvider><ConvexRoutes /><ConvexPalette /></CommandPaletteProvider></HubProvider></ConvexClientGate>
}
