import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PrefixChip } from './primitives-ui'

describe('PrefixChip', () => {
  it('labels the add prefix without exposing the raw plus glyph', () => {
    render(<PrefixChip prefix="+" onClear={vi.fn()} />)

    expect(screen.getByText('Add')).toBeInTheDocument()
    expect(screen.queryByText('+')).not.toBeInTheDocument()
  })

  it('preserves jump prefix state and clear keyboard behavior', async () => {
    const user = userEvent.setup()
    const onClear = vi.fn()
    render(<PrefixChip prefix=">" onClear={onClear} />)

    expect(screen.getByText('>')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear prefix' }))
    expect(onClear).toHaveBeenCalledOnce()
  })
})
