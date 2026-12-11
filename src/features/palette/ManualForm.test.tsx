import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '@convex/_generated/api'
import { NAV_ORDER } from '@/lib/categories'
import { failNextCall, startBackend, type Backend } from '@/test/backend'
import { ManualForm } from './ManualForm'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)
afterEach(cleanup)

/** The form on a fresh library; `added` lists what the palette was told was added. */
function renderForm() {
  const t = startBackend()
  const added: string[][] = []
  render(
    <ManualForm
      categories={[...NAV_ORDER]}
      category="books"
      initialTitle=""
      onCategory={() => {}}
      onBack={() => {}}
      onAdded={(category, id, title) => added.push([category, id, title])}
    />,
  )
  return { t, added }
}
const books = (t: Backend) => t.query(api.library.search, { text: '', categories: ['books'] })
const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const add = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  })

describe('ManualForm', () => {
  it('adds by hand without a provider and reports the new item', async () => {
    const { t, added } = renderForm()
    fill(/Title/, 'Dune')
    await add()
    await waitFor(() => expect(added).toHaveLength(1))
    const [stored] = await books(t)
    expect(stored).toMatchObject({ title: 'Dune', year: null, status: 'queued', coverUrl: null })
    expect(await t.query(api.items.get, { id: stored!.id })).toMatchObject({ source: null, note: '' })
    expect(added).toEqual([['books', stored!.id, 'Dune']])
  })

  it.each([
    ['not a url', 'Cover URL has to start with https://'],
    ['http://example.test/a.jpg', 'Cover URL has to start with https://'],
  ])('puts the problem with cover %s under the cover field', async (url, message) => {
    const { t } = renderForm()
    fill(/Title/, 'Dune')
    fill(/Cover URL/, url)
    await add()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(screen.getByLabelText(/Cover URL/).closest('label')).toContainElement(screen.getByRole('alert'))
    expect(await books(t)).toEqual([])
  })

  it('asks for a title, and refuses a year past 2100', async () => {
    const { t } = renderForm()
    fill(/Year/, '2101')
    await add()
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Add a title.',
      'Year must be a whole number from -3000 to 2100.',
    ])
    expect(await books(t)).toEqual([])
  })

  it('shows the server’s sentence when it refuses what the form let through', async () => {
    const { t } = renderForm()
    fill(/Title/, 'D'.repeat(501))
    await add()
    expect(await screen.findByRole('alert')).toHaveTextContent('Title must be 1–500 characters')
    expect(await books(t)).toEqual([])
  })

  it('submits with Ctrl+Enter and ignores a second submit while the first is pending', async () => {
    const { t, added } = renderForm()
    fill(/Title/, 'Dune')
    fill(/Notes/, 'Recommended by Sam')
    fireEvent.keyDown(screen.getByLabelText(/Notes/), { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(screen.getByLabelText(/Notes/), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(added).toHaveLength(1))
    const stored = await books(t)
    expect(stored).toHaveLength(1)
    expect(await t.query(api.items.get, { id: stored[0]!.id })).toMatchObject({ note: 'Recommended by Sam' })
  })

  it('shows a failure in plain words and keeps the draft for another try', async () => {
    const { t, added } = renderForm()
    failNextCall(api.items.create)
    fill(/Title/, 'Dune')
    await add()
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t add Dune. Try again.')
    expect(screen.getByLabelText(/Title/)).toHaveValue('Dune')
    await add()
    await waitFor(() => expect(added).toHaveLength(1))
    expect(await books(t)).toHaveLength(1)
  })
})
