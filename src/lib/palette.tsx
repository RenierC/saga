import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { categoryOfPath, type Category } from './categories'
import { useShortcut } from './shortcuts'

export type PaletteMode = 'default' | 'add'
type PaletteOpenOptions = { mode?: PaletteMode; query?: string; returnFocusTo?: HTMLElement; addCategory?: Category }

type PaletteContextValue = {
  isOpen: boolean
  /** The open mode. The phone's bottom bar switches it while the palette stays open. */
  mode: PaletteMode
  initialQuery: string
  initialRevision: number
  initialAddCategory?: Category
  /** Opens the palette; when it's already open, only switches it to `options.mode`. */
  openPalette: (options?: PaletteOpenOptions) => void
  closePalette: () => void
  restoreFocus: () => void
}

const PaletteContext = createContext<PaletteContextValue | null>(null)

/** Opens and closes the one palette (Search / Add) from anywhere: shell buttons, empty states, shortcuts. */
export function PaletteProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [mode, setMode] = useState<PaletteMode>('default')
  const [initialQuery, setInitialQuery] = useState('')
  const [initialRevision, setInitialRevision] = useState(0)
  const [initialAddCategory, setInitialAddCategory] = useState<Category>()
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const openRef = useRef(false)
  useEffect(() => {
    openRef.current = isOpen
  }, [isOpen])

  const openPalette = useCallback((options?: PaletteOpenOptions) => {
    if (openRef.current) {
      setMode(options?.mode ?? 'default')
      return
    }
    const active = options?.returnFocusTo ?? document.activeElement
    restoreFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null
    setMode(options?.mode ?? 'default')
    // Add opens on the category page you're on; elsewhere it falls back to the last pick.
    setInitialAddCategory(
      options?.addCategory ?? (options?.mode === 'add' ? categoryOfPath(window.location.pathname) : undefined),
    )
    setInitialQuery(options?.query ?? '')
    setInitialRevision((revision) => revision + 1)
    setIsOpen(true)
  }, [])
  const closePalette = useCallback(() => setIsOpen(false), [])
  const restoreFocus = useCallback(() => {
    const visible = (element: HTMLElement | null | undefined) =>
      element?.isConnected && element.getClientRects().length > 0
    const target = restoreFocusRef.current
    const fallback = [...document.querySelectorAll<HTMLElement>('[data-palette-trigger]')].find(visible)
    ;(visible(target) ? target : fallback)?.focus()
    restoreFocusRef.current = null
  }, [])

  const value = useMemo(
    () => ({
      isOpen,
      mode,
      initialQuery,
      initialRevision,
      initialAddCategory,
      openPalette,
      closePalette,
      restoreFocus,
    }),
    [isOpen, mode, initialQuery, initialRevision, initialAddCategory, openPalette, closePalette, restoreFocus],
  )
  return <PaletteContext.Provider value={value}>{children}</PaletteContext.Provider>
}

export function usePalette(): PaletteContextValue {
  const value = useContext(PaletteContext)
  if (!value) throw new Error('usePalette must be used inside <PaletteProvider>')
  return value
}

/** ⌘K or `/` opens Search; `+` opens Add (under the shortcut rule in `shortcuts.ts`). */
export function usePaletteShortcuts() {
  const { openPalette } = usePalette()
  const search = () => openPalette({ mode: 'default' })
  useShortcut({ key: 'k', mod: true }, search)
  useShortcut({ key: '/' }, search)
  useShortcut({ key: '+' }, () => openPalette({ mode: 'add' }))
}
