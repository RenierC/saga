import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { ConvexClientGate } from './ConvexClientGate'
import { HubProvider } from '@/lib/HubContext'
import { CommandPaletteProvider } from '@/components/CommandPalette/useCommandPalette'
import { ItemsRoute } from '@/features/item/ItemsRoute'
import { ActivityOverviewRoute } from './ActivityOverviewRoute'
import { ConvexReactClient } from 'convex/react'
import { ConvexPalette } from './ConvexPalette'
import { SettingsRoute } from './SettingsRoute'
import { useCategoryPreferences } from '@/lib/CategoryPreferences'
import { getCategoryLabel, PRIMARY_CATEGORIES } from '@/lib/categories'
import { Layout as AppLayout, type ConvexBooksShellData } from '@/components/Layout'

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
    <Route path="/books" element={<CategoryRoute><ItemsRoute category="books" /></CategoryRoute>} />
    <Route path="/books/:id" element={<CategoryRoute><ItemsRoute category="books" /></CategoryRoute>} />
    <Route path="/anime" element={<CategoryRoute><ItemsRoute category="anime" /></CategoryRoute>} />
    <Route path="/anime/:id" element={<CategoryRoute><ItemsRoute category="anime" /></CategoryRoute>} />
    <Route path="/movies" element={<CategoryRoute><ItemsRoute category="movies" /></CategoryRoute>} />
    <Route path="/movies/:id" element={<CategoryRoute><ItemsRoute category="movies" /></CategoryRoute>} />
    <Route path="/games" element={<CategoryRoute><ItemsRoute category="games" /></CategoryRoute>} />
    <Route path="/games/:id" element={<CategoryRoute><ItemsRoute category="games" /></CategoryRoute>} />
    <Route path="/series" element={<CategoryRoute><ItemsRoute category="series" /></CategoryRoute>} />
    <Route path="/series/:id" element={<CategoryRoute><ItemsRoute category="series" /></CategoryRoute>} />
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
