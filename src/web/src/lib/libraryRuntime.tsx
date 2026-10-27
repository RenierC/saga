import { createContext, useContext, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createSagaApi } from './sagaApi'

export type Library = 'demo' | 'personal'

export function createLibraryRuntime(library: Library) {
  const api = createSagaApi(library)
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 5 * 60_000, retry: 2, refetchOnWindowFocus: true },
      mutations: { retry: 1 },
    },
  })
  return Object.freeze({ library, api, queryClient })
}

export type LibraryRuntime = ReturnType<typeof createLibraryRuntime>
const LibraryRuntimeContext = createContext<LibraryRuntime | null>(null)

export function LibraryRuntimeProvider({ runtime, children }: { runtime: LibraryRuntime; children: ReactNode }) {
  return (
    <LibraryRuntimeContext.Provider value={runtime}>
      <QueryClientProvider client={runtime.queryClient}>{children}</QueryClientProvider>
    </LibraryRuntimeContext.Provider>
  )
}

export function useLibraryRuntime(): LibraryRuntime {
  const runtime = useContext(LibraryRuntimeContext)
  if (!runtime) throw new Error('LibraryRuntimeProvider is required')
  return runtime
}

export function useSagaApi() {
  return useLibraryRuntime().api
}
