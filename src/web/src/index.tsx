import React from 'react'
import { PageLoading } from '@/components/PageLoading'
import ReactDOM from 'react-dom/client'
import { lazy, Suspense } from 'react'
import './styles.css'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { BrowserRouter } from 'react-router-dom'
import { ThemeProvider } from './lib/ThemeContext'
import { CategoryPreferencesProvider } from './lib/CategoryPreferences'

const AppView = lazy(() => import('./convex/ConvexApp').then(module => ({ default: module.ConvexApp })))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <BrowserRouter>
          <CategoryPreferencesProvider><Suspense fallback={<PageLoading label="Loading Saga…" />}><AppView /></Suspense></CategoryPreferencesProvider>
        </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
