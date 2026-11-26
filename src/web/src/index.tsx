import React from 'react'
import ReactDOM from 'react-dom/client'
import { lazy, Suspense } from 'react'
import './styles.css'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { BrowserRouter } from 'react-router-dom'
import { ThemeProvider } from './lib/ThemeContext'
import { LibrarySessionGate } from './lib/LibrarySession'
import { CategoryPreferencesProvider } from './lib/CategoryPreferences'

const experimentalBooks = import.meta.env.VITE_SAGA_BOOKS_CONVEX === 'true'
const AppView = lazy(() => experimentalBooks
  ? import('./convex/ConvexApp').then(module => ({ default: module.ConvexApp }))
  : import('./App.tsx').then(module => ({ default: module.App })))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <BrowserRouter>
          {experimentalBooks ? <CategoryPreferencesProvider><LibrarySessionGate convex={experimentalBooks}><Suspense fallback={<div className="p-4 text-sm text-muted-foreground">Loading Saga…</div>}><AppView /></Suspense></LibrarySessionGate></CategoryPreferencesProvider> : <LibrarySessionGate convex={experimentalBooks}><Suspense fallback={<div className="p-4 text-sm text-muted-foreground">Loading Saga…</div>}><AppView /></Suspense></LibrarySessionGate>}
        </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
