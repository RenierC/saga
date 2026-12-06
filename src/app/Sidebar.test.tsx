import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
        .slice(1)
        .map((link) =>
          ['Games', 'Movies', 'Books', 'Series'].find((label) => link.textContent?.trim().startsWith(label)),
        ),
    ).toEqual(['Games', 'Movies', 'Books', 'Series'])
    expect(nav.queryByText('23')).not.toBeInTheDocument()
    expect(nav.getByText('5')).toBeInTheDocument()
    // All counts the visible categories only: 5 + 2 + 3 + 4.
    expect(nav.getByRole('link', { name: /^All/ })).toHaveTextContent('14')
  })

  it('shows all five categories without stored preferences', () => {
    render(
      <MemoryRouter>
        <Sidebar {...props} />
      </MemoryRouter>,
    )
    expect(within(screen.getByRole('navigation', { name: 'Categories' })).getAllByRole('link')).toHaveLength(6)
  })
})

describe('Sidebar toggle', () => {
  it('is one "Sidebar" button that says whether the sidebar is open', () => {
    let toggled = 0
    const { rerender } = render(
      <MemoryRouter>
        <Sidebar {...props} onToggle={() => toggled++} />
      </MemoryRouter>,
    )
    const toggle = screen.getByRole('button', { name: 'Sidebar' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('aria-controls', 'sidebar')
    fireEvent.click(toggle)
    expect(toggled).toBe(1)
    rerender(
      <MemoryRouter>
        <Sidebar {...props} collapsed />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: 'Sidebar' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('Sidebar Search field', () => {
  it('opens the palette with the first letter typed, and announces a dialog', () => {
    const onSearch = vi.fn()
    render(
      <MemoryRouter>
        <CategoryPreferencesProvider>
          <Sidebar {...props} onSearch={onSearch} />
        </CategoryPreferencesProvider>
      </MemoryRouter>,
    )
    const search = screen.getByRole('button', { name: 'Search your library' })
    expect(search).toHaveAttribute('aria-haspopup', 'dialog')
    fireEvent.keyDown(search, { key: 'd' })
    expect(onSearch).toHaveBeenCalledWith(search, 'd')
    // "/" and "[" are shortcuts of their own and Space presses the button: none is a typed letter.
    fireEvent.keyDown(search, { key: '/' })
    fireEvent.keyDown(search, { key: '[' })
    fireEvent.keyDown(search, { key: ' ' })
    expect(onSearch).toHaveBeenCalledTimes(1)
  })
})
