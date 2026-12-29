import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { ActivityPage } from '@/features/activity/ActivityPage'
import { ItemDetail } from '@/features/item/ItemDetail'
import { ShelfPage } from '@/features/library/ShelfPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { getCategoryLabel, isShelf } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { Shell } from './Shell'

// A page for working on the UI, so it stays out of everyone's first download.
const StyleguidePage = lazy(async () => ({ default: (await import('./styleguide/StyleguidePage')).StyleguidePage }))

/** The URL is the state: `/:shelf` (a category or `/all`) is a shelf, `/:shelf/:id` its item, filters live in the
 * query string. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings/*" element={<SettingsPage />} />
        <Route
          path="/styleguide"
          element={
            <Suspense>
              <StyleguidePage />
            </Suspense>
          }
        />
        <Route path="/:category" element={<CategoryRoute />}>
          <Route path=":id" element={<ItemDetail />} />
        </Route>
      </Route>
      <Route path="*" element={<AllShelf />} />
    </Routes>
  )
}

/** Home, and where an unknown path lands: the All shelf. */
export function AllShelf() {
  return <Navigate to="/all" replace />
}

/** A known, visible category shows its shelf (and item); a hidden one explains itself before any item content mounts. */
export function CategoryRoute() {
  const { category } = useParams()
  const { isVisible } = useCategoryPreferences()
  if (!isShelf(category)) return <AllShelf />
  if (category !== 'all' && !isVisible(category))
    return (
      <div className="flex h-full min-h-0 items-center justify-center p-6 text-center">
        <section className="max-w-md space-y-3">
          <h1 className="t-section">This item’s category is hidden</h1>
          <p>Show {getCategoryLabel(category)} in Settings to view this item again.</p>
          <Link className="t-body text-primary underline" to="/settings#visible-categories">
            Manage visible categories
          </Link>
        </section>
      </div>
    )
  return <ShelfPage key={category} shelf={category} />
}
