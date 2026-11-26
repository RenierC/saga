/**
 * ThemeContext — reads/writes saga-theme in localStorage and
 * sets <html data-theme={theme}> for CSS selector matching.
 *
 * Theme CSS files use data-theme selectors:
 *   kanagawa.css  → [data-theme="command"]   (default)
 *   tokyo-night.css → [data-theme="tokyo-night"]
 *   catppuccin.css  → [data-theme="catppuccin"]
 */
import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react'

type ThemeName = 'command' | 'tokyo-night' | 'catppuccin'

interface ThemeContextValue {
  theme: ThemeName
  setTheme: (name: ThemeName) => void
}

const STORAGE_KEY = 'saga-theme'
const DEFAULT_THEME: ThemeName = 'command'

const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  setTheme: () => {},
})

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>(() => {
    if (typeof window === 'undefined') return DEFAULT_THEME
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored === 'tokyo-night' || stored === 'catppuccin') return stored
    } catch { /* storage may be unavailable */ }
    return DEFAULT_THEME
  })

  // Keep the document selector in sync after initial load and cross-tab changes.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      const value = event.newValue
      if (value === 'tokyo-night' || value === 'catppuccin') setThemeState(value)
      else setThemeState(DEFAULT_THEME)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const setTheme = useCallback((name: ThemeName) => {
    document.documentElement.setAttribute('data-theme', name)
    try { localStorage.setItem(STORAGE_KEY, name) } catch { /* theme remains active for this tab */ }
    setThemeState(name)
  }, [])

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  return useContext(ThemeContext)
}
