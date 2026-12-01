import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GameTrackingFieldView } from './GameTrackingField'
import { BookProgressPresentation } from './BookProgressPresentation'

const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }))
const GameTrackingField = (props: { itemId: string; details: { playtime?: number | null; playedOn?: string | null } }) => <GameTrackingFieldView {...props} save={mutateAsync} />
const BookProgressField = ({ itemId, details }: { itemId: string; details: { currentPage: number; totalPages: number } }) =>
  <BookProgressPresentation itemId={itemId} page={details.currentPage} totalPages={details.totalPages} onSave={page => mutateAsync({ itemId, category: 'books', currentPage: page })} />

beforeEach(() => mutateAsync.mockReset().mockResolvedValue({}))
afterEach(cleanup)

describe('personal tracking draft lifecycle', () => {
  it('keeps a dirty hours draft when unrelated Played on data refreshes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<GameTrackingField itemId="game-a" details={{ playtime: 10, playedOn: null }} />)
    await user.click(screen.getByRole('button', { name: /10 h/ }))
    const input = screen.getByRole('spinbutton', { name: 'Total playtime in hours' })
    fireEvent.change(input, { target: { value: '17.5' } })
    rerender(<GameTrackingField itemId="game-a" details={{ playtime: 10, playedOn: 'Steam Deck' }} />)
    expect(input).toHaveValue(17.5)
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('commits changed hours once when leaving the editor and still opens the clicked picker', async () => {
    const user = userEvent.setup()
    render(<GameTrackingField itemId="game-a" details={{ playtime: 10, playedOn: null }} />)
    await user.click(screen.getByRole('button', { name: /10 h/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Total playtime in hours' }), { target: { value: '17.5' } })
    await user.click(screen.getByRole('button', { name: /Not set/ }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledExactlyOnceWith({ itemId: 'game-a', playtime: 17.5 }))
    expect(screen.getByRole('listbox', { name: 'Played on options' })).toBeVisible()
  })

  it('discards the previous game editor when the item identity changes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<GameTrackingField itemId="game-a" details={{ playtime: 10, playedOn: null }} />)
    await user.click(screen.getByRole('button', { name: /10 h/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Total playtime in hours' }), { target: { value: '17.5' } })
    rerender(<GameTrackingField itemId="game-b" details={{ playtime: 2, playedOn: null }} />)
    expect(screen.queryByRole('spinbutton', { name: 'Total playtime in hours' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /2 h/ })).toBeVisible()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('does not write unchanged hours on editor exit', async () => {
    const user = userEvent.setup()
    render(<GameTrackingField itemId="game-a" details={{ playtime: 0, playedOn: null }} />)
    await user.click(screen.getByRole('button', { name: /0 h/ }))
    await user.click(screen.getByRole('button', { name: /Not set/ }))
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('discards the previous book draft when the item identity changes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<BookProgressField itemId="book-a" details={{ currentPage: 42, totalPages: 300 }} />)
    await user.click(screen.getByRole('button', { name: /Edit current page/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Current page' }), { target: { value: '148' } })
    rerender(<BookProgressField itemId="book-b" details={{ currentPage: 18, totalPages: 200 }} />)
    expect(screen.queryByRole('textbox', { name: 'Current page' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Edit current page, 18 of 200/ })).toBeVisible()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

})
