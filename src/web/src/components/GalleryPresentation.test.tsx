import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { GalleryResultsView, type GalleryCardItem } from './GalleryPresentation'

const base = { id: 'item', title: 'A title', year: 2024, status: 'in_progress' as const, rating: null, coverImage: '/cover.jpg' }
const renderGallery = (category: GalleryCardItem['category'], viewMode: 'grid' | 'list', galleryProgress?: GalleryCardItem['galleryProgress']) => render(
  <GalleryResultsView items={[{ ...base, category, galleryProgress }]} isLoading={false} isFetching={false} error={null}
    viewMode={viewMode} selectedItemId={null} activeCategory={category} showFilteredEmpty={false}
    imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />,
)

describe('GalleryResultsView artwork fitting', () => {
  it.each(['grid', 'list'] as const)('contains Games artwork in %s view', viewMode => {
    renderGallery('games', viewMode)
    expect(screen.getByRole('img', { name: 'A title' })).toHaveStyle({ objectFit: 'contain' })
  })

  it.each(['grid', 'list'] as const)('keeps Books artwork covered in %s view', viewMode => {
    renderGallery('books', viewMode)
    expect(screen.getByRole('img', { name: 'A title' })).toHaveStyle({ objectFit: 'cover' })
  })

  it.each([
    ['anime', { category: 'anime', currentEpisode: 7, totalEpisodes: 12 }, 'Ep 7/12'],
    ['series', { category: 'series', currentSeason: 2, currentEpisode: 5 }, 'S2 · E5'],
    ['books', { category: 'books', currentPage: 0, totalPages: 400, currentChapter: 1, totalChapters: 20 }, 'Ch. 1/20'],
  ] as const)('preserves %s progress in the shared contract', (category, progress, label) => {
    renderGallery(category, 'grid', progress)
    expect(screen.getByRole('button', { name: /A title/ })).toHaveAttribute('aria-label', expect.stringContaining(label))
  })
})

describe('Books cover feedback', () => {
  it.each(['grid', 'list'] as const)('shows backend work without art in %s and stops at a terminal absent state', viewMode => {
    const { rerender, container } = renderGalleryWith({ category: 'books', coverImage: null, coverState: 'loading' }, viewMode)
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    rerender(<GalleryResultsView items={[{ ...base, category: 'books', galleryProgress: undefined, coverImage: null, coverState: 'absent' }]} isLoading={false} isFetching={false} error={null}
      viewMode={viewMode} selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
  })

  it('keeps old art visible while updating, then follows new URL load and failure events', () => {
    const old = { category: 'books' as const, coverImage: '/old.jpg', coverState: 'custom_loading' as const }
    const view = renderGalleryWith(old, 'grid')
    const oldNode = view.container.querySelector('img[data-cover-src="/old.jpg"]')!
    expect(oldNode).toHaveAttribute('src', '/old.jpg')
    expect(screen.getByLabelText('Updating cover')).toBeInTheDocument()
    fireEvent.load(screen.getByRole('img', { name: 'A title' }))
    view.rerender(<GalleryResultsView items={[{ ...base, ...old, galleryProgress: undefined, coverImage: '/new.jpg', coverState: 'ready' }]} isLoading={false} isFetching={false} error={null}
      viewMode="grid" selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    const replacement = view.container.querySelector('img[data-cover-src="/new.jpg"]')!
    expect(view.container.querySelector('img[data-cover-src="/old.jpg"]')).toBe(oldNode)
    expect(view.container.querySelector('img[data-cover-src="/old.jpg"]')).toHaveAttribute('src', '/old.jpg')
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
    fireEvent.error(oldNode)
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
    fireEvent.load(replacement)
    expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'A title' })).toHaveAttribute('src', '/new.jpg')
    view.rerender(<GalleryResultsView items={[{ ...base, ...old, galleryProgress: undefined, coverImage: '/broken.jpg', coverState: 'ready' }]} isLoading={false} isFetching={false} error={null}
      viewMode="grid" selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    fireEvent.error(view.container.querySelector('img[data-cover-src="/broken.jpg"]')!)
    expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
    expect(view.container.querySelector('img[data-cover-src="/new.jpg"]')).toHaveAttribute('src', '/new.jpg')
    view.rerender(<GalleryResultsView items={[{ ...base, ...old, galleryProgress: undefined, coverImage: '/after-error.jpg', coverState: 'ready' }]} isLoading={false} isFetching={false} error={null}
      viewMode="grid" selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    const afterError = view.container.querySelector('img[data-cover-src="/after-error.jpg"]')!
    expect(view.container.querySelector('img[data-cover-src="/new.jpg"]')).toHaveAttribute('src', '/new.jpg')
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
    fireEvent.load(afterError)
    expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'A title' })).toHaveAttribute('src', '/after-error.jpg')
  })

  it('removes decoded art when the same book explicitly loses its cover', () => {
    const view = renderGalleryWith({ category: 'books', coverImage: '/removed.jpg', coverState: 'ready' }, 'grid')
    const original = view.container.querySelector('img[data-cover-src="/removed.jpg"]')!
    fireEvent.load(original)
    view.rerender(<GalleryResultsView items={[{ ...base, category: 'books', galleryProgress: undefined, coverImage: null, coverState: 'absent' }]} isLoading={false} isFetching={false} error={null}
      viewMode="grid" selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    expect(view.container.querySelector('img[data-cover-src="/removed.jpg"]')).toBeNull()
    expect(screen.getByLabelText('Books cover unavailable')).toBeInTheDocument()
  })

  it('keeps same-book decoded art after a replacement request fails and ignores detached image events', () => {
    const old = { category: 'books' as const, coverImage: '/same-book-old.jpg', coverState: 'ready' as const }
    const view = renderGalleryWith(old, 'grid')
    const oldNode = view.container.querySelector('img[data-cover-src="/same-book-old.jpg"]')!
    fireEvent.load(oldNode)
    view.rerender(<GalleryResultsView items={[{ ...base, ...old, galleryProgress: undefined, coverImage: '/same-book-new.jpg', coverState: 'ready' }]} isLoading={false} isFetching={false} error={null}
      viewMode="grid" selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    const newNode = view.container.querySelector('img[data-cover-src="/same-book-new.jpg"]')!
    expect(oldNode).not.toBe(newNode)
    fireEvent.error(oldNode)
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
    fireEvent.error(newNode)
    expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
    expect(view.container.querySelector('img[data-cover-src="/same-book-old.jpg"]')).toBeInTheDocument()
    expect(view.container.querySelector('img[data-cover-src="/same-book-new.jpg"]')).toBeNull()
  })

  it('does not carry decoded art into a different book identity', () => {
    const first = { ...base, id: 'book-a', category: 'books' as const, galleryProgress: undefined, coverImage: '/book-a.jpg', coverState: 'ready' as const }
    const view = render(<GalleryResultsView items={[first]} isLoading={false} isFetching={false} error={null}
      viewMode="grid" selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    fireEvent.load(view.container.querySelector('img[data-cover-src="/book-a.jpg"]')!)
    view.rerender(<GalleryResultsView items={[{ ...first, id: 'book-b', title: 'Book B', coverImage: '/book-b.jpg' }]} isLoading={false} isFetching={false} error={null}
      viewMode="grid" selectedItemId={null} activeCategory="books" showFilteredEmpty={false} imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
    expect(view.container.querySelector('img[data-cover-src="/book-a.jpg"]')).toBeNull()
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
  })

  it('does not change other-category image feedback defaults', () => {
    renderGallery('anime', 'grid')
    expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
  })
})

function renderGalleryWith(overrides: Partial<GalleryCardItem>, viewMode: 'grid' | 'list') {
  const item = { ...base, category: 'books' as const, galleryProgress: undefined, ...overrides }
  return render(<GalleryResultsView items={[item]} isLoading={false} isFetching={false} error={null}
    viewMode={viewMode} selectedItemId={null} activeCategory="books" showFilteredEmpty={false}
    imgErrors={new Set()} onOpen={() => {}} onImgError={() => {}} onRetry={() => {}} onAdd={() => {}} onClearFilter={() => {}} />)
}
