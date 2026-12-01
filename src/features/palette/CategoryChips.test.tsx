import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { CategoryChips } from './CategoryChips'

function Controlled({
  mode,
  initial = [],
  disabled = false,
  onChange,
}: {
  mode: 'search' | 'provider' | 'manual'
  initial?: ('anime' | 'movies' | 'series' | 'books' | 'games')[]
  disabled?: boolean
  onChange?: (categories: ('anime' | 'movies' | 'series' | 'books' | 'games')[]) => void
}) {
  const [value, setValue] = useState(initial)
  return (
    <CategoryChips
      mode={mode}
      value={value}
      disabled={disabled}
      onChange={(next) => {
        setValue(next)
        onChange?.(next)
      }}
    />
  )
}

describe('CategoryChips', () => {
  it('renders only allowed categories in preference order and skips hidden choices by keyboard', () => {
    const onChange = vi.fn()
    render(<CategoryChips mode="manual" categories={['books', 'movies']} value={['movies']} onChange={onChange} />)
    const group = screen.getByRole('radiogroup', { name: 'Category' })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((radio) => radio.textContent?.trim())).toEqual(['📚Books', '🎬Movies'])
    radios[1].focus()
    fireEvent.keyDown(radios[1], { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith(['books'])
    expect(screen.queryByRole('radio', { name: 'Anime' })).not.toBeInTheDocument()
  })

  it('supports multi-category OR selection and All reset for library search', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Controlled mode="search" onChange={onChange} />)
    const group = screen.getByRole('group', { name: 'Filter library categories' })
    await user.click(within(group).getByRole('button', { name: 'Movies' }))
    expect(onChange).toHaveBeenLastCalledWith(['movies'])
    await user.click(within(group).getByRole('button', { name: 'Books' }))
    expect(onChange).toHaveBeenLastCalledWith(['movies', 'books'])
    await user.click(within(group).getByRole('button', { name: 'All' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it.each(['provider', 'manual'] as const)(
    'keeps %s selection single, disabled-safe, and roving-keyboard accessible',
    async (mode) => {
      const onChange = vi.fn()
      const user = userEvent.setup()
      const renderChips = (disabled = false) =>
        render(<Controlled mode={mode} initial={['movies']} disabled={disabled} onChange={onChange} />)
      const view = renderChips()
      const group = screen.getByRole('radiogroup', { name: mode === 'provider' ? 'Choose one category' : 'Category' })
      const movies = within(group).getByRole('radio', { name: 'Movies' })
      const books = within(group).getByRole('radio', { name: 'Books' })
      expect(movies).toHaveAttribute('aria-checked', 'true')
      expect(movies).toHaveAttribute('tabindex', '0')
      expect(books).toHaveAttribute('tabindex', '-1')
      movies.focus()
      fireEvent.keyDown(movies, { key: 'ArrowRight' })
      expect(document.activeElement).toBe(books)
      expect(books).toHaveAttribute('aria-checked', 'true')
      expect(onChange).toHaveBeenLastCalledWith(['books'])
      view.unmount()
      renderChips(true)
      await user.click(screen.getByRole('radio', { name: 'Movies' }))
      expect(onChange).toHaveBeenCalledTimes(1)
    },
  )
})
