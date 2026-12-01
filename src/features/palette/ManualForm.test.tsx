import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CATEGORIES } from '@/lib/categories'
import { ManualForm } from './ManualForm'

function renderForm(
  onSubmit = vi.fn().mockResolvedValue(undefined),
  categories = CATEGORIES.map((category) => category.key),
) {
  render(
    <ManualForm
      categories={categories}
      initialCategory="books"
      initialTitle=""
      onCategoryChange={() => {}}
      onSubmit={onSubmit}
      onCancel={() => {}}
      onEscape={() => {}}
    />,
  )
  return onSubmit
}
const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('ManualForm', () => {
  it.each([
    ['not a url', 'Enter a valid HTTPS cover URL.'],
    ['http://example.test/a.jpg', 'Cover URL must use HTTPS without credentials.'],
  ])('refuses cover %s without writing', async (url, message) => {
    const onSubmit = renderForm()
    fill(/Title/, 'Dune')
    fill(/Cover URL/, url)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to library' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('refuses a year outside 1800–2100', async () => {
    const onSubmit = renderForm()
    fill(/Title/, 'Dune')
    fill(/Year/, '1500')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to library' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a year between 1800 and 2100')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits notes with Ctrl+Enter and ignores a second submit while the first is pending', async () => {
    let finish!: () => void
    const onSubmit = renderForm(
      vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve
          }),
      ),
    )
    fill(/Title/, 'Dune')
    fill(/Notes/, 'Recommended by Sam')
    fireEvent.keyDown(screen.getByLabelText(/Notes/), { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(screen.getByLabelText(/Notes/), { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      category: 'books',
      title: 'Dune',
      year: null,
      status: 'queued',
      note: 'Recommended by Sam',
      coverUrl: null,
    })
    await act(async () => {
      finish()
    })
  })

  it('shows a failure and keeps the draft for another try', async () => {
    const onSubmit = renderForm(vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined))
    fill(/Title/, 'Dune')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to library' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Offline')
    expect(screen.getByLabelText(/Title/)).toHaveValue('Dune')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to library' }))
    })
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it('moves off a category that is no longer visible', () => {
    renderForm(undefined, ['movies', 'games'])
    expect(screen.getByRole('radio', { name: 'Movies' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('radio', { name: 'Books' })).not.toBeInTheDocument()
  })
})
