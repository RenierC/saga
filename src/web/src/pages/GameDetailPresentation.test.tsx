import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { GameDetailPresentation } from './GameDetailPresentation'
import type { BookPresentationItem } from './BookDetailPresentation'

const item: BookPresentationItem = { id: 'game-1', title: 'Northstar', year: 2025, coverImage: '/wide.jpg', rating: null, status: 'watchlist', notes: null, updatedAt: null, consumptionCount: 0, revisit: null }
const renderGame = (overrides: Partial<ComponentProps<typeof GameDetailPresentation>> = {}) => render(<GameDetailPresentation
  item={item} platform="PC" description={null} descriptionChecked providerHref="https://rawg.io/games/3498" providerLabel="RAWG" appId={null}
  coverButtonRef={{ current: null }} onCoverClick={() => {}} ratingControl={null} statusControl={null} trackingControl={null}
  countControl={null} notesControl={null} revisitControl={null} historyControl={null} {...overrides} />)

describe('GameDetailPresentation', () => {
  it('shows checked-missing summary and preserves readable RAWG provenance as a link', () => {
    renderGame()
    fireEvent.click(screen.getByText('About'))
    expect(screen.getByRole('link', { name: /RAWG/ })).toHaveAttribute('href', 'https://rawg.io/games/3498')
    expect(screen.getByText('Summary not available')).toBeInTheDocument()
    expect(screen.getByText('Platform availability')).toBeInTheDocument()
    expect(screen.queryByText('Steam app ID')).not.toBeInTheDocument()
  })

  it('shows the Steam identity link and measured landscape cover treatment', () => {
    const view = renderGame({ providerHref: 'https://store.steampowered.com/app/123/', providerLabel: 'Steam Store', appId: '123', description: 'A story', descriptionChecked: false })
    const cover = view.container.querySelector('.cmd-detail-cover img')!
    Object.defineProperty(cover, 'naturalWidth', { configurable: true, value: 200 })
    Object.defineProperty(cover, 'naturalHeight', { configurable: true, value: 100 })
    fireEvent.load(cover)
    expect(cover).toHaveClass('is-landscape')
    fireEvent.click(screen.getByText('About'))
    expect(screen.getByRole('link', { name: /Steam Store/ })).toHaveAttribute('href', 'https://store.steampowered.com/app/123/')
    expect(screen.getByText('A story')).toBeInTheDocument()
    expect(screen.getByText('123')).toBeInTheDocument()
  })
})
