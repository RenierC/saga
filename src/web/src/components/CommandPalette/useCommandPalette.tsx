/**
 * useCommandPalette — the open/close + initial-mode hook.
 *
 * Layout mounts the CommandPalette once and calls openCmdK({ mode, query? })
 * from any of its surface triggers (toolbar Search/Add buttons, mobile FAB,
 * ⌘K / `/` keyboard shortcuts, the old `hub:open-add` event for any
 * remaining subscribers).
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { PRIMARY_CATEGORIES, type CategoryKey } from '@/lib/categories'

export type CmdMode = 'default' | 'add'

export interface CmdOpenOptions {
  mode?: CmdMode
  query?: string
  returnFocusTo?: HTMLElement
  addCategory?: CategoryKey
}

interface CmdContextValue {
  isOpen: boolean
  initialMode: CmdMode
  initialQuery: string
  initialRevision: number
  initialAddCategory?: CategoryKey
  openCmdK: (opts?: CmdOpenOptions) => void
  closeCmdK: () => void
  restoreFocus: () => void
}

const CmdPaletteContext = createContext<CmdContextValue | null>(null)

export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [initialMode, setInitialMode] = useState<CmdMode>('default')
  const [initialQuery, setInitialQuery] = useState('')
  const [initialRevision, setInitialRevision] = useState(0)
  const [initialAddCategory, setInitialAddCategory] = useState<CategoryKey>()
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  const openCmdK = useCallback((opts?: CmdOpenOptions) => {
    const activeElement = opts?.returnFocusTo ?? document.activeElement
    restoreFocusRef.current = activeElement instanceof HTMLElement && activeElement !== document.body ? activeElement : null
    setInitialMode(opts?.mode ?? 'default')
    setInitialAddCategory(opts?.addCategory ?? (opts?.mode === 'add' ? categoryOfRoute(window.location.pathname) : undefined))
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
  const restoreFocus = useCallback(() => {
    const target = restoreFocusRef.current
    const visible = (element: HTMLElement | null | undefined) => element?.isConnected && element.getClientRects().length > 0
    const toolbarTrigger = [...document.querySelectorAll<HTMLElement>('.cmd-sidebar-launcher[aria-label="Search your library"]')].find(visible)
    const focusTarget = visible(target) ? target : toolbarTrigger ?? document.querySelector<HTMLElement>('.cmd-fab')
    focusTarget?.focus()
    restoreFocusRef.current = null
  }, [])

  const value = useMemo<CmdContextValue>(
    () => ({ isOpen, initialMode, initialQuery, initialRevision, initialAddCategory, openCmdK, closeCmdK, restoreFocus }),
    [isOpen, initialMode, initialQuery, initialRevision, initialAddCategory, openCmdK, closeCmdK, restoreFocus],
  )

  return <CmdPaletteContext.Provider value={value}>{children}</CmdPaletteContext.Provider>
}

/** Add opens on the category page you're on; elsewhere it falls back to the last pick. */
function categoryOfRoute(pathname: string): CategoryKey | undefined {
  const segment = pathname.split('/')[1]
  return PRIMARY_CATEGORIES.find(category => category.key === segment)?.key
}

export function useCommandPalette(): CmdContextValue {
  const v = useContext(CmdPaletteContext)
  if (!v) {
    throw new Error('useCommandPalette must be used inside <CommandPaletteProvider>')
  }
  return v
}

/**
 * useCommandPaletteShortcuts — wires ⌘K (open), `/` (Search) and `+` (Add).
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
        if (!((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k')) return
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
