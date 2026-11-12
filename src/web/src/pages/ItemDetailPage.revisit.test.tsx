import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const mocks = vi.hoisted(() => ({
  data: null as any,
  updateMutate: vi.fn(),
  progressMutate: vi.fn(),
}))

vi.mock('@/lib/HubContext', () => ({ useHub: () => ({ selectedItemId: null }) }))
vi.mock('@/lib/libraryRuntime', () => ({ useLibraryRuntime: () => ({ library: 'demo' }) }))
vi.mock('@/lib/queryhooks', () => ({
  useItem: () => ({ data: mocks.data, isLoading: false, error: null }),
  useUpdateItem: () => ({ mutate: mocks.updateMutate }),
  useDeleteItem: () => ({ mutate: vi.fn() }),
  useProgressUpdate: () => ({ mutate: mocks.progressMutate }),
}))
vi.mock('@/lib/detailMetadata', () => ({ useDetailMetadata: () => ({}) }))
vi.mock('@/components/StatusPopover', () => ({ StatusPopover: () => null }))
vi.mock('@/components/ui/activityTimeline', () => ({ ActivityTimeline: () => null }))
vi.mock('@/components/ArtLightbox', () => ({ ArtLightbox: () => null }))
vi.mock('@/components/ArtPicker', () => ({ ArtPicker: () => null }))
vi.mock('@/components/GameSummary', () => ({ GameSummary: () => null }))
vi.mock('@/components/ProgressFields', () => ({
  SeriesProgressField: ({ details }: any) => <output aria-label="Displayed progress">Season {details.season}, episode {details.episode}</output>,
  AnimeProgressField: ({ details }: any) => <output aria-label="Displayed progress">Episode {details.episode}</output>,
  BookProgressField: ({ details }: any) => <output aria-label="Displayed progress">Chapter {details.currentChapter}, page {details.currentPage}</output>,
}))
vi.mock('@/components/AddDetailsModal', () => ({ AddDetailsModal: () => null }))
vi.mock('@/components/RichTextToolbar', () => ({ RichTextToolbar: () => null }))

import { ItemDetailPage } from './ItemDetailPage'

afterEach(cleanup)

function renderDetail(category: 'series' | 'anime' | 'books', revisit: boolean | null = null) {
  const details = category === 'series' ? { season: 3, episode: 7 }
    : category === 'anime' ? { episode: 14 }
      : { currentChapter: 8, currentPage: 42 }
  mocks.data = {
    item: { id: 'fixture-1', category, title: 'Fixture title', status: 'in_progress', notes: '', rating: null, revisit: revisit === null ? null : Number(revisit), consumptionCount: 2, tags: '[]', coverImage: null },
    details,
    externalIds: [],
  }
  return render(<MemoryRouter initialEntries={[`/${category}/fixture-1`]}><Routes><Route path="/:category/:id" element={<ItemDetailPage />} /></Routes></MemoryRouter>)
}

beforeEach(() => {
  mocks.updateMutate.mockReset()
  mocks.progressMutate.mockReset()
})

describe('ItemDetailPage revisit preference', () => {
  it.each(['series', 'anime', 'books'] as const)('Yes changes only the preference for %s progress', async category => {
    const user = userEvent.setup()
    renderDetail(category)
    const progress = await screen.findByLabelText('Displayed progress')
    const before = progress.textContent
    await user.selectOptions(screen.getByRole('combobox'), 'yes')
    await waitFor(() => expect(mocks.updateMutate).toHaveBeenCalledWith({ id: 'fixture-1', revisit: true }, expect.any(Object)))
    expect(mocks.progressMutate).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Displayed progress').textContent).toBe(before)
  })

  it('preserves No, Yes and unknown preference transitions without progress writes', async () => {
    const user = userEvent.setup()
    renderDetail('series', true)
    await user.selectOptions(screen.getByRole('combobox'), 'no')
    await user.selectOptions(screen.getByRole('combobox'), 'yes')
    await user.selectOptions(screen.getByRole('combobox'), 'unknown')
    expect(mocks.progressMutate).not.toHaveBeenCalled()
    expect(mocks.updateMutate.mock.calls.map(([payload]) => payload.revisit)).toEqual([false, true, null])
  })

  it('restores the prior preference and leaves progress intact when preference mutation fails', async () => {
    const user = userEvent.setup()
    mocks.updateMutate.mockImplementation((_payload, callbacks) => callbacks.onError())
    renderDetail('books', false)
    const progress = await screen.findByLabelText('Displayed progress')
    const before = progress.textContent
    await user.selectOptions(screen.getByRole('combobox'), 'yes')
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('no'))
    expect(mocks.progressMutate).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Displayed progress').textContent).toBe(before)
  })
})
