import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { createLibraryRuntime, LibraryRuntimeProvider, type Library } from './libraryRuntime'

// Saga has one library. The session context stays so callers keep a single place to ask.
const library: Library = 'personal'
const LibrarySessionContext = createContext<{ library: Library; switchLibrary: (next: Library) => boolean; isCurrent: () => boolean } | null>(null)

export function useLibrarySession() {
  const session = useContext(LibrarySessionContext)
  if (!session) throw new Error('LibrarySessionGate is required')
  return session
}

export function useOptionalLibrarySession() {
  return useContext(LibrarySessionContext)
}

export function LibrarySessionGate({ children }: { children: ReactNode }) {
  const [runtime] = useState(() => createLibraryRuntime(library))
  const session = useMemo(() => ({ library, switchLibrary: () => true, isCurrent: () => true }), [])
  return (
    <LibrarySessionContext.Provider value={session}>
      <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    </LibrarySessionContext.Provider>
  )
}
