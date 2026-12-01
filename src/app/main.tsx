import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ConvexProvider, ConvexReactClient } from 'convex/react'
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
