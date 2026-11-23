import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GameTrackingFieldView } from './GameTrackingField'

describe('GameTrackingFieldView', () => {
  it('keeps unknown, zero and fractional total hours distinct', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const view = render(<GameTrackingFieldView itemId="game-a" details={{ playtime: null, playedOn: null }} save={save} />)
    expect(screen.getByText('Add hours')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Add hours'))
    fireEvent.change(screen.getByLabelText('Total playtime in hours'), { target: { value: '0' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ itemId: 'game-a', playtime: 0 }))
    view.rerender(<GameTrackingFieldView itemId="game-a" details={{ playtime: 1.25, playedOn: null }} save={save} />)
    expect(screen.getByText('1.25 h')).toBeInTheDocument()
  })

  it('keeps custom Played on personal state clearable', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    render(<GameTrackingFieldView itemId="game-b" details={{ playtime: null, playedOn: 'Steam Deck' }} save={save} />)
    fireEvent.click(screen.getByRole('button', { name: /Steam Deck/ }))
    fireEvent.click(screen.getByText('Custom…'))
    fireEvent.change(screen.getByLabelText('Custom played on'), { target: { value: 'Arcade cabinet' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ itemId: 'game-b', playedOn: 'Arcade cabinet' }))
  })
})
