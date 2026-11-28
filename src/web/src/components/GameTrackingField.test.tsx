import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

  it('closes Played on on outside focus/pointer while preserving internal custom entry', async () => {
    const user = userEvent.setup()
    const save = vi.fn().mockResolvedValue(undefined)
    render(<><GameTrackingFieldView itemId="game-c" details={{ playtime: null, playedOn: null }} save={save} /><button>Outside</button></>)
    await user.click(screen.getByRole('button', { name: /Not set/ }))
    expect(screen.getByRole('listbox', { name: 'Played on options' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Custom…' }))
    expect(screen.getByLabelText('Custom played on')).toHaveFocus()
    await user.type(screen.getByLabelText('Custom played on'), 'Arcade cabinet')
    expect(screen.getByRole('listbox', { name: 'Played on options' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Outside' }))
    expect(screen.queryByRole('listbox', { name: 'Played on options' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus()
  })

  it('keeps preset selection functional and closes after saving it', async () => {
    const user = userEvent.setup()
    const save = vi.fn().mockResolvedValue(undefined)
    render(<GameTrackingFieldView itemId="game-d" details={{ playtime: null, playedOn: null }} save={save} />)
    await user.click(screen.getByRole('button', { name: /Not set/ }))
    await user.click(screen.getByRole('option', { name: 'Nintendo Switch' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ itemId: 'game-d', playedOn: 'Nintendo Switch' }))
    expect(screen.queryByRole('listbox', { name: 'Played on options' })).not.toBeInTheDocument()
  })

  it('places the picker above a low trigger and sizes it to the available viewport space', async () => {
    const user = userEvent.setup()
    const originalRect = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('cmd-game-edit-value')) {
        return { x: 12, y: 700, top: 700, right: 90, bottom: 740, left: 12, width: 78, height: 40, toJSON: () => ({}) } as DOMRect
      }
      if (this.classList.contains('fixture-clip')) {
        return { x: 0, y: 100, top: 100, right: 400, bottom: 760, left: 0, width: 400, height: 660, toJSON: () => ({}) } as DOMRect
      }
      return originalRect.call(this)
    })
    render(<div className="fixture-clip" style={{ overflowY: 'auto' }}><GameTrackingFieldView itemId="game-e" details={{ playtime: null, playedOn: null }} save={vi.fn()} /></div>)
    await user.click(screen.getByRole('button', { name: /Not set/ }))
    const menu = screen.getByRole('listbox', { name: 'Played on options' }).parentElement
    expect(menu).toHaveClass('is-above')
    expect(menu).toHaveStyle({ '--cmd-game-picker-available-height': '588px' })
  })
})
