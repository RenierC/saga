import { useEffect, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLibraryRuntime, LibraryRuntimeProvider } from '@/lib/libraryRuntime'
import { useItem, useUpdateItem } from '@/lib/queryhooks'
import type { Item } from '@/lib/sagaApi'
import { DetailNotes } from './DetailNotes'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
const timestamp = (seconds: string) => `2026-01-01T00:00:${seconds}.000Z`
const item = (id: string, notes: string, updatedAt: string) => ({ id, notes, updatedAt })
const response = (id: string, notes: string, updatedAt: string) => ({ item: item(id, notes, updatedAt) })
const note = () => screen.getByRole('textbox', { name: 'Personal note' })
function PageLike({ id = 'race-item' }: { id?: string }) {
  const { data } = useItem(id)
  const [current, setCurrent] = useState<Item | null>(null)
  const mutation = useUpdateItem()
  useEffect(() => { if (data?.item) setCurrent(data.item) }, [data])
  if (!current) return null
  return <>
    <output data-testid="page-note">{current.notes}</output>
    <button onClick={() => mutation.mutate({ id: current.id, rating: 4 }, { onSuccess: result => { if (result.item) setCurrent(result.item) } })}>Rate</button>
    <DetailNotes itemId={current.id} ownerKey={`personal:books:${id}`} value={current.notes} valueUpdatedAt={current.updatedAt} onSaved={notes => setCurrent(previous => previous && { ...previous, notes })} />
  </>
}
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('DetailNotes with real runtime hooks', () => {
  it('keeps the final save when an earlier rating response replaces page props, then accepts newer data', async () => {
    const runtime = createLibraryRuntime('personal')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const older = deferred<ReturnType<typeof response>>()
    let current = response('race-item', 'original', timestamp('01'))
    vi.spyOn(runtime.api, 'getItem').mockImplementation(async () => ({ ...current, details: null, externalIds: [] }) as never)
    const update = vi.spyOn(runtime.api, 'updateItem').mockImplementation(async (_id, fields) => {
      if ('rating' in fields) return older.promise as never
      current = response('race-item', fields.notes!, timestamp('03'))
      return current as never
    })
    render(<LibraryRuntimeProvider runtime={runtime}><PageLike /></LibraryRuntimeProvider>)
    await screen.findByDisplayValue('original')
    fireEvent.click(screen.getByText('Rate'))
    fireEvent.change(note(), { target: { value: 'saved note' } }); fireEvent.blur(note())
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('Saving…')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('page-note')).toHaveTextContent('saved note'))
    expect(note()).toHaveValue('saved note')
    await act(async () => { older.resolve(response('race-item', 'original', timestamp('02'))); await older.promise })
    await waitFor(() => expect(screen.getByTestId('page-note')).toHaveTextContent('original'))
    await waitFor(() => expect(note()).toHaveValue('saved note'))
    current = response('race-item', 'new authoritative', timestamp('04'))
    await act(async () => { await runtime.queryClient.invalidateQueries({ queryKey: ['item', 'race-item'] }) })
    await waitFor(() => expect(note()).toHaveValue('new authoritative'))
  })

  it('cancels a pending item refetch when the save invalidates the active query', async () => {
    const runtime = createLibraryRuntime('personal')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const stale = deferred<ReturnType<typeof response>>()
    const initial = response('query-race', 'initial', timestamp('01'))
    const saved = response('query-race', 'saved by query', timestamp('03'))
    const get = vi.spyOn(runtime.api, 'getItem')
      .mockResolvedValueOnce({ ...initial, details: null, externalIds: [] } as never)
      .mockImplementationOnce(async () => ({ ...await stale.promise, details: null, externalIds: [] }) as never)
      .mockResolvedValue({ ...saved, details: null, externalIds: [] } as never)
    vi.spyOn(runtime.api, 'updateItem').mockResolvedValue(saved as never)
    render(<LibraryRuntimeProvider runtime={runtime}><PageLike id="query-race" /></LibraryRuntimeProvider>)
    await screen.findByDisplayValue('initial')
    let refetch!: Promise<unknown>
    act(() => { refetch = runtime.queryClient.refetchQueries({ queryKey: ['item', 'query-race'] }) })
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    fireEvent.change(note(), { target: { value: 'saved by query' } }); fireEvent.blur(note())
    await waitFor(() => expect(get).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(screen.queryByText('Saving…')).not.toBeInTheDocument())
    await act(async () => { stale.resolve(initial); await refetch; await stale.promise })
    expect(note()).toHaveValue('saved by query')
    expect(runtime.queryClient.getQueryData(['item', 'query-race'])).toMatchObject(saved)
  })

  it('settles an old owner and retries its recovered draft on its original runtime and item', async () => {
    const personal = createLibraryRuntime('personal'); const demo = createLibraryRuntime('demo')
    for (const runtime of [personal, demo]) runtime.queryClient.setDefaultOptions({ mutations: { retry: false }, queries: { retry: false } })
    const pending = deferred<ReturnType<typeof response>>()
    const personalUpdate = vi.spyOn(personal.api, 'updateItem').mockImplementationOnce(() => pending.promise as never)
      .mockImplementation(async (id, fields) => response(id, fields.notes!, timestamp('03')) as never)
    const demoUpdate = vi.spyOn(demo.api, 'updateItem').mockImplementation(async (id, fields) => response(id, fields.notes!, timestamp('03')) as never)
    const savedA = vi.fn(); const savedB = vi.fn()
    const view = render(<LibraryRuntimeProvider runtime={personal}><DetailNotes ownerKey="personal:books:owner-a" itemId="owner-a" value="" onSaved={savedA} /></LibraryRuntimeProvider>)
    fireEvent.change(note(), { target: { value: 'first private' } }); fireEvent.blur(note())
    await waitFor(() => expect(personalUpdate).toHaveBeenCalledTimes(1))
    fireEvent.change(note(), { target: { value: 'recovered private' } })
    view.rerender(<LibraryRuntimeProvider runtime={demo}><DetailNotes ownerKey="demo:books:owner-b" itemId="owner-b" value="demo" onSaved={savedB} /></LibraryRuntimeProvider>)
    await act(async () => { pending.reject(new Error('offline')); try { await pending.promise } catch {} })
    expect(note()).toHaveValue('demo'); expect(savedA).not.toHaveBeenCalled(); expect(savedB).not.toHaveBeenCalled()
    fireEvent.change(note(), { target: { value: 'demo edit' } }); fireEvent.blur(note())
    await waitFor(() => expect(demoUpdate).toHaveBeenCalledWith('owner-b', { notes: 'demo edit' }))
    view.rerender(<LibraryRuntimeProvider runtime={personal}><DetailNotes ownerKey="personal:books:owner-a" itemId="owner-a" value="" onSaved={savedA} /></LibraryRuntimeProvider>)
    expect(note()).toHaveValue('recovered private')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(personalUpdate).toHaveBeenLastCalledWith('owner-a', { notes: 'recovered private' }))
    await waitFor(() => expect(savedA).toHaveBeenCalledWith('recovered private'))
    expect(demoUpdate).toHaveBeenCalledTimes(1)
  })
})
