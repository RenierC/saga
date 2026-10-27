/**
 * Minimal shell for the /analytics route — shares the sidebar from Layout,
 * but replaces the main content area with AnalyticsPage.
 */
import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate, useParams } from 'react-router-dom'
import { Layout } from './components/Layout'
import { HubProvider, useHub } from '@/lib/HubContext'
import { CommandPaletteProvider } from '@/components/CommandPalette/useCommandPalette'
import { CommandPalette } from '@/components/CommandPalette/CommandPalette'
import { ConfirmDialogProvider } from '@/components/ConfirmDialog'
import { useEffect } from 'react'

const AnalyticsPage = lazy(() => import('@/pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage })))
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then(m => ({ default: m.SettingsPage })))

/**
 * Syncs URL :id to selectedItemId — but uses a timing guard to prevent
 * resurrection during close.
 *
 * The close handler (Layout.tsx) defers setSelectedItemId(null) to a
 * setTimeout(0) that runs AFTER the navigate transition completes. By the
 * time selectedItemId becomes null, the URL is already /anime (no :id),
 * so this effect sees id=undefined and doesn't fire.
 *
 * On direct URL nav (refresh, deep link) or palette open, the navigate
 * transition hasn't started when setSelectedItemId is called, so id is
 * already correct in the URL and this works normally.
 */
function RouteBridge() {
  const { id } = useParams<{ category: string; id: string }>()
  const { selectedItemId, setSelectedItemId } = useHub()

  useEffect(() => {
    if (id && !selectedItemId) {
      setSelectedItemId(id)
    }
  }, [id, setSelectedItemId, selectedItemId])

  return null
}

function AppRoutes() {
  return (
    <>
      <RouteBridge />
      <Layout />
    </>
  )
}

export function App() {
  return (
    <CommandPaletteProvider>
      <HubProvider>
        <ConfirmDialogProvider>
          <Routes>
            <Route path="/" element={<Navigate to="/movies" replace />} />
            <Route path="/analytics" element={<AnalyticsShell />} />
            <Route path="/settings" element={<SettingsShell />} />
            <Route path="/settings/anilist" element={<Navigate to="/settings" replace />} />
            <Route path="/:category" element={<AppRoutes />} />
            <Route path="/:category/:id" element={<AppRoutes />} />
          </Routes>
          <CommandPalette />
          <CommandPaletteShortcutsMount />
        </ConfirmDialogProvider>
      </HubProvider>
    </CommandPaletteProvider>
  )
}

/**
 * Tiny mount that pulls in the keyboard-shortcut effects. They're split
 * into a hook so the App component stays a visual tree.
 */
import { useCommandPaletteShortcuts, useHubOpenAddBridge } from '@/components/CommandPalette/useCommandPalette'
function CommandPaletteShortcutsMount() {
  useCommandPaletteShortcuts()
  useHubOpenAddBridge()
  return null
}

/**
 * AnalyticsShell — wraps AnalyticsPage in the same sidebar Layout shell.
 * Renders AnalyticsPage in the main content area with the full toolbar visible.
 */
function AnalyticsShell() {
  const { setSelectedItemId } = useHub()

  // Clear any selected item when entering analytics
  useEffect(() => {
    setSelectedItemId(null)
  }, [setSelectedItemId])

  return (
    <>
      {/* Sidebar with analytics nav link */}
      <Layout
        overrideContent={
          <Suspense fallback={<div className="flex items-center justify-center h-full text-muted-foreground text-sm">Loading analytics…</div>}>
            <AnalyticsPage />
          </Suspense>
        }
      />
    </>
  )
}

/**
 * SettingsShell — wraps SettingsPage in the same sidebar Layout shell.
 */
function SettingsShell() {
  const { setSelectedItemId } = useHub()

  useEffect(() => {
    setSelectedItemId(null)
  }, [setSelectedItemId])

  return (
    <>
      <Layout
        overrideContent={
          <Suspense fallback={<div className="flex items-center justify-center h-full text-muted-foreground text-sm">Loading…</div>}>
            <SettingsPage />
          </Suspense>
        }
      />
    </>
  )
}
