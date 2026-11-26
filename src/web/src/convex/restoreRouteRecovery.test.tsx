import { act, render, screen } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { RestoreRouteRecovery } from './restoreRouteRecovery'
import type { RestoreLifecycle } from './restoreLifecycle'

const ready = (generation: number): RestoreLifecycle => ({ generation, status: 'ready', isBusy: false })
const busy = (generation: number, status = 'restoring'): RestoreLifecycle => ({ generation, status, isBusy: true })

function LocationProbe() {
  const location = useLocation()
  const navigate = useNavigate()
  return <><output data-testid="location">{location.pathname}{location.search}</output><button onClick={() => navigate(-1)}>Back</button><button onClick={() => navigate('/books/next-item?status=watchlist')}>Open another detail</button></>
}

function Harness({ initialPath, initialLifecycle }: { initialPath: string; initialLifecycle: RestoreLifecycle }) {
  const [lifecycle, setLifecycle] = useState(initialLifecycle)
  return <>
    <button onClick={() => setLifecycle(ready(2))}>Ready generation two</button>
    <button onClick={() => setLifecycle(busy(2))}>Start second restore</button>
    <button onClick={() => setLifecycle(ready(3))}>Ready generation three</button>
    <button onClick={() => setLifecycle(busy(2))}>Start restore generation two</button>
    <button onClick={() => setLifecycle(busy(2, 'failed'))}>Restore generation two failed</button>
    <RestoreRouteRecovery lifecycle={lifecycle}>
      <Routes>
        {['anime', 'movies', 'series', 'books', 'games'].map(category => <Route key={category} path={`/${category}/:id`} element={<p>Detail {category}</p>} />)}
        {['anime', 'movies', 'series', 'books', 'games'].map(category => <Route key={category} path={`/${category}`} element={<p>Gallery {category}</p>} />)}
        <Route path="/activity" element={<p>Activity page</p>} />
        <Route path="/settings" element={<p>Settings page</p>} />
        <Route path="*" element={<p>Not found page</p>} />
      </Routes>
    </RestoreRouteRecovery>
    <LocationProbe />
    <output data-testid="path">{initialPath}</output>
  </>
}

function renderRecovery(path: string, lifecycle: RestoreLifecycle = ready(1)) {
  return render(<MemoryRouter initialEntries={[path]}><Harness initialPath={path} initialLifecycle={lifecycle} /></MemoryRouter>)
}

describe('restore route recovery', () => {
  it('recovers under the application StrictMode without consuming the transition in a discarded render', () => {
    render(<StrictMode><MemoryRouter initialEntries={['/series/avatar?sort=title']}><Harness initialPath="/series/avatar?sort=title" initialLifecycle={ready(1)} /></MemoryRouter></StrictMode>)
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/series?sort=title')
    expect(screen.getByText('Gallery series')).toBeInTheDocument()
  })

  it.each(['anime', 'movies', 'series', 'books', 'games'])('returns a %s detail to its gallery on a ready generation change', category => {
    renderRecovery(`/${category}/item-1?status=watchlist&sort=title`)
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent(`/${category}?status=watchlist&sort=title`)
    expect(screen.getByText(`Gallery ${category}`)).toBeInTheDocument()
    expect(screen.queryByText(`Detail ${category}`)).not.toBeInTheDocument()
  })

  it('replaces the stale detail entry rather than leaving it in history', () => {
    render(<MemoryRouter initialEntries={['/books?status=completed', '/books/item-1?status=completed']} initialIndex={1}><Harness initialPath="/books/item-1?status=completed" initialLifecycle={ready(1)} /></MemoryRouter>)
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    act(() => screen.getByRole('button', { name: 'Back' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/books?status=completed')
  })

  it('recovers again after repeated restore generations', () => {
    renderRecovery('/books/first-item?status=watchlist')
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/books?status=watchlist')
    act(() => screen.getByRole('button', { name: 'Open another detail' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/books/next-item?status=watchlist')
    act(() => screen.getByRole('button', { name: 'Start second restore' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/books/next-item?status=watchlist')
    act(() => screen.getByRole('button', { name: 'Ready generation three' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/books?status=watchlist')
  })

  it('recovers when the busy lifecycle notification was missed', () => {
    renderRecovery('/games/item-1?sort=recent')
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/games?sort=recent')
  })

  it('waits through a failed busy restore and recovers when ready', () => {
    renderRecovery('/series/item-1?status=paused')
    act(() => screen.getByRole('button', { name: 'Start restore generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/series/item-1?status=paused')
    act(() => screen.getByRole('button', { name: 'Restore generation two failed' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/series/item-1?status=paused')
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/series?status=paused')
  })

  it('does not carry a previous library generation across a client remount', () => {
    function SwitchableLibrary() {
      const [library, setLibrary] = useState<'demo' | 'personal'>('demo')
      return <>
        <button onClick={() => setLibrary('personal')}>Switch library</button>
        <RestoreRouteRecovery key={library} lifecycle={ready(library === 'demo' ? 1 : 99)}>
          <Routes><Route path="/books/:id" element={<p>Detail books</p>} /><Route path="/books" element={<p>Gallery books</p>} /></Routes>
        </RestoreRouteRecovery>
      </>
    }
    render(<MemoryRouter initialEntries={['/books/old-bookmark?status=watchlist']}><SwitchableLibrary /><LocationProbe /></MemoryRouter>)
    act(() => screen.getByRole('button', { name: 'Switch library' }).click())
    expect(screen.getByText('Detail books')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/books/old-bookmark?status=watchlist')
  })

  it('does not redirect a direct stale detail on ordinary initial load', () => {
    renderRecovery('/books/old-bookmark?status=watchlist')
    expect(screen.getByText('Detail books')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/books/old-bookmark?status=watchlist')
  })

  it.each(['/missing/item', '/activity', '/settings'])('does not redirect non-category-detail route %s', path => {
    renderRecovery(path)
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent(path)
  })

  it('recovers a route first observed during restore when generation changes before ready', () => {
    renderRecovery('/anime/item-1?sort=title', busy(1))
    expect(screen.getByTestId('location')).toHaveTextContent('/anime/item-1?sort=title')
    act(() => screen.getByRole('button', { name: 'Ready generation two' }).click())
    expect(screen.getByTestId('location')).toHaveTextContent('/anime?sort=title')
  })
})
