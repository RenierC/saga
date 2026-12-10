import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ResultRow } from './ResultRow'
import type { ResultItem } from './ResultRow'
import type { Id } from '@convex/_generated/dataModel'

const row: ResultItem = {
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
        row={{ ...row, itemId: 'item-1' as Id<'items'>, status: 'queued', rating: 8 }}
        selected={false}
        onClick={() => {}}
        onMouseEnter={() => {}}
      />,
    )
    expect(meta()).toHaveTextContent('Series · 2016 · TVmaze · Watchlist · ★ 8/10')
    expect(screen.getByText('Watchlist')).toHaveClass('text-status-queued')
    expect(document.querySelector('img')).toHaveAttribute('src', row.coverUrl)
  })

  it('marks a provider result that is already in the library', () => {
    render(
      <ResultRow
        row={{ ...row, itemId: 'item-1' as Id<'items'>, status: 'active', rating: null }}
        selected={false}
        inAdd
        onClick={() => {}}
        onMouseEnter={() => {}}
      />,
    )
    expect(meta()).toHaveTextContent('Series · 2016 · TVmaze · Added')
    expect(meta()).not.toHaveTextContent('Watching')
  })

  it('does not invent a status or rating for a result not in the library', () => {
    render(<ResultRow row={row} selected={false} inAdd onClick={() => {}} onMouseEnter={() => {}} />)
    expect(meta()).toHaveTextContent(/^Series · 2016 · TVmaze$/)
    expect(meta()).not.toHaveTextContent('★')
  })
})
