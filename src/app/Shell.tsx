import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { usePaginatedQuery } from 'convex/react'
import { Plus, Search, SquareMousePointer, X } from 'lucide-react'
import { api } from '@convex/_generated/api'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Toaster } from '@/components/ui/sonner'
import { Palette } from '@/features/palette/Palette'
import { GalleryContinuityProvider } from '@/features/library/galleryContinuity'
import { CATEGORIES, categoryOfPath, type CategoryKey } from '@/lib/categories'
import { useCommandPalette } from '@/lib/palette'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'
import './shell.css'

const NARROW_DESKTOP = '(min-width: 768px) and (max-width: 1100px)'

export function useCategoryCount(category: CategoryKey) {
  const page = usePaginatedQuery(api.runtime.categoryCountPage, { category }, { initialNumItems: 200 })
  const { status, loadMore } = page
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(200)
  }, [status, loadMore])
  return page.status === 'Exhausted' ? page.results.reduce((sum, count) => sum + count, 0) : undefined
}

/** Sidebar rail, top bar, the routed page, the palette and toasts. */
export function Shell() {
  // One count query per category: a fixed list, so the hook order never changes.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const counts = Object.fromEntries(CATEGORIES.map(({ key }) => [key, useCategoryCount(key)])) as Record<
    CategoryKey,
    number | undefined
  >
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [mobileFabOpen, setMobileFabOpen] = useState(false)
  const [narrowDesktop, setNarrowDesktop] = useState(() => window.matchMedia(NARROW_DESKTOP).matches)
  const [narrowOverride, setNarrowOverride] = useState<boolean | null>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const fabRef = useRef<HTMLButtonElement>(null)
  const { openCmdK, isOpen: paletteOpen } = useCommandPalette()
  const { pathname } = useLocation()
  const category = categoryOfPath(pathname)
  const isDetailRoute = category !== undefined && pathname.split('/').filter(Boolean).length > 1
  const isGalleryRoute = category !== undefined && !isDetailRoute
  const collapsed = narrowDesktop ? (narrowOverride ?? true) : sidebarCollapsed

  useEffect(() => {
    const media = window.matchMedia(NARROW_DESKTOP)
    const change = () => {
      setNarrowDesktop(media.matches)
      setNarrowOverride(null)
    }
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    setMobileFabOpen(false)
    setMobileNavOpen(false)
    setFiltersOpen(false)
  }, [pathname])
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

  const openSearch = (element?: HTMLElement) => openCmdK({ mode: 'default', returnFocusTo: element })
  const openAdd = (element?: HTMLElement) => openCmdK({ mode: 'add', addCategory: category, returnFocusTo: element })

  return (
    <GalleryContinuityProvider>
      <div className="flex h-screen w-full flex-row overflow-hidden bg-background text-foreground">
        <aside className={`shell-sidebar hidden md:flex ${collapsed ? 'rail' : ''}`}>
          <Sidebar
            variant="desktop"
            collapsed={collapsed}
            pathname={pathname}
            counts={counts}
            onSearch={openSearch}
            onAdd={openAdd}
            onToggle={() => {
              if (narrowDesktop) setNarrowOverride(!collapsed)
              else setSidebarCollapsed(!collapsed)
            }}
          />
        </aside>
        <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <DialogContent
            variant="shellNav"
            showCloseButton={false}
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (window.matchMedia('(max-width: 767px)').matches) menuRef.current?.focus()
            }}
          >
            <DialogTitle className="sr-only">Navigation</DialogTitle>
            <Sidebar variant="mobile" pathname={pathname} counts={counts} onToggle={() => setMobileNavOpen(false)} />
          </DialogContent>
        </Dialog>
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar
            category={category}
            collapsed={collapsed}
            count={category ? (counts[category] ?? null) : null}
            showFilters={isGalleryRoute}
            onMenuToggle={() => setMobileNavOpen(true)}
            menuRef={menuRef}
            filtersOpen={filtersOpen}
            setFiltersOpen={setFiltersOpen}
          />
          {isGalleryRoute && !mobileNavOpen && !filtersOpen && (
            <div className="fixed right-6 bottom-6 z-40 flex flex-col items-end gap-3 md:hidden">
              {mobileFabOpen && (
                <>
                  <div className="fixed inset-0 bg-background/60" onClick={() => setMobileFabOpen(false)} />
                  <div className="relative flex flex-col gap-2">
                    <button
                      type="button"
                      className="shell-fab-item"
                      onClick={() => {
                        setMobileFabOpen(false)
                        openSearch(fabRef.current ?? undefined)
                      }}
                    >
                      <Search size={14} /> Search library
                    </button>
                    <button
                      type="button"
                      className="shell-fab-item"
                      onClick={() => {
                        setMobileFabOpen(false)
                        openAdd(fabRef.current ?? undefined)
                      }}
                    >
                      <Plus size={14} /> Quick add
                    </button>
                  </div>
                </>
              )}
              <button
                ref={fabRef}
                type="button"
                data-palette-trigger
                className="shell-fab relative"
                onClick={() => setMobileFabOpen((open) => !open)}
                aria-label={mobileFabOpen ? 'Close actions' : 'Open actions'}
                aria-expanded={mobileFabOpen}
              >
                {mobileFabOpen ? (
                  <X size={20} aria-hidden="true" />
                ) : (
                  <SquareMousePointer size={20} aria-hidden="true" />
                )}
              </button>
            </div>
          )}
          <div className="flex min-h-0 flex-1">
            <div className={isDetailRoute ? 'min-w-0 flex-1 overflow-y-auto' : 'shell-content min-w-0 flex-1'}>
              <Outlet />
            </div>
          </div>
        </div>
      </div>
      <Palette />
      <Toaster />
    </GalleryContinuityProvider>
  )
}
