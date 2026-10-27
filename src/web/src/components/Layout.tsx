import { useParams } from 'react-router-dom'
import { useState, lazy, Suspense, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { Toaster } from '@/components/ui/sonner'
import { PanelLeftOpen, Plus } from 'lucide-react'
import { useHub } from '@/lib/HubContext'
import { SidebarContent } from './Layout/SidebarContent'
import { TopFilterBar } from './Layout/TopFilterBar'

const HubPage = lazy(() => import('@/pages/HubPage').then(m => ({ default: m.HubPage })))
const ItemDetailPage = lazy(() => import('@/pages/ItemDetailPage').then(m => ({ default: m.ItemDetailPage })))

function AppShell({ overrideContent }: { overrideContent?: ReactNode }) {
  const qc = useQueryClient()
  const [mobileFabOpen, setMobileFabOpen] = useState(false)
  const hub = useHub()
  const { openCmdK } = useCommandPalette()
  const { sidebarCollapsed, setSidebarCollapsed } = hub

  const pathParts = window.location.pathname.split('/').filter(Boolean)
  const activeCat = pathParts[0] || 'movies'

  // Route-driven detail: when URL has /:category/:id, render ItemDetailPage
  // full-bleed instead of HubPage.
  const { id: routeId } = useParams<{ category: string; id: string }>()
  const isDetailRoute = Boolean(routeId)
  const isSettingsRoute = window.location.pathname.startsWith('/settings')
  const isAnalyticsRoute = window.location.pathname === '/analytics'
  const isGalleryRoute = !isDetailRoute && !isSettingsRoute && !isAnalyticsRoute

  const cachedItems = qc.getQueryData(['items', activeCat, undefined])
  const itemCount = Array.isArray(cachedItems) ? cachedItems.length : null

  return (
    <div className="flex flex-row h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Desktop sidebar: normal flex child, collapsible via width */}
      <aside
        className={[
          'hidden md:flex flex-col shrink-0 border-r border-border bg-sidebar',
          'transition-all duration-300 ease-in-out overflow-hidden',
          sidebarCollapsed ? 'w-12' : 'w-[220px]',
        ].join(' ')}
      >
        {sidebarCollapsed ? (
          <div className="cmd-sidebar-collapsed-rail">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="cmd-sidebar-rail-toggle"
              aria-label="Open sidebar"
              title="Open sidebar"
            >
              <PanelLeftOpen size={16} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="flex h-full w-[220px] flex-col transition-opacity duration-200">
            <SidebarContent variant="desktop" setSidebarCollapsed={setSidebarCollapsed} />
          </div>
        )}
      </aside>

      {/* ── Mobile sidebar: fixed drawer, always in DOM but slides in/out ── */}
      <aside
        className={[
          'md:hidden flex flex-col shrink-0 border-r border-border bg-sidebar',
          'fixed top-0 left-0 z-40 h-full w-[200px]',
          'transition-all duration-200 ease-out',
          sidebarCollapsed ? '-translate-x-full' : 'translate-x-0',
        ].join(' ')}
      >
        <SidebarContent
          variant="mobile"
          setSidebarCollapsed={setSidebarCollapsed}
        />
      </aside>

      {/* Mobile sidebar backdrop — shown when mobile sidebar is open */}
      {!sidebarCollapsed && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setSidebarCollapsed(true)}
        />
      )}

      {/* Main — flex column, takes remaining width */}
      <div className="relative flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopFilterBar
          activeCategory={activeCat}
          itemCount={itemCount}
          hidden={isDetailRoute || isSettingsRoute || isAnalyticsRoute}
          onMenuToggle={() => setSidebarCollapsed(false)}
          sidebarCollapsed={sidebarCollapsed}
        />

        {/* Mobile gallery actions */}
        {isGalleryRoute && <div className="md:hidden fixed bottom-6 right-6 z-50 flex flex-col items-end gap-3">
          {mobileFabOpen && (
            <div
              className="fixed inset-0 bg-black/40 backdrop-blur-sm"
              onClick={() => setMobileFabOpen(false)}
            />
          )}
          <div
            className={`flex flex-col gap-2 transition-all duration-200 ${mobileFabOpen ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`}
          >
            <button
              className="cmd-fab-menu-item"
              onClick={() => { setMobileFabOpen(false); openCmdK({ mode: 'add' }) }}
            >
              <Plus size={14} />
              <span>Add item</span>
            </button>
            <button
              className="cmd-fab-menu-item"
              onClick={() => { setMobileFabOpen(false); openCmdK({ mode: 'default' }) }}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              <span>Search</span>
            </button>
          </div>
          <button
            className="cmd-fab"
            onClick={() => setMobileFabOpen(v => !v)}
            title="Actions"
          >
            <Plus size={20} className={`transition-transform duration-300 ${mobileFabOpen ? 'rotate-45' : ''}`} />
          </button>
        </div>}

        {/* Content area — HubPage (gallery) OR ItemDetailPage (full-page), route-driven */}
        <div className="flex flex-1 min-h-0">
          {isDetailRoute ? (
            <div className="flex-1 min-w-0 overflow-y-auto">
              <Suspense fallback={<div className="flex items-center justify-center h-32 text-muted-foreground text-sm">Loading…</div>}>
                <ItemDetailPage detailLayout="focus" />
              </Suspense>
            </div>
          ) : (
            <div className="cmd-overview flex-1 min-w-0">
              <Suspense fallback={<div className="flex items-center justify-center h-full text-muted-foreground text-sm">Loading gallery…</div>}>
                {overrideContent ?? <HubPage />}
              </Suspense>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function Layout({ overrideContent }: { overrideContent?: ReactNode } = {}) {
  return (
    <>
      <AppShell overrideContent={overrideContent} />
      <Toaster />
    </>
  )
}
