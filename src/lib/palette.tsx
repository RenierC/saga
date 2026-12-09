import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { categoryOfPath, type CategoryKey } from './categories'

export type PaletteMode = 'default' | 'add'
type PaletteOpenOptions = { mode?: PaletteMode; query?: string; returnFocusTo?: HTMLElement; addCategory?: CategoryKey }

type PaletteContextValue = {
  isOpen: boolean
  /** The open mode. The phone's bottom bar switches it while the palette stays open. */
  mode: PaletteMode
  initialQuery: string
  initialRevision: number
  initialAddCategory?: CategoryKey
  /** Opens the palette; when it's already open, only switches it to `options.mode`. */
  openCmdK: (options?: PaletteOpenOptions) => void
  closeCmdK: () => void
  restoreFocus: () => void
}

const PaletteContext = createContext<PaletteContextValue | null>(null)

/** Opens and closes the one command palette (Search / Add) from anywhere: shell buttons, empty states, shortcuts. */
export function PaletteProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [mode, setMode] = useState<PaletteMode>('default')
  const [initialQuery, setInitialQuery] = useState('')
  const [initialRevision, setInitialRevision] = useState(0)
  const [initialAddCategory, setInitialAddCategory] = useState<CategoryKey>()
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const openRef = useRef(false)
  useEffect(() => {
    openRef.current = isOpen
  }, [isOpen])

  const openCmdK = useCallback((options?: PaletteOpenOptions) => {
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
  const closeCmdK = useCallback(() => setIsOpen(false), [])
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
      openCmdK,
      closeCmdK,
      restoreFocus,
    }),
    [isOpen, mode, initialQuery, initialRevision, initialAddCategory, openCmdK, closeCmdK, restoreFocus],
  )
  return <PaletteContext.Provider value={value}>{children}</PaletteContext.Provider>
}

export function useCommandPalette(): PaletteContextValue {
  const value = useContext(PaletteContext)
  if (!value) throw new Error('useCommandPalette must be used inside <PaletteProvider>')
  return value
}

/** Whether a key event comes from a text field, where single-key shortcuts must stay out of the way. */
export function isTyping(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  return (
    target?.tagName === 'INPUT' ||
    target?.tagName === 'TEXTAREA' ||
    target?.tagName === 'SELECT' ||
    Boolean(target?.isContentEditable)
  )
}

/** ⌘K or `/` opens Search; `+` opens Add. Never while typing in a field, and never over browser or OS shortcuts. */
export function usePaletteShortcuts() {
  const { isOpen, openCmdK } = useCommandPalette()
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (isOpen || event.defaultPrevented || isTyping(event)) return
      const commandK = (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k'
      if (!commandK && (event.ctrlKey || event.metaKey || event.altKey)) return
      if (commandK || event.key === '/') {
        event.preventDefault()
        openCmdK({ mode: 'default' })
      } else if (event.key === '+') {
        event.preventDefault()
        openCmdK({ mode: 'add' })
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isOpen, openCmdK])
}
