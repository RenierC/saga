import { act, renderHook, waitFor } from '@testing-library/react'
import { type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLibraryRuntime, LibraryRuntimeProvider, type LibraryRuntime } from './libraryRuntime'
import { queryKeys, useTrackingCommand } from './queryhooks'

afterEach(() => vi.unstubAllGlobals())

function projection(revision: number) {
  return { tracked: true, category: 'series', revision, activeRun: { id: 'run-1', sequence: 1, startedAt: 'now', activeSeasonKey: 's:1' }, runs: [], marks: [], watchedCount: 0, frontier: 0, legacyPosition: null, completionCount: 0, explicitCompletionCount: 0, actions: [] }
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('useTrackingCommand real request queue', () => {
  it('queues deliberate rapid actions with distinct IDs and increasing revisions', async () => {
    const demo = createLibraryRuntime('demo')
    demo.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    demo.queryClient.setQueryData(queryKeys.tracking('item-1'), projection(4))
    const requests: Array<{ path: string; body: any }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body))
      requests.push({ path: new URL(String(input)).pathname, body })
      const revision = body.expectedRevision + 1
      return json(200, { projection: projection(revision), action: { actionId: body.actionId }, replayed: false })
    }))
    const wrapper = ({ children }: { children: ReactNode }) => <LibraryRuntimeProvider runtime={demo}>{children}</LibraryRuntimeProvider>
    const { result } = renderHook(() => useTrackingCommand(), { wrapper })
    await act(async () => {
      await Promise.all([
        result.current.mutateAsync({ itemId: 'item-1', type: 'mark_only', actionId: 'click-a', season: 1, episode: 1 }),
        result.current.mutateAsync({ itemId: 'item-1', type: 'mark_only', actionId: 'click-b', season: 1, episode: 2 }),
      ])
    })
    expect(requests.map(({ body }) => [body.actionId, body.expectedRevision])).toEqual([['click-a', 4], ['click-b', 5]])
    expect(requests.every(({ path }) => path === '/api/libraries/demo/items/item-1/tracking')).toBe(true)
    expect(demo.queryClient.getQueryData<any>(queryKeys.tracking('item-1')).revision).toBe(6)
  })

  it('retains the uncertain action ID for retry after reloading the committed projection', async () => {
    const demo = createLibraryRuntime('demo')
    demo.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    demo.queryClient.setQueryData(queryKeys.tracking('item-1'), { ...projection(0), tracked: false, activeRun: null })
    const requests: Array<{ method: string; body?: any }> = []
    let posts = 0
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      requests.push({ method, body })
      if (method === 'GET') return json(200, projection(1))
      posts += 1
      if (posts === 1) return json(503, { error: 'response lost after commit' })
      return json(200, { projection: projection(1), action: { actionId: body.actionId }, replayed: true })
    }))
    const wrapper = ({ children }: { children: ReactNode }) => <LibraryRuntimeProvider runtime={demo}>{children}</LibraryRuntimeProvider>
    const { result } = renderHook(() => useTrackingCommand(), { wrapper })
    const input = { itemId: 'item-1', type: 'start_tracking' as const, actionId: 'stable-retry-id' }
    await act(async () => { await expect(result.current.mutateAsync(input)).rejects.toThrow('HTTP 503') })
    await waitFor(() => expect(requests.some(request => request.method === 'GET')).toBe(true))
    await act(async () => { await result.current.mutateAsync(input) })
    expect(requests.filter(request => request.method === 'POST').map(request => request.body.actionId)).toEqual(['stable-retry-id', 'stable-retry-id'])
    expect(requests.filter(request => request.method === 'POST').map(request => request.body.expectedRevision)).toEqual([0, 1])
  })

  it('keeps a delayed mutation and its readback in the initiating library cache after a switch', async () => {
    const demo = createLibraryRuntime('demo')
    const personal = createLibraryRuntime('personal')
    demo.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    demo.queryClient.setQueryData(queryKeys.tracking('item-1'), projection(1))
    const requests: string[] = []
    let finish!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      requests.push(new URL(String(input)).pathname)
      return new Promise<Response>(resolve => { finish = resolve })
    }))
    let runtime: LibraryRuntime = demo
    const wrapper = ({ children }: { children: ReactNode }) => <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    const { result, rerender } = renderHook(() => useTrackingCommand(), { wrapper })
    let pending!: Promise<unknown>
    act(() => { pending = result.current.mutateAsync({ itemId: 'item-1', type: 'mark_only', actionId: 'demo-action', season: 1, episode: 2 }) })
    await waitFor(() => expect(requests).toHaveLength(1))
    runtime = personal
    rerender()
    await act(async () => {
      finish(json(200, { projection: projection(2), action: { actionId: 'demo-action' }, replayed: false }))
      await pending
    })
    expect(requests).toEqual(['/api/libraries/demo/items/item-1/tracking'])
    expect(demo.queryClient.getQueryData<any>(queryKeys.tracking('item-1')).revision).toBe(2)
    expect(personal.queryClient.getQueryData(queryKeys.tracking('item-1'))).toBeUndefined()
  })
})
