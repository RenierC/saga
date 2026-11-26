import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CategoryPreferencesProvider } from '@/lib/CategoryPreferences'
import { CategoryVisibilityGuard, FirstVisibleCategory } from './ConvexApp'

vi.mock('@/components/Layout', () => ({ Layout: ({ overrideContent }: { overrideContent: unknown }) => overrideContent }))
vi.mock('convex/react', () => ({ usePaginatedQuery: vi.fn(), useQuery: vi.fn() }))
vi.mock('../../../../convex/_generated/api', () => ({ api: {} }))

const staleDetail = vi.fn()
function StaleDetail() { useEffect(() => { staleDetail() }, []); return <p>SECRET ITEM CONTENT</p> }
afterEach(() => { cleanup(); localStorage.clear(); staleDetail.mockClear() })

describe('hidden category route guard', () => {
  it.each(['anime', 'movies', 'books', 'series', 'games'])('blocks stale %s detail links before detail content mounts', category => {
    const visible = ['anime', 'movies', 'books', 'series', 'games'].find(key => key !== category)!
    localStorage.setItem('saga-category-preferences', JSON.stringify({ categoryOrder: [visible], visibleCategories: [visible] }))
    render(<MemoryRouter initialEntries={[`/${category}/stale-item-id`]}><CategoryPreferencesProvider><CategoryVisibilityGuard><StaleDetail /></CategoryVisibilityGuard></CategoryPreferencesProvider></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'This item’s category is hidden' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Manage visible categories' })).toHaveAttribute('href', '/settings#visible-categories')
    expect(screen.queryByText('SECRET ITEM CONTENT')).not.toBeInTheDocument()
    expect(staleDetail).not.toHaveBeenCalled()
  })

  it.each(['/', '/unknown/stale-item'])('uses the first visible category for %s', path => {
    localStorage.setItem('saga-category-preferences', JSON.stringify({ categoryOrder: ['games', 'books'], visibleCategories: ['games', 'books'] }))
    render(<MemoryRouter initialEntries={[path]}><CategoryPreferencesProvider><Routes>
      <Route path="/" element={<FirstVisibleCategory />} />
      <Route path="/unknown/:id" element={<FirstVisibleCategory />} />
      <Route path="/games" element={<p>First visible games</p>} />
    </Routes></CategoryPreferencesProvider></MemoryRouter>)
    expect(screen.getByText('First visible games')).toBeInTheDocument()
  })
})
