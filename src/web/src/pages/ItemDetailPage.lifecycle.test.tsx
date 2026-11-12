import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { useState } from 'react'

const mocks = vi.hoisted(() => ({
  dataById: {} as Record<string, any>,
  library: 'demo',
  updateMutate: vi.fn(),
  updateAsync: vi.fn(),
  deleteAsync: vi.fn(),
}))

vi.mock('@/lib/HubContext', () => ({ useHub: () => ({ selectedItemId: null, setSelectedItemId: vi.fn(), setDetailLayout: vi.fn() }) }))
vi.mock('@/lib/libraryRuntime', () => ({ useLibraryRuntime: () => ({ library: mocks.library }) }))
vi.mock('@/lib/queryhooks', () => ({
  useItem: (id: string) => ({ data: mocks.dataById[id], isLoading: false, error: null }),
  useUpdateItem: () => ({ mutate: mocks.updateMutate, mutateAsync: mocks.updateAsync }),
  useDeleteItem: () => ({ mutate: vi.fn(), mutateAsync: mocks.deleteAsync }),
}))
vi.mock('@/lib/detailMetadata', () => ({ useDetailMetadata: () => ({ unavailable: false }) }))
vi.mock('@/components/StatusPopover', () => ({ StatusPopover: () => null }))
vi.mock('@/components/ui/activityTimeline', () => ({ ActivityTimeline: () => null }))
vi.mock('@/components/ArtLightbox', () => ({ ArtLightbox: () => null }))
vi.mock('@/components/ArtPicker', () => ({ ArtPicker: () => null }))
vi.mock('@/components/GameSummary', () => ({ GameSummary: () => null }))
vi.mock('@/components/ProgressFields', () => ({ SeriesProgressField: ({ countControl }: any) => countControl, BookProgressField: () => null, AnimeProgressField: () => null }))
vi.mock('@/components/AddDetailsModal', () => ({ AddDetailsModal: ({ onDelete }: { onDelete: () => Promise<void> }) => <button onClick={() => void onDelete()}>Confirm fixture removal</button> }))
vi.mock('@/components/RichTextToolbar', () => ({ RichTextToolbar: () => null }))

import { ItemDetailPage } from './ItemDetailPage'

function RouteButtons() {
  const navigate = useNavigate()
  return <><button onClick={() => navigate('/series/item-a')}>Open A</button><button onClick={() => navigate('/series/item-b')}>Open B</button></>
}

function RuntimeHarness() {
  const [, setVersion] = useState(0)
  return <><button onClick={() => { mocks.library = 'personal'; setVersion(version => version + 1) }}>Switch library</button><Routes><Route path="/:category/:id" element={<ItemDetailPage />} /></Routes></>
}

function item(id: string, notes: string) {
  return {
    item: { id, category: 'series', title: id === 'item-a' ? 'Item A' : 'Item B', status: 'in_progress', notes, rating: null, revisit: null, consumptionCount: 0, tags: '[]', coverImage: null },
    details: { totalSeasons: 1, totalEpisodes: 2 },
    externalIds: [],
  }
}

beforeEach(() => {
  mocks.library = 'demo'
  mocks.dataById = { 'item-a': item('item-a', ''), 'item-b': item('item-b', 'B personal note') }
  mocks.updateMutate.mockReset()
  mocks.updateAsync.mockReset()
  mocks.deleteAsync.mockReset()
  mocks.updateAsync.mockImplementation(() => new Promise(() => {}))
})
afterEach(cleanup)

describe('ItemDetailPage target lifecycle', () => {
  it('keeps count writes ordered when an item is reopened before its prior write finishes', async () => {
    const user = userEvent.setup()
    const pending: Array<{ input: any; resolve: (result: unknown) => void }> = []
    mocks.updateAsync.mockImplementation((input: any) => new Promise(resolve => pending.push({ input, resolve })))
    render(<MemoryRouter initialEntries={['/series/item-a']}><RouteButtons /><Routes><Route path="/:category/:id" element={<ItemDetailPage />} /></Routes></MemoryRouter>)
    await user.click(await screen.findByRole('button', { name: '+ Log completion' }))
    await waitFor(() => expect(pending).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Open B' }))
    await user.click(screen.getByRole('button', { name: 'Open A' }))
    await user.click(await screen.findByRole('button', { name: '+ Log completion' }))
    expect(pending).toHaveLength(1)
    await act(async () => pending[0].resolve({ item: { ...mocks.dataById['item-a'].item, consumptionCount: 1 } }))
    await waitFor(() => expect(pending).toHaveLength(2))
    expect(pending[1].input).toMatchObject({ id: 'item-a', consumptionCount: 2 })
    await act(async () => pending[1].resolve({ item: { ...mocks.dataById['item-a'].item, consumptionCount: 2 } }))
    await waitFor(() => expect(screen.getByLabelText('Total times')).toHaveTextContent('Watched twice'))
  })
  it('does not apply a delayed count result to a different item', async () => {
    const user = userEvent.setup()
    let finish!: (result: unknown) => void
    mocks.updateAsync.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    render(<MemoryRouter initialEntries={['/series/item-a']}><RouteButtons /><Routes><Route path="/:category/:id" element={<ItemDetailPage />} /></Routes></MemoryRouter>)
    await user.click(await screen.findByRole('button', { name: '+ Log completion' }))
    await user.click(screen.getByRole('button', { name: 'Open B' }))
    expect(await screen.findByRole('heading', { name: 'Item B' })).toBeVisible()
    finish({ item: { ...mocks.dataById['item-a'].item, consumptionCount: 1 } })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(screen.getByLabelText('Total times')).toHaveTextContent('No completions logged')
  })
  it('does not navigate away from a new owner when an old deletion completes', async () => {
    const user = userEvent.setup()
    let finish!: () => void
    mocks.deleteAsync.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
    render(<MemoryRouter initialEntries={['/series/item-a']}><RouteButtons /><Routes><Route path="/:category/:id" element={<ItemDetailPage />} /></Routes></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'Edit details' }))
    await user.click(screen.getByRole('button', { name: 'Confirm fixture removal' }))
    await user.click(screen.getByRole('button', { name: 'Open B' }))
    expect(await screen.findByRole('heading', { name: 'Item B' })).toBeVisible()
    finish()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(screen.getByRole('heading', { name: 'Item B' })).toBeVisible()
  })
  it('does not apply a delayed A callback to cached B after route navigation', async () => {
    const user = userEvent.setup()
    let completion!: (result: unknown) => void
    mocks.updateAsync.mockImplementation(() => new Promise(resolve => { completion = resolve }))
    render(<StrictMode><MemoryRouter initialEntries={['/series/item-a']}><RouteButtons /><Routes><Route path="/:category/:id" element={<ItemDetailPage />} /></Routes></MemoryRouter></StrictMode>)

    await user.type(screen.getByRole('textbox', { name: 'Personal note' }), 'A delayed private note')
    await user.tab()
    expect(mocks.updateAsync).toHaveBeenCalledWith({ id: 'item-a', notes: 'A delayed private note' })

    await user.click(screen.getByRole('button', { name: 'Open B' }))
    expect(await screen.findByRole('heading', { name: 'Item B' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Personal note' })).toHaveValue('B personal note')
    expect(screen.getByRole('textbox', { name: 'Personal note' })).toHaveValue('B personal note')
    completion({ item: { ...mocks.dataById['item-a'].item, notes: 'A delayed private note' } })

    expect(screen.getByRole('heading', { name: 'Item B' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Personal note' })).toHaveValue('B personal note')
    expect(screen.queryByText('A delayed private note')).not.toBeInTheDocument()
  })

  it('remounts local editing state when the same item target moves to another library', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/series/item-a']}><RuntimeHarness /></MemoryRouter>)
    await user.type(screen.getByRole('textbox', { name: 'Personal note' }), 'Demo-only draft')
    await user.click(screen.getByRole('button', { name: 'Switch library' }))
    expect(await screen.findByRole('heading', { name: 'Item A' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Personal note' })).toHaveValue('')
    expect(screen.queryByText('Demo-only draft')).not.toBeInTheDocument()
  })
})
