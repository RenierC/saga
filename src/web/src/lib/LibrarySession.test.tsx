import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import { LibrarySessionGate, useLibrarySession } from './LibrarySession'
import { useTheme, ThemeProvider } from './ThemeContext'
import { useLibraryRuntime } from './libraryRuntime'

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
