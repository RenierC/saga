import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BookDetailPresentation, type BookPresentationItem, type BookReferenceData } from './BookDetailPresentation'

const details: BookReferenceData = {
  author: null, publishedYear: null, publisher: null, totalPages: null, isbn: null,
  edition: null, language: null, description: null, genres: null,
  source: { provider: 'manual', id: '', summary: '', canonicalUrl: null },
}
const item = (coverImage: string | null): BookPresentationItem => ({
  id: 'book', title: 'Replacement test', year: null, coverImage, rating: null,
  status: 'watchlist', notes: null, updatedAt: null, consumptionCount: null, revisit: null,
})
const renderDetail = (coverImage: string | null, coverState: BookPresentationItem['coverState'] = 'ready') => render(<BookDetailPresentation
  item={{ ...item(coverImage), coverState }} details={details} providerHref={null} providerLabel={null} coverFeedback
  coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}}
  ratingControl={null} statusControl={null} progressControl={null} countControl={null} notesControl={null}
  revisitControl={null} historyControl={null} />)

describe('BookDetailPresentation cover lifecycle', () => {
  it('clears retained art on explicit removal and announces detail loading outside the cover button', () => {
    const view = renderDetail('/to-remove.jpg')
    const image = view.container.querySelector('.cmd-detail-cover img[data-cover-src="/to-remove.jpg"]')!
    fireEvent.load(image)
    view.rerender(<BookDetailPresentation item={{ ...item(null), coverState: 'absent' }} details={details} providerHref={null} providerLabel={null} coverFeedback
      coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}}
      ratingControl={null} statusControl={null} progressControl={null} countControl={null} notesControl={null} revisitControl={null} historyControl={null} />)
    expect(view.container.querySelector('img[data-cover-src="/to-remove.jpg"]')).toBeNull()
    expect(screen.queryByRole('status', { name: 'Loading cover' })).not.toBeInTheDocument()
  })

  it('drops retained art immediately when the detail identity changes', () => {
    const view = renderDetail('/book-a.jpg')
    fireEvent.load(view.container.querySelector('img[data-cover-src="/book-a.jpg"]')!)
    view.rerender(<BookDetailPresentation item={{ ...item('/book-b.jpg'), id: 'book-b', title: 'Book B', coverState: 'ready' }} details={details} providerHref={null} providerLabel={null} coverFeedback
      coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}}
      ratingControl={null} statusControl={null} progressControl={null} countControl={null} notesControl={null} revisitControl={null} historyControl={null} />)
    expect(view.container.querySelector('img[data-cover-src="/book-a.jpg"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'View full-size cover for Book B' })).toBeEnabled()
  })

  it('announces pending detail work outside the disabled artwork control and retains only the prior decoded cover on failure', async () => {
    const view = renderDetail('/valid-prior-cover.jpg')
    const previous = view.container.querySelector('img[data-cover-src="/valid-prior-cover.jpg"]')!
    Object.defineProperty(previous, 'naturalWidth', { configurable: true, value: 120 })
    Object.defineProperty(previous, 'naturalHeight', { configurable: true, value: 60 })
    fireEvent.load(previous)
    expect(previous).toHaveStyle({ objectFit: 'contain' })
    view.rerender(<BookDetailPresentation item={{ ...item('/replacement-cover.jpg'), coverState: 'ready' }} details={details} providerHref={null} providerLabel={null} coverFeedback
      coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}}
      ratingControl={null} statusControl={null} progressControl={null} countControl={null} notesControl={null} revisitControl={null} historyControl={null} />)
    expect(view.container.querySelector('img[data-cover-src="/valid-prior-cover.jpg"]')).toHaveStyle({ objectFit: 'contain' })
    const live = await screen.findByRole('status')
    expect(live).toHaveAttribute('aria-live', 'polite')
    expect(live).toHaveTextContent('Loading cover')
    expect(view.container.querySelector('.cmd-detail-cover button [role="status"]')).toBeNull()
    const replacement = view.container.querySelector('img[data-cover-src="/replacement-cover.jpg"]')!
    fireEvent.error(replacement)
    expect(view.container.querySelector('img[data-cover-src="/valid-prior-cover.jpg"]')).toBeInTheDocument()
    expect(view.container.querySelector('img[data-cover-src="/replacement-cover.jpg"]')).toBeNull()
    expect(live).toBeEmptyDOMElement()
    expect(screen.getByRole('button', { name: 'No cover artwork available' })).toBeDisabled()
  })

  it('shows a valid replacement after the previous artwork failed', async () => {
    const view = renderDetail('/broken-old-cover.png')
    const oldImage = view.container.querySelector('.cmd-detail-cover img')!
    fireEvent.error(oldImage)
    expect(screen.getByRole('button', { name: 'No cover artwork available' })).toBeDisabled()

    view.rerender(<BookDetailPresentation
      item={item('/valid-replacement.png')} details={details} providerHref={null} providerLabel={null}
      coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}}
      ratingControl={null} statusControl={null} progressControl={null} countControl={null} notesControl={null}
      revisitControl={null} historyControl={null} />)
    const replacement = await waitForReplacement(view.container)
    expect(replacement).toHaveAttribute('src', '/valid-replacement.png')
    expect(screen.getByRole('button', { name: 'View full-size cover for Replacement test' })).toBeEnabled()
  })

  it('shows pending work for an empty slot and stops after image load or terminal absence', () => {
    const view = renderDetail(null, 'loading')
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
    expect(view.container.querySelector('.cmd-detail-cover [aria-busy="true"]')).toBeInTheDocument()
    view.rerender(<BookDetailPresentation
      item={{ ...item('/book-cover.jpg'), coverState: 'ready' }} details={details} providerHref={null} providerLabel={null} coverFeedback
      coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}}
      ratingControl={null} statusControl={null} progressControl={null} countControl={null} notesControl={null}
      revisitControl={null} historyControl={null} />)
    const image = screen.getByRole('button', { name: 'View full-size cover for Replacement test' }).querySelector('img')!
    expect(screen.getByLabelText('Loading cover')).toBeInTheDocument()
    fireEvent.load(image)
    expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
    view.rerender(<BookDetailPresentation
      item={{ ...item(null), coverState: 'absent' }} details={details} providerHref={null} providerLabel={null} coverFeedback
      coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}}
      ratingControl={null} statusControl={null} progressControl={null} countControl={null} notesControl={null}
      revisitControl={null} historyControl={null} />)
    expect(screen.queryByLabelText('Updating cover')).not.toBeInTheDocument()
  })

  it('recognizes a cached complete image before paint', () => {
    const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')
    const naturalWidth = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth')
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { configurable: true, get: () => true })
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 80 })
    try {
      renderDetail('/cached.jpg', 'ready')
      expect(screen.queryByLabelText('Loading cover')).not.toBeInTheDocument()
    } finally {
      if (complete) Object.defineProperty(HTMLImageElement.prototype, 'complete', complete)
      else delete (HTMLImageElement.prototype as { complete?: boolean }).complete
      if (naturalWidth) Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', naturalWidth)
      else delete (HTMLImageElement.prototype as { naturalWidth?: number }).naturalWidth
    }
  })
})

async function waitForReplacement(container: HTMLElement) {
  let image: HTMLImageElement | null = null
  await waitFor(() => {
    image = container.querySelector('.cmd-detail-cover img')
    expect(image).not.toBeNull()
  })
  const replacement = container.querySelector('.cmd-detail-cover img')
  if (!replacement) throw new Error('Replacement artwork did not render')
  return replacement
}
