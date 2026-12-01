import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { CategoryPreferencesProvider } from '@/lib/categoryPreferences'
import { CategoryRoute, FirstVisibleCategory } from './routes'

vi.mock('@/features/library/GalleryPage', () => ({ GalleryPage: () => <Outlet /> }))
vi.mock('@/features/item/ItemDetail', () => ({ ItemDetail: () => null }))
vi.mock('@/features/activity/ActivityPage', () => ({ ActivityPage: () => null }))
vi.mock('@/features/settings/SettingsPage', () => ({ SettingsPage: () => null }))
vi.mock('./Shell', () => ({ Shell: () => <Outlet /> }))

const staleDetail = vi.fn()
function StaleDetail() {
  useEffect(() => {
    staleDetail()
  }, [])
  return <p>SECRET ITEM CONTENT</p>
}
afterEach(() => {
  cleanup()
  localStorage.clear()
  staleDetail.mockClear()
})

describe('category routes', () => {
  it.each(['anime', 'movies', 'books', 'series', 'games'])(
    'blocks stale %s detail links before detail content mounts',
    (category) => {
      const visible = ['anime', 'movies', 'books', 'series', 'games'].find((key) => key !== category)!
      localStorage.setItem(
        'saga-category-preferences',
        JSON.stringify({ categoryOrder: [visible], visibleCategories: [visible] }),
      )
      render(
        <MemoryRouter initialEntries={[`/${category}/stale-item-id`]}>
          <CategoryPreferencesProvider>
            <Routes>
              <Route path="/:category" element={<CategoryRoute />}>
                <Route path=":id" element={<StaleDetail />} />
              </Route>
            </Routes>
          </CategoryPreferencesProvider>
        </MemoryRouter>,
      )
      expect(screen.getByRole('heading', { name: 'This item’s category is hidden' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Manage visible categories' })).toHaveAttribute(
        'href',
        '/settings#visible-categories',
      )
      expect(screen.queryByText('SECRET ITEM CONTENT')).not.toBeInTheDocument()
      expect(staleDetail).not.toHaveBeenCalled()
    },
  )

  it.each(['/', '/unknown/stale-item'])('uses the first visible category for %s', (path) => {
    localStorage.setItem(
      'saga-category-preferences',
      JSON.stringify({ categoryOrder: ['games', 'books'], visibleCategories: ['games', 'books'] }),
    )
    render(
      <MemoryRouter initialEntries={[path]}>
        <CategoryPreferencesProvider>
          <Routes>
            <Route path="/:category" element={<CategoryRoute />}>
              <Route path=":id" element={<StaleDetail />} />
            </Route>
            <Route path="/games" element={<p>First visible games</p>} />
            <Route path="*" element={<FirstVisibleCategory />} />
          </Routes>
        </CategoryPreferencesProvider>
      </MemoryRouter>,
    )
    expect(screen.getByText('First visible games')).toBeInTheDocument()
  })
})
