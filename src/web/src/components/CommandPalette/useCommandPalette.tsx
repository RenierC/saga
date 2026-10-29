/**
 * useCommandPalette — the open/close + initial-mode hook.
 *
 * Layout mounts the CommandPalette once and calls openCmdK({ mode, query? })
 * from any of its surface triggers (toolbar Search/Add buttons, mobile FAB,
 * ⌘K / `/` keyboard shortcuts, the old `hub:open-add` event for any
 * remaining subscribers).
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

export type CmdMode = 'default' | 'add'

export interface CmdOpenOptions {
  mode?: CmdMode
  query?: string
}

interface CmdContextValue {
  isOpen: boolean
  initialMode: CmdMode
  initialQuery: string
  initialRevision: number
  openCmdK: (opts?: CmdOpenOptions) => void
  closeCmdK: () => void
}

const CmdPaletteContext = createContext<CmdContextValue | null>(null)

export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [initialMode, setInitialMode] = useState<CmdMode>('default')
  const [initialQuery, setInitialQuery] = useState('')
  const [initialRevision, setInitialRevision] = useState(0)

  const openCmdK = useCallback((opts?: CmdOpenOptions) => {
    setInitialMode(opts?.mode ?? 'default')
    // Add mode keeps its visible shell selection; Search starts with its query field.
    let seed = opts?.query ?? ''
    if (!opts?.query && opts?.mode === 'add') seed = '+'
    setInitialQuery(seed)
    setInitialRevision(revision => revision + 1)
    setIsOpen(true)
  }, [])

  const closeCmdK = useCallback(() => {
    setIsOpen(false)
    // Keep the last mode/query around so reopening with no args resumes
    // where the user was. This isn't used today but is cheap.
  }, [])

  const value = useMemo<CmdContextValue>(
    () => ({ isOpen, initialMode, initialQuery, initialRevision, openCmdK, closeCmdK }),
    [isOpen, initialMode, initialQuery, initialRevision, openCmdK, closeCmdK],
  )

  return <CmdPaletteContext.Provider value={value}>{children}</CmdPaletteContext.Provider>
}

export function useCommandPalette(): CmdContextValue {
  const v = useContext(CmdPaletteContext)
  if (!v) {
    throw new Error('useCommandPalette must be used inside <CommandPaletteProvider>')
  }
  return v
}

/**
 * useCommandPaletteShortcuts — wires ⌘K (open) and ⌘N (open in add mode)
 * to the palette. Escape is handled inside the dialog so Manual can return to provider search first.
 */
export function useCommandPaletteShortcuts() {
  const { isOpen, openCmdK } = useCommandPalette()

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable

      if (isOpen || e.defaultPrevented) return

      if (inField) return
      // Slash and plus are unmodified global entry shortcuts only; never
      // intercept browser zoom, OS shortcuts, or AltGr input.
      if (e.ctrlKey || e.metaKey || e.altKey) {
        if (!((e.metaKey || e.ctrlKey) && !e.altKey && ['k', 'n'].includes(e.key.toLowerCase()))) return
      }

      // ⌘K / Ctrl+K — open
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        openCmdK({ mode: 'default' })
        return
      }
      // `/` — open in default mode (Skip if user has it bound in another tool)
      if (e.key === '/' && !inField) {
        e.preventDefault()
        openCmdK({ mode: 'default' })
        return
      }
      // + opens Add; ignore editable fields and shifted = (which is not +).
      if (e.key === '+' && !inField) {
        e.preventDefault()
        openCmdK({ mode: 'add' })
        return
      }
      // ⌘N / Ctrl+N — open in add mode (compatibility)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        openCmdK({ mode: 'add' })
        return
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isOpen, openCmdK])
}

/**
 * Bridge for the legacy "hub:open-add" custom event. Old callers (the
 * sidebar's Add buttons, etc.) can still dispatch it; we translate to the
 * new palette. Safe to leave mounted permanently.
 */
export function useHubOpenAddBridge() {
  const { openCmdK } = useCommandPalette()
  useEffect(() => {
    const handler = () => openCmdK({ mode: 'add' })
    window.addEventListener('hub:open-add', handler)
    return () => window.removeEventListener('hub:open-add', handler)
  }, [openCmdK])
}
