import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CategoryPreferencesProvider } from '@/lib/CategoryPreferences'
import { SidebarPresentation } from './SidebarContent'

afterEach(() => { cleanup(); localStorage.clear() })
const props = { variant: 'desktop' as const, counts: { anime: 23, movies: 2, books: 3, series: 4, games: 5 }, pathname: '/books', onToggle: () => {} }

describe('SidebarPresentation category preferences', () => {
  it('orders visible categories by preference and omits hidden category counts', () => {
    localStorage.setItem('saga-category-preferences', JSON.stringify({ categoryOrder: ['games', 'anime', 'movies', 'books', 'series'], visibleCategories: ['games', 'movies', 'books', 'series'] }))
    render(<MemoryRouter><CategoryPreferencesProvider><SidebarPresentation {...props} /></CategoryPreferencesProvider></MemoryRouter>)
    const nav = within(screen.getByRole('navigation', { name: 'Categories' }))
    expect(nav.getAllByRole('link').map(link => ['Games', 'Movies', 'Books', 'Series'].find(label => link.textContent?.trim().startsWith(label)))).toEqual(['Games', 'Movies', 'Books', 'Series'])
    expect(nav.queryByText('23')).not.toBeInTheDocument()
    expect(nav.getByText('5')).toBeInTheDocument()
  })

  it('retains all five defaults in legacy contexts without a provider', () => {
    render(<MemoryRouter><SidebarPresentation {...props} /></MemoryRouter>)
    expect(within(screen.getByRole('navigation', { name: 'Categories' })).getAllByRole('link')).toHaveLength(5)
  })
})
