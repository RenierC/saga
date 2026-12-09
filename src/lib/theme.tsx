import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { themeOf, type ThemeId } from './themes'

const STORAGE_KEY = 'saga-theme'
const ThemeContext = createContext<{ theme: ThemeId; setTheme: (id: ThemeId) => void }>({
  theme: themeOf(null).id,
  setTheme: () => {},
})

function read(): ThemeId {
  try {
    return themeOf(localStorage.getItem(STORAGE_KEY)).id
  } catch {
    return themeOf(null).id
  }
}

/** Puts the chosen theme on <html> (`data-theme`, plus `.dark` for dark themes), points `theme-color` at its
 * background, and keeps tabs in sync. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(read)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.classList.toggle('dark', themeOf(theme).scheme === 'dark')
    // The installed app's status bar follows the page: <body> paints `--background`, so its resolved colour is it.
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', getComputedStyle(document.body).backgroundColor)
  }, [theme])
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) setThemeState(read())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const setTheme = useCallback((id: ThemeId) => {
    try {
      localStorage.setItem(STORAGE_KEY, id)
    } catch {
      /* the theme still applies to this tab */
    }
    setThemeState(id)
  }, [])
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  return useContext(ThemeContext)
}
