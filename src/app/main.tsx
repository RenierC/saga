import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ConvexProvider, ConvexReactClient } from 'convex/react'
// IBM Plex, the app's three faces (font tokens in styles/index.css).
import '@fontsource/ibm-plex-serif/400.css'
import '@fontsource/ibm-plex-serif/400-italic.css'
import '@fontsource/ibm-plex-serif/500.css'
import '@fontsource/ibm-plex-serif/600.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@/styles/index.css'
import { ErrorBoundary } from '@/components/saga/ErrorBoundary'
import { CategoryPreferencesProvider } from '@/lib/categoryPreferences'
import { PaletteProvider } from '@/lib/palette'
import { ThemeProvider } from '@/lib/theme'
import { AppRoutes } from './routes'

// The app only talks to a Convex backend on this machine's loopback (`bun dev` sets the port).
const LOCAL_LIBRARY = import.meta.env.VITE_CONVEX_URL
const root = createRoot(document.getElementById('root')!)

if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(LOCAL_LIBRARY ?? '')) {
  root.render(
    <p role="alert" className="p-6 text-sm">
      Saga needs its local library. Start it with `bun dev`.
    </p>,
  )
} else {
  root.render(
    <StrictMode>
      <ThemeProvider>
        <ConvexProvider client={new ConvexReactClient(LOCAL_LIBRARY)}>
          <BrowserRouter>
            <CategoryPreferencesProvider>
              <PaletteProvider>
                <ErrorBoundary message="Could not load the library.">
                  <AppRoutes />
                </ErrorBoundary>
              </PaletteProvider>
            </CategoryPreferencesProvider>
          </BrowserRouter>
        </ConvexProvider>
      </ThemeProvider>
    </StrictMode>,
  )
}
