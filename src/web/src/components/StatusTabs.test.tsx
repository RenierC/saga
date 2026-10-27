import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StatusTabs } from './StatusTabs'

describe('StatusTabs', () => {
  it('renders all status options', () => {
    render(<StatusTabs value="watchlist" />)
    expect(screen.getByRole('radiogroup', { name: 'Status' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /queue/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /active/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /done/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /drop/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /pause/i })).toBeInTheDocument()
  })

  it('marks the active option as checked', () => {
    render(<StatusTabs value="in_progress" />)
    const active = screen.getByRole('radio', { name: /active/i })
    expect(active).toHaveAttribute('aria-checked', 'true')
  })

  it('calls onChange when a non-active tab is clicked', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<StatusTabs value="watchlist" onChange={handleChange} />)

    await user.click(screen.getByRole('radio', { name: /done/i }))
    expect(handleChange).toHaveBeenCalledWith('completed')
  })

  it('does not call onChange when clicking the already-active tab', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<StatusTabs value="completed" onChange={handleChange} />)

    await user.click(screen.getByRole('radio', { name: /done/i }))
    expect(handleChange).not.toHaveBeenCalled()
  })

  it('does not call onChange when readOnly', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<StatusTabs value="watchlist" onChange={handleChange} readOnly />)

    await user.click(screen.getByRole('radio', { name: /done/i }))
    expect(handleChange).not.toHaveBeenCalled()
  })

  it('disables buttons when readOnly', () => {
    render(<StatusTabs value="watchlist" readOnly />)
    expect(screen.getByRole('radio', { name: /queue/i })).toBeDisabled()
  })
})
