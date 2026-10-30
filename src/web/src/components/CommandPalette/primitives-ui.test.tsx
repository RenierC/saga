import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ResultRow } from './primitives-ui'

const hit = {
  id: 'series-1', category: 'series' as const, title: 'The Good Place', year: 2016,
  coverImage: 'https://images.test/good-place.jpg', subtitle: 'Comedy',
}

describe('library search result presentation', () => {
  it('shows structured category, year, status and rating once without Search membership badge', () => {
    render(<ResultRow ri={0} hit={{ ...hit, status: 'watchlist' }} selected={false} libraryMatch={{ status: 'watchlist', rating: 8 }} onClick={() => {}} onMouseEnter={() => {}} />)
    const meta = screen.getByText((_content, element) => element?.classList.contains('result-sub') === true)
    expect(meta).toHaveTextContent('Series · 2016 · Comedy · Watchlist · ★ 8/10')
    expect(screen.getByText('Watchlist')).toHaveClass('result-status', 'result-status-watchlist')
    expect(meta.querySelector('.result-rating')).toBeInTheDocument()
    expect(screen.queryByText('✓ Added')).not.toBeInTheDocument()
    expect(screen.getByRole('presentation')).toHaveAttribute('src', hit.coverImage)
  })
  it('keeps the Added membership context for provider duplicates', () => {
    render(<ResultRow hit={hit} selected={false} showAdded libraryMatch={{ rating: 8, status: 'in_progress' }} onClick={() => {}} onMouseEnter={() => {}} />)
    const meta = screen.getByText((_content, element) => element?.classList.contains('result-sub') === true)
    expect(meta).toHaveTextContent('Series · 2016 · Comedy · In progress · ★ 8/10')
    expect(screen.getByText('✓ Added')).toBeInTheDocument()
  })
  it('does not invent a personal status or rating for an unmatched provider result', () => {
    render(<ResultRow hit={hit} selected={false} onClick={() => {}} onMouseEnter={() => {}} />)
    expect(screen.getByText('Series · 2016 · Comedy')).toBeInTheDocument()
    expect(screen.queryByText('Completed')).not.toBeInTheDocument()
    expect(document.querySelector('.result-rating')).not.toBeInTheDocument()
    expect(screen.queryByText('✓ Added')).not.toBeInTheDocument()
  })
})
