import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { createLibraryRuntime, LibraryRuntimeProvider, type Library } from './libraryRuntime'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

const STORAGE_KEY = 'saga.library'
const LibrarySessionContext = createContext<{ library: Library; switchLibrary: (next: Library) => boolean } | null>(null)

function readRememberedLibrary(): Library | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'demo' || value === 'personal' ? value : null
  } catch {
    return null
  }
}

function rememberLibrary(library: Library) {
  try { window.localStorage.setItem(STORAGE_KEY, library) } catch { /* session remains usable */ }
}

export function useLibrarySession() {
  const session = useContext(LibrarySessionContext)
  if (!session) throw new Error('LibrarySessionGate is required')
  return session
}

export function useOptionalLibrarySession() {
  return useContext(LibrarySessionContext)
}

export function LibrarySessionGate({ children }: { children: ReactNode }) {
  const [runtimes] = useState(() => ({ demo: createLibraryRuntime('demo'), personal: createLibraryRuntime('personal') }))
  const [library, setLibrary] = useState<Library | null>(readRememberedLibrary)
  const navigate = useNavigate()
  const location = useLocation()

  const switchLibrary = useCallback((next: Library) => {
    if (!library || library === next) return true
    if (runtimes[library].queryClient.isMutating() > 0) return false
    setLibrary(next)
    rememberLibrary(next)
    const routeCategory = location.pathname.split('/').filter(Boolean)[0]
    const validCategory = ['anime', 'movies', 'series', 'books', 'games'].includes(routeCategory) ? routeCategory : 'movies'
    navigate(`/${validCategory}`, { replace: true })
    return true
  }, [library, location.pathname, navigate, runtimes])

  const choose = (next: Library) => {
    rememberLibrary(next)
    setLibrary(next)
  }

  const session = useMemo(() => library ? ({ library, switchLibrary }) : null, [library, switchLibrary])
  if (!library) {
    return (
      <Dialog open onOpenChange={() => {}}>
        <DialogContent
          showCloseButton={false}
          onEscapeKeyDown={event => event.preventDefault()}
          onInteractOutside={event => event.preventDefault()}
          className="w-[calc(100%-2rem)] max-w-md gap-0 border-border bg-card p-5 text-card-foreground sm:p-6"
        >
          <DialogTitle className="sr-only">Choose a library</DialogTitle>
          <div className="mb-4 text-center text-sm font-semibold tracking-wide text-foreground">Saga</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button variant="outline" className="h-12 text-sm font-semibold" onClick={() => choose('demo')}>Try demo</Button>
            <Button variant="outline" className="h-12 text-sm font-semibold" onClick={() => choose('personal')}>Start my library</Button>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <LibrarySessionContext.Provider value={session!}>
      <LibraryRuntimeProvider key={library} runtime={runtimes[library]}>
        <div key={library} className="contents">{children}</div>
      </LibraryRuntimeProvider>
    </LibrarySessionContext.Provider>
  )
}
