import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ResultRow } from './ResultRow'
import type { PaletteRow } from './usePaletteData'

const row: PaletteRow = {
  key: 'series-1',
  category: 'series',
  title: 'The Good Place',
  year: 2016,
  coverUrl: 'https://images.test/good-place.jpg',
  subtitle: 'TVmaze',
}
const meta = () => screen.getByText((_content, element) => element?.classList.contains('result-sub') === true)

describe('palette result row', () => {
  it('shows category, year, source, then the library status and rating', () => {
    render(
      <ResultRow
        row={{ ...row, itemId: 'item-1', status: 'queued', rating: 8 }}
        selected={false}
        onClick={() => {}}
        onMouseEnter={() => {}}
      />,
    )
    expect(meta()).toHaveTextContent('Series · 2016 · TVmaze · Watchlist · ★ 8/10')
    expect(screen.getByText('Watchlist')).toHaveClass('text-status-queued')
    expect(screen.queryByText('✓ Added')).not.toBeInTheDocument()
    expect(screen.getByRole('presentation')).toHaveAttribute('src', row.coverUrl)
  })

  it('marks a provider result that is already in the library', () => {
    render(
      <ResultRow
        row={{ ...row, itemId: 'item-1', status: 'active', rating: null }}
        selected={false}
        showAdded
        onClick={() => {}}
        onMouseEnter={() => {}}
      />,
    )
    expect(meta()).toHaveTextContent('Series · 2016 · TVmaze · Watching')
    expect(screen.getByText('✓ Added')).toBeInTheDocument()
  })

  it('does not invent a status or rating for a result not in the library', () => {
    render(<ResultRow row={row} selected={false} showAdded onClick={() => {}} onMouseEnter={() => {}} />)
    expect(meta()).toHaveTextContent(/^Series · 2016 · TVmaze$/)
    expect(document.querySelector('.result-rating')).not.toBeInTheDocument()
    expect(screen.queryByText('✓ Added')).not.toBeInTheDocument()
  })
})
