import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MovieDetailPresentation, type MovieReferenceData } from './MovieDetailPresentation'
import type { BookPresentationItem } from './BookDetailPresentation'

const movie: BookPresentationItem = { id: 'movie-a', title: 'Test feature', year: 2024, coverImage: 'https://example.test/poster.jpg', rating: 0, status: 'watchlist', notes: 'my private note', updatedAt: null, consumptionCount: 0, revisit: null }
const details: MovieReferenceData = { runtime: 121, director: 'A. Director', plot: 'Provider plot', genres: ['Drama', 'Mystery'], imdbRating: 7.8 }

describe('MovieDetailPresentation', () => {
  it('keeps metadata plot and IMDb rating distinct from personal controls', () => {
    render(<MovieDetailPresentation item={movie} details={details} providerHref="https://www.imdb.com/title/tt1234567/" coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={() => {}} ratingControl={<div aria-label="Personal rating">0 / 10</div>} statusControl={<button>Watchlist</button>} countControl={<span>No completions logged</span>} notesControl={<textarea aria-label="Personal note" defaultValue={movie.notes ?? ''} />} revisitControl={<select aria-label="Would watch again?"><option>Undecided</option></select>} historyControl={<div>Activity history</div>} />)
    expect(screen.getByText('About').closest('details')).not.toHaveAttribute('open')
    expect(screen.getByRole('banner')).toContainElement(screen.getByText('About'))
    fireEvent.click(screen.getByText('About'))
    expect(screen.getByText('Provider plot')).toBeInTheDocument()
    expect(screen.getByText('IMDb')).toBeInTheDocument()
    expect(screen.getByText('7.8')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Personal note' })).toHaveValue('my private note')
    expect(screen.getByText('No completions logged')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /IMDb/ })).toHaveAttribute('href', 'https://www.imdb.com/title/tt1234567/')
  })

  it('shows known facts without inventing missing provider fields or treating empty history as zero watches', () => {
    render(<MovieDetailPresentation item={{ ...movie, consumptionCount: null, coverImage: null }} details={{ runtime: null, director: null, plot: null, genres: null, imdbRating: null }} providerHref={null} coverButtonRef={{ current: null }} onCoverClick={() => {}} synopsisExpanded={false} onSynopsisExpanded={vi.fn()} ratingControl={null} statusControl={null} countControl={<span>Unknown total</span>} notesControl={null} revisitControl={null} historyControl={null} />)
    expect(screen.getByText('Unknown total')).toBeInTheDocument()
    expect(screen.queryByText('Synopsis')).not.toBeInTheDocument()
    expect(screen.queryByText('IMDb')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'No cover artwork available' })).toBeDisabled()
  })
})
