import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ConvexProvider, ConvexReactClient } from 'convex/react'
import { Analytics } from '@vercel/analytics/react'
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

// Locally, Convex is reached through the page's own origin: the web server proxies /api to the backend on loopback
// (vite.config.ts), so the same client works on this machine and over `tailscale serve`. A hosted build (the demo)
// sets VITE_CONVEX_URL to its cloud deployment at build time. Only a hosted build counts visits (Vercel Web Analytics,
// no cookies); a library on your own machine never calls out.
const hosted = Boolean(import.meta.env.VITE_CONVEX_URL)
const convexUrl = import.meta.env.VITE_CONVEX_URL || window.location.origin
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ConvexProvider client={new ConvexReactClient(convexUrl)}>
        <BrowserRouter>
          <CategoryPreferencesProvider>
            <PaletteProvider>
              <ErrorBoundary message="Couldn’t load your library.">
                <AppRoutes />
              </ErrorBoundary>
            </PaletteProvider>
          </CategoryPreferencesProvider>
        </BrowserRouter>
      </ConvexProvider>
    </ThemeProvider>
    {hosted && <Analytics />}
  </StrictMode>,
)
