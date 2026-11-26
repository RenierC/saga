import { SafeSelection } from './SafeSelection'
import { useQuery } from 'convex/react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useGalleryParams } from './galleryParams'
import { usePaginatedQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { useLibraryNavigate } from './useLibraryNavigate'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { ConvexClientGate } from './ConvexClientGate'
import { useBooksPort } from './BooksContext'
import { BookEntryDialog } from './BookEntryDialog'
import { BooksDetailRoute } from './BooksDetailRoute'
import { ConvexLayout as Layout } from './ConvexLayout'
import { HubProvider, useHub } from '@/lib/HubContext'
import { CommandPaletteProvider } from '@/components/CommandPalette/useCommandPalette'
import { GalleryResultsView } from '@/components/GalleryPresentation'
import { mapBookToGallery } from './booksPresentation'
import { useGalleryContinuity } from '@/lib/galleryContinuity'
import { bookDetailPath } from './bookRouting'
import { AnimeRoute } from './AnimeRoutes'
import { MoviesRoute } from './MoviesRoute'
import { GamesRoute } from './GamesRoute'
import { SeriesRoute } from './SeriesRoutes'
import { ActivityOverviewRoute } from './ActivityOverviewRoute'
import { ConvexReactClient } from 'convex/react'
import { useLibrarySession } from '@/lib/LibrarySession'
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
  const location = useLocation()
  const navigate = useLibraryNavigate()
  const port = useBooksPort()
  const { setSelectedItemId } = useHub()
  const [entry, setEntry] = useState<'manual' | 'provider' | 'find' | null>(null)
  const [findText, setFindText] = useState('')
  const matches = useQuery(api.books.find, entry === 'find' && findText.trim() ? { text: findText.trim() } : 'skip')
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])
  const shell: ConvexBooksShellData = {
    itemCount: port.books?.length ?? 0,
    categoryCounts: { books: port.books?.length ?? 0, anime: 0, movies: 0, series: 0, games: 0 },
    onAdd: () => setEntry('provider'), addLabel: 'Search Open Library',
    onSearch: () => setEntry('find'), findLabel: 'Find in books',
    onManualAdd: () => setEntry('manual'), manualLabel: 'Add manually',
  }
  return <>
    <Layout convexBooks={shell}
      overrideContent={<><div className="flex flex-wrap items-center gap-2 px-3 pt-2 md:px-5" aria-label="Book actions"><div className="ml-auto flex flex-wrap gap-2"><button type="button" className="cmd-detail-disclosure" onClick={() => setEntry('find')}>Find in books</button><button type="button" className="cmd-detail-disclosure" onClick={() => setEntry('provider')}>Search Open Library</button><button type="button" className="cmd-detail-disclosure" onClick={() => setEntry('manual')}>Add manually</button></div></div><BooksGallery page={page} onAdd={() => setEntry('manual')} /></>}
      detailContent={id ? <SafeSelection key={id} id={id} category="books"><BooksDetailRoute id={id} /></SafeSelection> : undefined} />
    <Dialog open={entry === 'find'} onOpenChange={open => { if (!open) { setEntry(null); setFindText('') } }}><DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground"><header className="saga-drawer-head"><DialogTitle>Find in your books</DialogTitle></header><div className="saga-drawer-body"><label htmlFor="books-find">Find a title or author in your library</label><Input id="books-find" maxLength={120} value={findText} onChange={event => setFindText(event.target.value)} autoFocus />{matches?.map(row => <button key={row.id} type="button" className="w-full rounded-md border border-border p-3 text-left" onClick={() => { setEntry(null); setFindText(''); setSelectedItemId(row.id); navigate(bookDetailPath(row.id, location.search)) }}><strong>{row.title}</strong>{row.author && <span className="ml-2 text-xs text-muted-foreground">{row.author}</span>}</button>)}{matches?.length === 0 && findText.trim() && <p role="status">No matching books. You can add one manually.</p>}</div></DialogContent></Dialog>
    <BookEntryDialog open={entry === 'manual' || entry === 'provider'} mode={entry === 'provider' ? 'provider' : 'manual'} onClose={() => setEntry(null)} onManualEntry={() => setEntry('manual')} onCreated={createdId => { setEntry(null); setSelectedItemId(createdId); navigate(bookDetailPath(createdId, location.search)) }} />
  </>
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
    const shell: ConvexBooksShellData = { itemCount: null, categoryCounts: {}, onAdd: () => {}, onSearch: () => {}, enableEntry: false }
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

// A tab owns one client per fixed library for its entire lifetime. Do not close a
// client on switch: mutations and actions initiated there may still be in flight.
const clients = new Map<string, ConvexReactClient>()
export function ConvexApp() {
  const { library } = useLibrarySession()
  const endpoint = library === 'demo' ? import.meta.env.VITE_SAGA_DEMO_URL : import.meta.env.VITE_SAGA_PERSONAL_URL
  const expected = library === 'demo' ? 'http://127.0.0.1:3210' : 'http://127.0.0.1:3220'
  if (endpoint !== expected) return <div className="p-6 text-sm text-muted-foreground" role="alert">Saga needs both guarded local libraries. Start the local Saga launcher.</div>
  let client = clients.get(library)
  if (!client) { client = new ConvexReactClient(endpoint); clients.set(library, client) }
  return <ConvexClientGate key={library} client={client}><HubProvider><CommandPaletteProvider><ConvexRoutes /><ConvexPalette /></CommandPaletteProvider></HubProvider></ConvexClientGate>
}
