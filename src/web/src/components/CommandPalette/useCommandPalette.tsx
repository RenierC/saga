/**
 * useCommandPalette — the open/close + initial-mode hook.
 *
 * Layout mounts the CommandPalette once and calls openCmdK({ mode, query? })
 * from any of its surface triggers (toolbar Search/Add buttons, mobile FAB,
 * ⌘K / `/` keyboard shortcuts, the old `hub:open-add` event for any
 * remaining subscribers).
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

export type CmdMode = 'default' | 'add' | 'jump'

export interface CmdOpenOptions {
  mode?: CmdMode
  query?: string
}

interface CmdContextValue {
  isOpen: boolean
  initialMode: CmdMode
  initialQuery: string
  openCmdK: (opts?: CmdOpenOptions) => void
  closeCmdK: () => void
}

const CmdPaletteContext = createContext<CmdContextValue | null>(null)

export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [initialMode, setInitialMode] = useState<CmdMode>('default')
  const [initialQuery, setInitialQuery] = useState('')
  // Refs let the open/close functions see the current values without
  // re-creating themselves on every state change.
  const isOpenRef = useRef(false)
  isOpenRef.current = isOpen

  const openCmdK = useCallback((opts?: CmdOpenOptions) => {
    setInitialMode(opts?.mode ?? 'default')
    // Add mode seeds with "+ " so the user sees the chip and knows
    // they are in add mode without having to remember the prefix.
    // Jump mode seeds with "> " for the same reason. Default leaves
    // the input empty for verb discovery.
    let seed = opts?.query ?? ''
    if (!opts?.query) {
      if (opts?.mode === 'add') seed = '+'
      else if (opts?.mode === 'jump') seed = '>'
    }
    setInitialQuery(seed)
    setIsOpen(true)
  }, [])

  const closeCmdK = useCallback(() => {
    setIsOpen(false)
    // Keep the last mode/query around so reopening with no args resumes
    // where the user was. This isn't used today but is cheap.
  }, [])

  const value = useMemo<CmdContextValue>(
    () => ({ isOpen, initialMode, initialQuery, openCmdK, closeCmdK }),
    [isOpen, initialMode, initialQuery, openCmdK, closeCmdK],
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
 * to the palette, plus esc when open. Mount once near the root.
 */
export function useCommandPaletteShortcuts() {
  const { isOpen, openCmdK, closeCmdK } = useCommandPalette()

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable

      if (isOpen) {
        if (e.key === 'Escape') {
          e.preventDefault()
          closeCmdK()
        }
        return
      }

      if (inField) return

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
      // ⌘N / Ctrl+N — open in add mode
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        openCmdK({ mode: 'add' })
        return
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isOpen, openCmdK, closeCmdK])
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
