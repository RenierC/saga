import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CategoryPreferencesProvider } from '@/lib/categoryPreferences'
import { Sidebar } from './Sidebar'

afterEach(() => {
  cleanup()
  localStorage.clear()
})
const props = {
  collapsed: false,
  counts: { anime: 23, movies: 2, books: 3, series: 4, games: 5 },
  pathname: '/books',
  onToggle: () => {},
  onSearch: () => {},
  onAdd: () => {},
}

describe('Sidebar category preferences', () => {
  it('orders visible categories by preference and omits hidden category counts', () => {
    localStorage.setItem(
      'saga-category-preferences',
      JSON.stringify({
        categoryOrder: ['games', 'anime', 'movies', 'books', 'series'],
        visibleCategories: ['games', 'movies', 'books', 'series'],
      }),
    )
    render(
      <MemoryRouter>
        <CategoryPreferencesProvider>
          <Sidebar {...props} />
        </CategoryPreferencesProvider>
      </MemoryRouter>,
    )
    const nav = within(screen.getByRole('navigation', { name: 'Categories' }))
    expect(
      nav
        .getAllByRole('link')
        .map((link) =>
          ['Games', 'Movies', 'Books', 'Series'].find((label) => link.textContent?.trim().startsWith(label)),
        ),
    ).toEqual(['Games', 'Movies', 'Books', 'Series'])
    expect(nav.queryByText('23')).not.toBeInTheDocument()
    expect(nav.getByText('5')).toBeInTheDocument()
  })

  it('shows all five categories without stored preferences', () => {
    render(
      <MemoryRouter>
        <Sidebar {...props} />
      </MemoryRouter>,
    )
    expect(within(screen.getByRole('navigation', { name: 'Categories' })).getAllByRole('link')).toHaveLength(5)
  })
})
