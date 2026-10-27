import { act, renderHook, waitFor } from '@testing-library/react'
import { type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLibraryRuntime, LibraryRuntimeProvider, type LibraryRuntime } from './libraryRuntime'
import { useCreateItem } from './queryhooks'

afterEach(() => vi.unstubAllGlobals())

describe('useCreateItem submission context', () => {
  it('retries a captured token against its initiating library after the active runtime changes', async () => {
    const requests: Array<{ path: string; token: string | null }> = []
    let rejectFirst!: (error: Error) => void
    let attempt = 0
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        path: new URL(String(input)).pathname,
        token: new Headers(init?.headers).get('idempotency-key'),
      })
      attempt += 1
      if (attempt === 1) return new Promise<Response>((_resolve, reject) => { rejectFirst = reject })
      return Promise.resolve(new Response(JSON.stringify({ item: { id: 'created-1' } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }))
    }))

    const demo = createLibraryRuntime('demo')
    demo.queryClient.setDefaultOptions({ mutations: { retry: 1, retryDelay: 0 } })
    const personal = createLibraryRuntime('personal')
    let runtime: LibraryRuntime = demo
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    )
    const { result, rerender } = renderHook(() => useCreateItem(), { wrapper })
    const input = { category: 'movies' as const, title: 'Dune', submissionToken: 'persisted-token' }
    let pending!: Promise<unknown>

    act(() => { pending = result.current.mutateAsync(input) })
    await waitFor(() => expect(requests).toHaveLength(1))
    runtime = personal
    rerender()
    rejectFirst(new Error('response lost after commit'))
    await act(async () => { await pending })

    expect(requests).toEqual([
      { path: '/api/libraries/demo/items', token: 'persisted-token' },
      { path: '/api/libraries/demo/items', token: 'persisted-token' },
    ])
  })
})
