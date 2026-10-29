import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLibraryRuntime, LibraryRuntimeProvider } from './libraryRuntime'
import { queryKeys, useSearch } from './queryhooks'

afterEach(() => vi.restoreAllMocks())

describe('library search category scopes', () => {
  it('serializes OR categories and reuses the canonical sorted cache key', async () => {
    const runtime = createLibraryRuntime('demo')
    const searchItems = vi.spyOn(runtime.api, 'searchItems').mockResolvedValue({ items: [] } as never)
    const wrapper = ({ children }: { children: React.ReactNode }) => <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    let categories = ['movies', 'books'] as ('movies' | 'books')[]
    const { rerender } = renderHook(() => useSearch('Dune', undefined, categories), { wrapper })
    await waitFor(() => expect(searchItems).toHaveBeenCalledOnce())
    expect(searchItems).toHaveBeenCalledWith({ q: 'Dune', categories: 'movies,books' })

    categories = ['books', 'movies']
    rerender()
    expect(queryKeys.search('Dune', undefined, categories)).toEqual(queryKeys.search('Dune', undefined, ['movies', 'books']))
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(searchItems).toHaveBeenCalledOnce()

    const otherScope = queryKeys.search('Dune', undefined, ['series'])
    expect(otherScope).not.toEqual(queryKeys.search('Dune', undefined, ['movies', 'books']))
  })
})
