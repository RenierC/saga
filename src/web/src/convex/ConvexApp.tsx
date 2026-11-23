import { useEffect, useMemo, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ConvexClientGate } from './ConvexClientGate'
import { useBooksPort } from './BooksContext'
import { BookEntryDialog } from './BookEntryDialog'
import { BooksDetailRoute } from './BooksDetailRoute'
import { Layout, type ConvexBooksShellData } from '@/components/Layout'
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

function BooksGallery({ books, loading, onAdd, onLoadMore }: { books: ReturnType<typeof useBooksPort>['books']; loading: boolean; onAdd: () => void; onLoadMore?: () => void }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParamsCompat()
  const { selectedItemId, setSelectedItemId, setItemCount, viewMode } = useHub()
  const { capture } = useGalleryContinuity()
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set())
  const statusFilter = searchParams.get('status') ?? ''
  const sortBy = searchParams.get('sort') ?? 'createdAt'
  const allBooks = books ?? []
  const filtered = statusFilter && ['watchlist', 'in_progress', 'completed', 'dropped', 'paused'].includes(statusFilter)
    ? allBooks.filter(book => book.status === statusFilter) : allBooks
  const categoryFiltered = allBooks
  const sorted = useMemo(() => [...filtered].sort((a, b) => sortBy === 'title'
    ? a.title.localeCompare(b.title)
    : sortBy === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) : b._creationTime - a._creationTime), [filtered, sortBy])
  const visible = useMemo(() => sorted.map(mapBookToGallery), [sorted])
  useEffect(() => { setItemCount(books?.length ?? null) }, [books?.length, setItemCount])
  const hasStatusFilter = ['watchlist', 'in_progress', 'completed', 'dropped', 'paused'].includes(statusFilter)
  const showFilteredEmpty = hasStatusFilter && (loading || categoryFiltered.length > 0)
  return <div className="flex h-full min-h-0 flex-1 flex-col min-w-0">
    <GalleryResultsView items={visible} isLoading={loading} isFetching={false} error={null} viewMode={viewMode}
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

function BooksRoute() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const port = useBooksPort()
  const { setSelectedItemId } = useHub()
  const [entry, setEntry] = useState<'manual' | 'provider' | null>(null)
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])
  const shell: ConvexBooksShellData = {
    itemCount: port.books?.length ?? 0,
    categoryCounts: { books: port.books?.length ?? 0, anime: 0, movies: 0, series: 0, games: 0 },
    onAdd: () => setEntry('manual'),
    onSearch: () => setEntry('provider'),
  }
  return <>
    <Layout convexBooks={shell}
      overrideContent={<BooksGallery books={port.books} loading={port.loading} onAdd={() => setEntry('manual')} onLoadMore={port.loadMore} />}
      detailContent={id ? <BooksDetailRoute key={id} id={id} /> : undefined} />
    <BookEntryDialog open={entry !== null} mode={entry ?? 'manual'} onClose={() => setEntry(null)} onManualEntry={() => setEntry('manual')} onCreated={createdId => { setEntry(null); setSelectedItemId(createdId); navigate(bookDetailPath(createdId, location.search)) }} />
  </>
}

function BoundedContent({ title }: { title: string }) {
  return <div className="flex h-full min-h-0 items-center justify-center p-6 text-center"><section className="max-w-md space-y-3"><h1 className="text-lg font-semibold">{title}</h1><p className="text-sm text-muted-foreground">This route is outside the Books and Anime Convex experiment. Its SQLite data is not represented here.</p><a className="text-sm text-primary underline" href="/books">Return to Books</a></section></div>
}

function SettingsContent() {
  const port = useBooksPort()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const reset = async () => {
    if (!window.confirm('Reset the fictional Books experiment entry? This affects only the Convex Books experiment.')) return
    setBusy(true); setMessage('')
    try { await port.resetDemo(); setMessage('Fictional Books demo restored.') }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Could not reset the Books demo.') }
    finally { setBusy(false) }
  }
  return <div className="flex h-full min-h-0 items-center justify-center p-6 text-center"><section className="max-w-md space-y-3"><h1 className="text-lg font-semibold">Books experiment settings</h1><p className="text-sm text-muted-foreground">This bounded route provides only the fictional Books reset. It does not change the original SQLite demo, personal library or Activity history.</p><button type="button" className="cmd-detail-edit" disabled={busy} onClick={() => void reset()}>{busy ? 'Resetting…' : 'Reset fictional Books demo'}</button>{message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}</section></div>
}

function BoundedRoute({ kind }: { kind: 'activity' | 'settings' | 'category' | 'detail' }) {
  const port = useBooksPort()
  const { category } = useParams<{ category: string }>()
  const { pathname } = useLocation()
  const content = kind === 'settings' ? <SettingsContent /> : <BoundedContent title={kind === 'activity' || pathname === '/activity' ? 'Activity is not connected here' : category === 'books' ? 'Book is not available' : 'Category is not connected here'} />
  const shell: ConvexBooksShellData = { itemCount: port.books?.length ?? 0, categoryCounts: { books: port.books?.length ?? 0, anime: 0, movies: 0, series: 0, games: 0 }, onAdd: () => {}, onSearch: () => {}, enableEntry: false }
  return <Layout convexBooks={shell} overrideContent={content} detailContent={content} />
}

function ConvexRoutes() {
  return <Routes>
    <Route path="/" element={<Navigate to="/books" replace />} />
    <Route path="/books" element={<BooksRoute />} />
    <Route path="/books/:id" element={<BooksRoute />} />
    <Route path="/anime" element={<AnimeRoute />} />
    <Route path="/anime/:id" element={<AnimeRoute />} />
    <Route path="/movies" element={<MoviesRoute />} />
    <Route path="/movies/:id" element={<MoviesRoute />} />
    <Route path="/games" element={<GamesRoute />} />
    <Route path="/games/:id" element={<GamesRoute />} />
    <Route path="/series" element={<SeriesRoute />} />
    <Route path="/series/:id" element={<SeriesRoute />} />
    <Route path="/activity" element={<BoundedRoute kind="activity" />} />
    <Route path="/settings" element={<BoundedRoute kind="settings" />} />
    <Route path="/settings/*" element={<BoundedRoute kind="settings" />} />
    <Route path="/:category" element={<BoundedRoute kind="category" />} />
    <Route path="/:category/:id" element={<BoundedRoute kind="detail" />} />
    <Route path="*" element={<Navigate to="/books" replace />} />
  </Routes>
}

export function ConvexApp() {
  const endpoint = import.meta.env.VITE_CONVEX_URL
  if (!endpoint || !/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint)) return <div className="p-6 text-sm text-muted-foreground" role="alert">The Books experiment needs its guarded IPv4 loopback Convex endpoint. Run <code>bun run convex:dev</code> first.</div>
  return <ConvexClientGate url={endpoint}><HubProvider><CommandPaletteProvider><ConvexRoutes /></CommandPaletteProvider></HubProvider></ConvexClientGate>
}
