import { useLocation, useParams } from 'react-router-dom'
import { useEffect, useRef, useState, lazy, Suspense, type ReactNode } from 'react'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { Toaster } from '@/components/ui/sonner'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { LibraryControl } from '@/components/LibraryControls'
import { useOptionalLibrarySession } from '@/lib/LibrarySession'
import { Plus, Search, SquareMousePointer, X } from 'lucide-react'
import { useHub } from '@/lib/HubContext'
import { SidebarContent, SidebarPresentation } from './Layout/SidebarContent'
import { TopFilterBar, TopFilterBarPresentation } from './Layout/TopFilterBar'
import { GalleryContinuityProvider } from '@/lib/galleryContinuity'
import { getCategoryMeta } from '@/lib/categories'

const HubPage = lazy(() => import('@/pages/HubPage').then(m => ({ default: m.HubPage })))
const ItemDetailPage = lazy(() => import('@/pages/ItemDetailPage').then(m => ({ default: m.ItemDetailPage })))

export interface ConvexBooksShellData {
  itemCount: number | null
  categoryCounts: Record<string, number | undefined>
  onAdd: () => void
  onSearch: () => void
  enableEntry?: boolean
  findLabel?: string
  addLabel?: string
  manualLabel?: string
  onManualAdd?: () => void
}

function AppShell({ overrideContent, detailContent, convexBooks }: { overrideContent?: ReactNode; detailContent?: ReactNode; convexBooks?: ConvexBooksShellData }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [mobileFabOpen, setMobileFabOpen] = useState(false)
  const [narrowDesktop, setNarrowDesktop] = useState(() => window.matchMedia('(min-width: 768px) and (max-width: 1100px)').matches)
  const [narrowOverride, setNarrowOverride] = useState<boolean | null>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const fabRef = useRef<HTMLButtonElement>(null)
  const { sidebarCollapsed, setSidebarCollapsed, itemCount } = useHub()
  const { openCmdK, isOpen: paletteOpen } = useCommandPalette()
  const librarySession = useOptionalLibrarySession()
  const library = librarySession?.library
  const location = useLocation()
  const activeCat = location.pathname.split('/').filter(Boolean)[0] || 'movies'
  const { id: routeId } = useParams<{ category: string; id: string }>()
  const isDetailRoute = Boolean(routeId)
  const isGalleryRoute = !isDetailRoute && !location.pathname.startsWith('/settings') && location.pathname !== '/activity'
  const effectiveCollapsed = narrowDesktop ? (narrowOverride ?? true) : sidebarCollapsed

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px) and (max-width: 1100px)')
    const change = () => { setNarrowDesktop(media.matches); setNarrowOverride(null) }
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    setMobileFabOpen(false)
    setMobileNavOpen(false)
    setFiltersOpen(false)
  }, [location.pathname])
  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)')
    const close = () => {
      setMobileNavOpen(false)
      setFiltersOpen(false)
      setMobileFabOpen(false)
    }
    media.addEventListener('change', close)
    return () => media.removeEventListener('change', close)
  }, [])
  useEffect(() => {
    if (mobileNavOpen || filtersOpen || paletteOpen) setMobileFabOpen(false)
  }, [mobileNavOpen, filtersOpen, paletteOpen])
  useEffect(() => {
    if (!mobileFabOpen) return
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileFabOpen(false)
        fabRef.current?.focus()
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [mobileFabOpen])

  return (
    <div className="flex flex-row h-screen w-full overflow-hidden bg-background text-foreground">
      <aside className={`cmd-shell-sidebar hidden md:flex ${effectiveCollapsed ? 'rail' : ''}`}>
        {convexBooks ? <SidebarPresentation
          variant="desktop" collapsed={effectiveCollapsed}
          pathname={location.pathname} counts={convexBooks.categoryCounts} showLaunchers={convexBooks.enableEntry !== false}
          searchLabel="Search your library" onSearch={element => openCmdK({ mode: 'default', returnFocusTo: element })} onAdd={element => openCmdK({ mode: 'add', addCategory: getCategoryMeta(activeCat)?.key, returnFocusTo: element })}
          onToggle={() => { if (narrowDesktop) setNarrowOverride(!effectiveCollapsed); else setSidebarCollapsed(!effectiveCollapsed) }}
        /> : <SidebarContent
          variant="desktop"
          collapsed={effectiveCollapsed}
          addCategory={getCategoryMeta(activeCat)?.key}
          onToggle={() => {
            if (narrowDesktop) setNarrowOverride(!effectiveCollapsed)
            else setSidebarCollapsed(!effectiveCollapsed)
          }}
        />}
      </aside>
      <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <DialogContent
          variant="shellNav"
          showCloseButton={false}
          aria-describedby={undefined}
          onCloseAutoFocus={e => {
            e.preventDefault()
            if (window.matchMedia('(max-width: 767px)').matches) menuRef.current?.focus()
          }}
        >
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          {convexBooks ? <SidebarPresentation variant="mobile" pathname={location.pathname} counts={convexBooks.categoryCounts} showLaunchers={false} onToggle={() => setMobileNavOpen(false)} /> : <SidebarContent variant="mobile" onToggle={() => setMobileNavOpen(false)} />}
        </DialogContent>
      </Dialog>
      <div className="relative flex flex-col flex-1 min-w-0 overflow-hidden">
        {library && (library === 'demo' || convexBooks) && (
          <div className="cmd-demo-strip">
            <strong aria-label={library === 'demo' ? 'Demo library' : 'Personal library'}>{library === 'demo' ? 'Demo library' : 'My library'}</strong>
            {library === 'demo' && <span className="cmd-demo-description">You're editing example data.</span>}
            {(convexBooks || !location.pathname.startsWith('/settings')) && (
              <div className="ml-auto"><LibraryControl compactShell /></div>
            )}
          </div>
        )}
        {convexBooks ? <TopFilterBarPresentation
          activeCategory={activeCat} collapsed={effectiveCollapsed} itemCount={convexBooks.itemCount}
          hidden={!isGalleryRoute} onMenuToggle={() => setMobileNavOpen(true)} menuRef={menuRef}
          filtersOpen={filtersOpen} setFiltersOpen={setFiltersOpen}
          categoryCount={convexBooks.categoryCounts[activeCat] ?? null}
        /> : <TopFilterBar
          activeCategory={activeCat}
          collapsed={effectiveCollapsed}
          itemCount={itemCount}
          hidden={!isGalleryRoute}
          onMenuToggle={() => setMobileNavOpen(true)}
          menuRef={menuRef}
          filtersOpen={filtersOpen}
          setFiltersOpen={setFiltersOpen}
        />}
        {convexBooks && convexBooks.enableEntry !== false && isGalleryRoute && !mobileNavOpen && !filtersOpen && (
          <div className="md:hidden fixed bottom-6 right-6 z-40 flex flex-col items-end gap-3">
            {mobileFabOpen && <><div className="fixed inset-0 bg-background/60" onClick={() => setMobileFabOpen(false)} /><div className="relative flex flex-col gap-2">
              <button className="cmd-fab-menu-item" onClick={() => { setMobileFabOpen(false); openCmdK({ mode: 'default', returnFocusTo: fabRef.current ?? undefined }) }}><Search size={14} /> Search library</button>
              <button className="cmd-fab-menu-item" onClick={() => { setMobileFabOpen(false); openCmdK({ mode: 'add', addCategory: getCategoryMeta(activeCat)?.key, returnFocusTo: fabRef.current ?? undefined }) }}><Plus size={14} /> Quick add</button>
              <button className="cmd-fab-menu-item" onClick={() => { setMobileFabOpen(false); convexBooks.onSearch() }}><Search size={14} /> {convexBooks.findLabel ?? (activeCat === 'movies' ? 'Find in your movies' : 'Search Open Library')}</button>
              <button className="cmd-fab-menu-item" onClick={() => { setMobileFabOpen(false); convexBooks.onAdd() }}><Plus size={14} /> {convexBooks.addLabel ?? (activeCat === 'movies' ? 'Add from Cinemeta' : 'Add title')}</button>
              {convexBooks.onManualAdd && <button className="cmd-fab-menu-item" onClick={() => { setMobileFabOpen(false); convexBooks.onManualAdd?.() }}><Plus size={14} /> {convexBooks.manualLabel ?? 'Add manually'}</button>}
            </div></>}
            <button ref={fabRef} className="cmd-fab relative" onClick={() => setMobileFabOpen(v => !v)} aria-label={mobileFabOpen ? 'Close actions' : 'Open actions'} aria-expanded={mobileFabOpen}>{mobileFabOpen ? <X size={20} aria-hidden="true" /> : <SquareMousePointer size={20} aria-hidden="true" />}</button>
          </div>
        )}
        {!convexBooks && isGalleryRoute && !mobileNavOpen && !filtersOpen && !paletteOpen && (
          <div className="md:hidden fixed bottom-6 right-6 z-40 flex flex-col items-end gap-3">
            {mobileFabOpen && (
              <>
                <div className="fixed inset-0 bg-background/60" onClick={() => setMobileFabOpen(false)} />
                <div className="relative flex flex-col gap-2">
                  <button
                    className="cmd-fab-menu-item"
                    onClick={() => {
                      setMobileFabOpen(false)
                      openCmdK({ mode: 'default', returnFocusTo: fabRef.current ?? undefined })
                    }}
                  >
                    <Search size={14} /> Search
                  </button>
                  <button
                    className="cmd-fab-menu-item"
                    onClick={() => {
                      setMobileFabOpen(false)
                      openCmdK({ mode: 'add', returnFocusTo: fabRef.current ?? undefined })
                    }}
                  >
                    <Plus size={14} /> Add title
                  </button>
                </div>
              </>
            )}
            <button
              ref={fabRef}
              className="cmd-fab relative"
              onClick={() => setMobileFabOpen(v => !v)}
              aria-label={mobileFabOpen ? 'Close actions' : 'Open actions'}
              aria-expanded={mobileFabOpen}
            >
              {mobileFabOpen ? <X size={20} aria-hidden="true" /> : <SquareMousePointer size={20} aria-hidden="true" />}
            </button>
          </div>
        )}
        <div className="flex flex-1 min-h-0">
          {isDetailRoute ? (
            <div className="flex-1 min-w-0 overflow-y-auto">
              <Suspense fallback={<div className="p-4">Loading…</div>}>
                {detailContent ?? <ItemDetailPage />}
              </Suspense>
            </div>
          ) : (
            <div className="cmd-overview flex-1 min-w-0">
              <Suspense fallback={<div className="p-4">Loading gallery…</div>}>
                {overrideContent ?? <HubPage />}
              </Suspense>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function Layout({ overrideContent, detailContent, convexBooks }: { overrideContent?: ReactNode; detailContent?: ReactNode; convexBooks?: ConvexBooksShellData } = {}) {
  return (
    <>
      <GalleryContinuityProvider><AppShell overrideContent={overrideContent} detailContent={detailContent} convexBooks={convexBooks} /></GalleryContinuityProvider>
      <Toaster />
    </>
  )
}
