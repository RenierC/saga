import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BrowserRouter, useLocation } from 'react-router-dom'
import { LibrarySessionGate, useLibrarySession } from './LibrarySession'
import { useTheme, ThemeProvider } from './ThemeContext'
import { useLibraryRuntime } from './libraryRuntime'
import { useLibraryNavigate } from '@/convex/useLibraryNavigate'

function Probe() {
  const { library } = useLibraryRuntime()
  const theme = useTheme()
  const session = useLibrarySession()
  return <div><span>{library}</span><span>{theme.theme}</span><button onClick={() => session.switchLibrary(library === 'demo' ? 'personal' : 'demo')}>switch</button></div>
}

function ChildSpy({ child }: { child: () => React.ReactNode }) { return child() }

function mount() {
  return render(<ThemeProvider><BrowserRouter><LibrarySessionGate><Probe /></LibrarySessionGate></BrowserRouter></ThemeProvider>)
}

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

describe('LibrarySessionGate', () => {
  it('offers only two choices and mounts no library runtime before selection', () => {
    const child = vi.fn(() => <Probe />)
    render(<ThemeProvider><BrowserRouter><LibrarySessionGate>{<ChildSpy child={child} />}</LibrarySessionGate></BrowserRouter></ThemeProvider>)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try demo' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Start my library' })).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(screen.queryByText('personal')).toBeNull()
    expect(child).not.toHaveBeenCalled()
  })

  it('remembers a selection and enters that runtime on startup', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Try demo' }))
    expect(screen.getByText('demo')).toBeTruthy()
    expect(screen.getByText('command')).toBeTruthy()
    expect(localStorage.getItem('saga.library')).toBe('demo')
    cleanup()
    mount()
    expect(screen.getByText('demo')).toBeTruthy()
  })

  it('uses a fresh choice for invalid or unavailable storage', () => {
    localStorage.setItem('saga.library', 'other')
    mount()
    expect(screen.getByRole('dialog')).toBeTruthy()
    cleanup()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    mount()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('does not react to cross-tab storage changes', () => {
    localStorage.setItem('saga.library', 'personal')
    mount()
    expect(screen.getByText('personal')).toBeTruthy()
    window.dispatchEvent(new StorageEvent('storage', { key: 'saga.library', newValue: 'demo' }))
    expect(screen.getByText('personal')).toBeTruthy()
  })

  it('preserves a fresh choice if persistence is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Start my library' }))
    expect(screen.getByText('personal')).toBeTruthy()
  })
})

it('invalidates an old session after switching away and back', () => {
  let old: ReturnType<typeof useLibrarySession> | undefined
  function Capture() {
    const session = useLibrarySession()
    if (!old) old = session
    return <button onClick={() => session.switchLibrary(session.library === 'demo' ? 'personal' : 'demo')}>switch</button>
  }
  localStorage.setItem('saga.library', 'demo')
  render(<ThemeProvider><BrowserRouter><LibrarySessionGate convex><Capture /></LibrarySessionGate></BrowserRouter></ThemeProvider>)
  expect(old!.isCurrent()).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'switch' }))
  expect(old!.isCurrent()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'switch' }))
  expect(old!.isCurrent()).toBe(false)
})

it('ignores delayed navigation from an earlier library session', () => {
  let late: (() => void) | undefined
  function Capture() {
    const session = useLibrarySession()
    const navigate = useLibraryNavigate()
    const location = useLocation()
    if (!late) late = () => navigate('/books/old-item')
    return <><span data-testid="path">{location.pathname}</span><button onClick={() => session.switchLibrary(session.library === 'demo' ? 'personal' : 'demo')}>switch</button></>
  }
  localStorage.setItem('saga.library', 'demo')
  render(<ThemeProvider><BrowserRouter><LibrarySessionGate convex><Capture /></LibrarySessionGate></BrowserRouter></ThemeProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'switch' }))
  const path = screen.getByTestId('path').textContent
  late!()
  expect(screen.getByTestId('path').textContent).toBe(path)
  fireEvent.click(screen.getByRole('button', { name: 'switch' }))
  late!()
  expect(screen.getByTestId('path').textContent).toBe(path)
})
