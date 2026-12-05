import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { CategoryKey } from '@/lib/categories'
import type { GalleryCardData as GalleryCard } from './GalleryCard'
import { GalleryGrid } from './GalleryGrid'

const card = (category: CategoryKey, extra: Partial<GalleryCard> = {}): GalleryCard => ({
  id: 'item',
  category,
  title: 'A title',
  year: 2024,
  status: 'active',
  rating: null,
  coverUrl: '/cover.jpg',
  position: null,
  ...extra,
})
const renderGrid = (items: GalleryCard[], filtered = false, shelf: 'all' | 'movies' = 'movies') =>
  render(
    <MemoryRouter>
      <GalleryGrid
        items={items}
        shelf={shelf}
        search="?status=completed"
        loading={false}
        canLoadMore={false}
        loadingMore={false}
        onLoadMore={() => {}}
        hideStatus={false}
        filtered={filtered}
        count={items.length}
        onAdd={() => {}}
        onClearFilter={() => {}}
      />
    </MemoryRouter>,
  )

describe('GalleryGrid', () => {
  it('contains game artwork and covers the rest', () => {
    renderGrid([card('games')])
    expect(screen.getByRole('img', { name: 'A title' })).toHaveClass('object-contain')
    renderGrid([card('books', { id: 'book', title: 'A book' })])
    expect(screen.getByRole('img', { name: 'A book' })).toHaveClass('object-cover')
  })

  it.each([
    ['anime', 'Ep 7/12'],
    ['series', 'S2 · E5'],
    ['books', 'p. 40/400'],
  ] as const)('reads out the %s position the backend sends', (category, position) => {
    renderGrid([card(category, { position })])
    expect(screen.getByRole('link', { name: /A title/ })).toHaveAttribute(
      'aria-label',
      expect.stringContaining(position),
    )
  })

  it('falls back to the category icon when the cover fails to load', () => {
    renderGrid([card('movies')])
    fireEvent.error(screen.getByRole('img', { name: 'A title' }))
    expect(screen.getByRole('img', { name: 'Movies cover unavailable' })).toBeInTheDocument()
  })

  it('links each card to its item under the shelf, keeping the filters, and tags it with its category on All', () => {
    renderGrid([card('anime', { id: 'abc' })], false, 'all')
    expect(screen.getByRole('link', { name: /A title/ })).toHaveAttribute('href', '/all/abc?status=completed')
    expect(screen.getByRole('img', { name: 'Anime' })).toBeInTheDocument()
  })

  it('tells an empty category from an empty filter', () => {
    const { unmount } = renderGrid([])
    expect(screen.getByText('No items yet')).toBeInTheDocument()
    unmount()
    renderGrid([], true)
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument()
  })
})
