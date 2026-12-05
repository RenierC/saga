import { Link, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { ActivityPage } from '@/features/activity/ActivityPage'
import { ItemDetail } from '@/features/item/ItemDetail'
import { GalleryPage } from '@/features/library/GalleryPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { getCategoryLabel, isShelf } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { Shell } from './Shell'
import { StyleguidePage } from './styleguide/StyleguidePage'

/** The URL is the state: `/:shelf` (a category or `/all`) is a gallery, `/:shelf/:id` its item, filters live in the
 * query string. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings/*" element={<SettingsPage />} />
        <Route path="/styleguide" element={<StyleguidePage />} />
        <Route path="/:category" element={<CategoryRoute />}>
          <Route path=":id" element={<ItemDetail />} />
        </Route>
      </Route>
      <Route path="*" element={<FirstVisibleCategory />} />
    </Routes>
  )
}

export function FirstVisibleCategory() {
  const { visibleCategories } = useCategoryPreferences()
  return <Navigate to={`/${visibleCategories[0]}`} replace />
}

/** A known, visible category shows its gallery (and item); a hidden one explains itself before any item content mounts. */
export function CategoryRoute() {
  const { category } = useParams()
  const { isVisible } = useCategoryPreferences()
  if (!isShelf(category)) return <FirstVisibleCategory />
  if (category !== 'all' && !isVisible(category))
    return (
      <div className="flex h-full min-h-0 items-center justify-center p-6 text-center">
        <section className="max-w-md space-y-3">
          <h1 className="text-lg font-semibold">This item’s category is hidden</h1>
          <p>Show {getCategoryLabel(category)} in Settings to view this item again.</p>
          <Link className="text-sm text-primary underline" to="/settings#visible-categories">
            Manage visible categories
          </Link>
        </section>
      </div>
    )
  return <GalleryPage key={category} shelf={category} />
}
