import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CATEGORIES } from '@/lib/categories'
import { ManualForm } from './ManualForm'

const state = vi.hoisted(() => ({ manual: vi.fn() }))
vi.mock('./usePaletteData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./usePaletteData')>()),
  useAddItem: () => ({ fromProvider: vi.fn(), manual: state.manual }),
}))

const onAdded = vi.fn()
function renderForm() {
  render(
    <ManualForm
      categories={CATEGORIES.map((category) => category.key)}
      category="books"
      initialTitle=""
      onCategory={() => {}}
      onBack={() => {}}
      onAdded={onAdded}
    />,
  )
}
const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const add = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  })

beforeEach(() => {
  state.manual.mockReset().mockResolvedValue('new-id')
  onAdded.mockReset()
})

describe('ManualForm', () => {
  it('adds by hand without a provider and reports the new item', async () => {
    renderForm()
    fill(/Title/, 'Dune')
    await add()
    expect(state.manual).toHaveBeenCalledWith({
      category: 'books',
      title: 'Dune',
      year: null,
      status: 'queued',
      note: '',
      coverUrl: null,
    })
    expect(onAdded).toHaveBeenCalledWith('books', 'new-id', 'Dune')
  })

  it.each([
    ['not a url', 'Cover URL has to start with https://'],
    ['http://example.test/a.jpg', 'Cover URL has to start with https://'],
  ])('puts the problem with cover %s under the cover field', async (url, message) => {
    renderForm()
    fill(/Title/, 'Dune')
    fill(/Cover URL/, url)
    await add()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(screen.getByLabelText(/Cover URL/).closest('label')).toContainElement(screen.getByRole('alert'))
    expect(state.manual).not.toHaveBeenCalled()
  })

  it('asks for a title, and refuses a year past 2100', async () => {
    renderForm()
    fill(/Year/, '2101')
    await add()
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Add a title.',
      'Year must be a whole number from -3000 to 2100.',
    ])
    expect(state.manual).not.toHaveBeenCalled()
  })

  it('submits with Ctrl+Enter and ignores a second submit while the first is pending', async () => {
    let finish!: (id: string) => void
    state.manual.mockImplementation(() => new Promise<string>((resolve) => (finish = resolve)))
    renderForm()
    fill(/Title/, 'Dune')
    fill(/Notes/, 'Recommended by Sam')
    fireEvent.keyDown(screen.getByLabelText(/Notes/), { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(screen.getByLabelText(/Notes/), { key: 'Enter', ctrlKey: true })
    expect(state.manual).toHaveBeenCalledTimes(1)
    expect(state.manual).toHaveBeenCalledWith(expect.objectContaining({ title: 'Dune', note: 'Recommended by Sam' }))
    await act(async () => finish('x'))
  })

  it('shows a failure in plain words and keeps the draft for another try', async () => {
    state.manual.mockRejectedValueOnce(new Error('Offline'))
    renderForm()
    fill(/Title/, 'Dune')
    await add()
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t add Dune. Try again.')
    expect(screen.getByLabelText(/Title/)).toHaveValue('Dune')
    await add()
    expect(state.manual).toHaveBeenCalledTimes(2)
    expect(onAdded).toHaveBeenCalledOnce()
  })
})
