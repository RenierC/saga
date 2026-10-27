import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLibraryRuntime, LibraryRuntimeProvider } from './libraryRuntime'
import { useItems, useCreateItem } from './queryhooks'

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('library runtime isolation', () => {
  it('fails clearly when a runtime provider is missing', () => {
    expect(() => renderHook(() => useCreateItem())).toThrow('LibraryRuntimeProvider is required')
  })

  it('keeps matching query keys and item IDs in separate caches', () => {
    const demo = createLibraryRuntime('demo')
    const personal = createLibraryRuntime('personal')
    demo.queryClient.setQueryData(['item', 'same-id'], { title: 'Demo copy' })
    personal.queryClient.setQueryData(['item', 'same-id'], { title: 'Personal copy' })

    expect(demo.queryClient.getQueryData(['item', 'same-id'])).toEqual({ title: 'Demo copy' })
    expect(personal.queryClient.getQueryData(['item', 'same-id'])).toEqual({ title: 'Personal copy' })
    expect(demo.queryClient).not.toBe(personal.queryClient)
  })

  it('keeps deferred demo writes bound to demo and invalidates only the demo cache after switching', async () => {
    const demo = createLibraryRuntime('demo')
    const personal = createLibraryRuntime('personal')
    demo.queryClient.setDefaultOptions({ queries: { retry: 1, retryDelay: 0 }, mutations: { retry: 1, retryDelay: 0 } })
    personal.queryClient.setQueryData(['items', 'anime', undefined], [{ id: 'same-id', title: 'Personal cached' }])
    const demoInvalidation = vi.spyOn(demo.queryClient, 'invalidateQueries')
    const personalInvalidation = vi.spyOn(personal.queryClient, 'invalidateQueries')

    const pendingMutation = deferred<Response>()
    const retriedMutation = deferred<Response>()
    const firstQuery = deferred<Response>()
    const urls: string[] = []
    const listUrls: string[] = []
    const mutationUrls: string[] = []
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      urls.push(url)
      if (init?.method === 'POST' && url.endsWith('/items')) {
        mutationUrls.push(url)
        return mutationUrls.length === 1 ? pendingMutation.promise : retriedMutation.promise
      }
      if (url.includes('/items?')) {
        listUrls.push(url)
        if (url.includes('/api/libraries/personal/')) {
          return Promise.resolve(jsonResponse({ items: [{ id: 'same-id', title: 'Personal cached' }] }))
        }
        return firstQuery.promise
      }
      throw new Error(`Unexpected request: ${url}`)
    }))

    let runtime = demo
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    )
    const { result, rerender } = renderHook(() => ({ mutation: useCreateItem(), items: useItems('anime') }), { wrapper })
    let mutationPromise!: Promise<unknown>
    act(() => {
      mutationPromise = result.current.mutation.mutateAsync({ category: 'anime', title: 'New demo item' })
    })
    await waitFor(() => expect(urls.some((url) => url.includes('/api/libraries/demo/items'))).toBe(true))
    await waitFor(() => expect(urls.some((url) => url.includes('/api/libraries/demo/items?'))).toBe(true))

    runtime = personal
    rerender()
    await act(async () => {
      pendingMutation.reject(new Error('temporary demo write failure'))
    })
    await waitFor(() => expect(mutationUrls).toHaveLength(2))
    await act(async () => {
      retriedMutation.resolve(jsonResponse({ item: { id: 'new-id', category: 'anime', title: 'New demo item' } }, 201))
      await mutationPromise
    })
    await act(async () => { firstQuery.resolve(jsonResponse({ items: [] })) })
    await waitFor(() => expect(demo.queryClient.getQueryState(['items', 'anime', undefined])).toBeDefined())

    expect(mutationUrls.every((url) => url.includes('/api/libraries/demo/')), mutationUrls.join(' | ')).toBe(true)
    expect(listUrls.some((url) => url.includes('/api/libraries/demo/'))).toBe(true)
    expect(personal.queryClient.getQueryData(['items', 'anime', undefined])).toEqual([
      { id: 'same-id', title: 'Personal cached' },
    ])
    expect(demoInvalidation).toHaveBeenCalledWith({ queryKey: ['items'] })
    expect(demoInvalidation).toHaveBeenCalledWith({ queryKey: ['tags'] })
    expect(personalInvalidation).not.toHaveBeenCalled()
  })
})