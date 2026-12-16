import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import { BottomBar, useHideOnScroll, type BottomBarPage } from '@/components/saga/BottomBar'
import { OfflineLine } from '@/components/saga/OfflineLine'
import { Toaster } from '@/components/ui/sonner'
import { Palette } from '@/features/palette/Palette'
import { ShelfContinuityProvider } from '@/features/library/shelfContinuity'
import { NAV_ORDER, categoryOfPath, shelfOfPath, type Category } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { usePalette } from '@/lib/palette'
import { useShortcut } from '@/lib/shortcuts'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useTyping } from '@/lib/useTyping'
import { cn } from '@/lib/utils'
import { ScratchLabel } from '@/components/saga/ScratchLabel'
import { DemoBanner, useDemo } from '@/components/saga/DemoBanner'
import { Sidebar } from './Sidebar'

const NARROW_DESKTOP = '(min-width: 768px) and (max-width: 1100px)'

function useCategoryCount(category: Category) {
  const page = usePaginatedQuery(api.library.categoryCountPage, { category }, { initialNumItems: 200 })
  const { status, loadMore } = page
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(200)
  }, [status, loadMore])
  return page.status === 'Exhausted' ? page.results.reduce((sum, count) => sum + count, 0) : undefined
}

/** Stores the browser's time zone as the library's the first time the app opens: it decides which day Activity puts
 * an event on. */
function useCaptureTimeZone() {
  const settings = useQuery(api.settings.get)
  const capture = useMutation(api.settings.captureTimeZone)
  const missing = settings !== undefined && settings.timeZone === null
  useEffect(() => {
    if (missing) void capture({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
  }, [missing, capture])
}

/** The desktop sidebar or the phone bottom bar, the routed page, the palette and toasts. */
export function Shell() {
  useCaptureTimeZone()
  const demo = useDemo()
  // One count query per category: a fixed list, so the hook order never changes.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const counts = Object.fromEntries(NAV_ORDER.map((key) => [key, useCategoryCount(key)])) as Record<
    Category,
    number | undefined
  >
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  // Between phone and wide desktop the sidebar starts as a rail; a toggle overrides it until the width class changes.
  const narrowDesktop = useMediaQuery(NARROW_DESKTOP)
  const [narrowOverride, setNarrowOverride] = useState<boolean | null>(null)
  useEffect(() => setNarrowOverride(null), [narrowDesktop])
  const { openPalette, closePalette, isOpen, mode } = usePalette()
  const { visibleCategories } = useCategoryPreferences()
  const bar = useHideOnScroll()
  // The keyboard needs the room, and Save sits right above it.
  const typing = useTyping()
  const { pathname } = useLocation()
  const category = categoryOfPath(pathname)
  const shelf = shelfOfPath(pathname)
  const isShelfRoute = shelf !== undefined && pathname.split('/').filter(Boolean).length === 1
  // Phones show one top bar per screen; the shelf draws its own, and these pages take the shell's.
  const pageTitle = pathname === '/activity' ? 'Activity' : pathname.startsWith('/settings') ? 'Settings' : null
  const collapsed = narrowDesktop ? (narrowOverride ?? true) : sidebarCollapsed
  const current: BottomBarPage | null =
    pathname === '/activity' ? 'activity' : pathname.startsWith('/settings') ? 'settings' : shelf ? 'shelf' : null

  const toggleSidebar = () => {
    if (narrowDesktop) setNarrowOverride(!collapsed)
    else setSidebarCollapsed(!collapsed)
  }
  useShortcut({ key: '[' }, toggleSidebar)

  const openSearch = (element?: HTMLElement, query?: string) =>
    openPalette({ mode: 'default', returnFocusTo: element, query })
  const openAdd = (element?: HTMLElement) => openPalette({ mode: 'add', addCategory: category, returnFocusTo: element })
  // The bar's Search and Add open the palette, switch it while it's open, and close it from its current mode.
  const paletteMode = isOpen ? (mode === 'add' ? 'add' : 'search') : null
  const barSearch = (element: HTMLElement) => (paletteMode === 'search' ? closePalette() : openSearch(element))
  const barAdd = (element: HTMLElement) => (paletteMode === 'add' ? closePalette() : openAdd(element))

  return (
    <ShelfContinuityProvider>
      <a
        href="#content"
        className="sr-only z-[2000] rounded-md border border-border bg-surface px-3 py-2 t-body text-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <div className="flex h-dvh w-full flex-row overflow-hidden bg-background text-foreground">
        <Sidebar
          collapsed={collapsed}
          pathname={pathname}
          counts={counts}
          onSearch={openSearch}
          onAdd={openAdd}
          onToggle={toggleSidebar}
        />
        <div className="grain flex min-w-0 flex-1 flex-col overflow-hidden" onScrollCapture={bar.onScrollCapture}>
          {demo && <DemoBanner />}
          {pageTitle && (
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 pt-4 pb-3 md:hidden">
              <h1 className="t-title">{pageTitle}</h1>
              <ScratchLabel />
            </header>
          )}
          <OfflineLine />
          <div
            id="content"
            tabIndex={-1}
            // On phones a page ends 56 px early so its last line clears the bottom bar. The shelf scrolls in its own
            // box and pads its own end, so this box keeps the full height when the bar hides.
            className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto outline-none', !isShelfRoute && 'max-md:pb-14')}
          >
            <Outlet />
          </div>
        </div>
      </div>
      {/* The open palette keeps the bar, above the keyboard too: it's how you switch Search and Add. */}
      <BottomBar
        hidden={!isOpen && (bar.hidden || typing)}
        overPalette={isOpen}
        current={paletteMode ?? current}
        shelfHref={`/${shelf ?? visibleCategories[0]}`}
        onSearch={barSearch}
        onAdd={barAdd}
      />
      <Palette />
      <Toaster aboveBar={isOpen} />
    </ShelfContinuityProvider>
  )
}
