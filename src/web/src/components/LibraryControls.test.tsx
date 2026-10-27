import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ConfirmDialogProvider } from '@/components/ConfirmDialog'
import { DemoResetControl, LibraryControl, LibraryModeIndicator } from './LibraryControls'
import { LibrarySessionGate } from '@/lib/LibrarySession'
import { createLibraryRuntime, LibraryRuntimeProvider } from '@/lib/libraryRuntime'

const demo = createLibraryRuntime('demo')
const personal = createLibraryRuntime('personal')

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); demo.queryClient.clear(); personal.queryClient.clear() })

function ResetHarness() {
  return <LibraryRuntimeProvider runtime={demo}><ConfirmDialogProvider><DemoResetControl /></ConfirmDialogProvider></LibraryRuntimeProvider>
}

let writeAttempts = 0
let writeResolvers: Array<(value?: void) => void> = []
let resetSent = false
function ActiveDemoList() {
  const { data = [] } = useQuery({ queryKey: ['items', 'all'], queryFn: async () => resetSent ? [] : ['demo-item'] })
  return <span>{data.length} demo items</span>
}

function DeferredWrite() {
  const mutation = useMutation({
    mutationFn: async () => {
      writeAttempts++
      await new Promise<void>(resolve => writeResolvers.push(resolve))
      if (writeAttempts === 1) throw new Error('retry fixture')
    },
    retry: 1,
    retryDelay: 0,
  })
  return <button onClick={() => mutation.mutate()}>Start demo write</button>
}

function PendingSessionHarness() {
  return <BrowserRouter><LibrarySessionGate><DeferredWrite /><LibraryControl /></LibrarySessionGate></BrowserRouter>
}

describe('Library controls', () => {
  it('shows the demo marker only in demo mode', () => {
    const { rerender } = render(<LibraryModeIndicator library="demo" />)
    expect(screen.getByLabelText('Demo library')).toBeTruthy()
    rerender(<LibraryModeIndicator library="personal" />)
    expect(screen.queryByLabelText('Demo library')).toBeNull()
  })

  it('does not send a reset request when cancelled', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }))
    render(<ResetHarness />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('resets via the exact demo route, refreshes an active list and leaves personal cache untouched', async () => {
    resetSent = false
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      resetSent = true
      return new Response('{"ok":true}', { status: 200 })
    })
    demo.queryClient.setQueryData(['items', 'all'], ['demo-item'])
    personal.queryClient.setQueryData(['items', 'all'], ['personal-item'])
    render(<LibraryRuntimeProvider runtime={demo}><ConfirmDialogProvider><ActiveDemoList /><DemoResetControl /></ConfirmDialogProvider></LibraryRuntimeProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledWith('/api/libraries/demo/reset', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"confirm":true}',
    })
    await waitFor(() => expect(screen.getByText('0 demo items')).toBeTruthy())
    expect(demo.queryClient.getQueryData(['items', 'all'])).toEqual([])
    expect(personal.queryClient.getQueryData(['items', 'all'])).toEqual(['personal-item'])
  })

  it('shows non-200 reset errors without retrying', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }))
    render(<ResetHarness />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Demo reset failed (500)'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows the remembered demo label and switches the tab to the personal runtime', async () => {
    localStorage.setItem('saga.library', 'demo')
    render(<BrowserRouter><LibrarySessionGate><LibraryControl /></LibrarySessionGate></BrowserRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Open my library' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try demo' })).toBeTruthy())
    expect(localStorage.getItem('saga.library')).toBe('personal')
  })

  it('blocks a library switch while a real mutation is pending and enables it after settlement', async () => {
    localStorage.setItem('saga.library', 'demo')
    writeAttempts = 0
    writeResolvers = []
    render(<PendingSessionHarness />)
    fireEvent.click([...document.querySelectorAll('button')].find(button => button.textContent === 'Start demo write')!)
    await waitFor(() => expect(writeAttempts).toBe(1))
    expect(screen.getByRole('button', { name: 'Saving…' }).hasAttribute('disabled')).toBe(true)
    writeResolvers.shift()?.()
    await waitFor(() => expect(writeAttempts).toBe(2))
    writeResolvers.shift()?.()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open my library' })).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Open my library' }).hasAttribute('disabled')).toBe(false)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('does not reset while a demo write and its retry are pending, then reset wins last', async () => {
    writeAttempts = 0
    writeResolvers = []
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { status: 200 }))
    const { unmount } = render(<LibraryRuntimeProvider runtime={demo}><ConfirmDialogProvider><DeferredWrite /><DemoResetControl /></ConfirmDialogProvider></LibraryRuntimeProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    fireEvent.click([...document.querySelectorAll('button')].find(button => button.textContent === 'Start demo write')!)
    fireEvent.click(screen.getByRole('alertdialog').querySelector('button:last-child')!)
    expect(fetchMock).not.toHaveBeenCalled()
    await waitFor(() => expect(writeAttempts).toBe(1))
    writeResolvers.shift()?.()
    await waitFor(() => expect(writeAttempts).toBe(2))
    expect(fetchMock).not.toHaveBeenCalled()
    writeResolvers.shift()?.()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reset demo' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    fireEvent.click(screen.getByRole('alertdialog').querySelector('button:last-child')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledWith('/api/libraries/demo/reset', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"confirm":true}',
    })
    unmount()
  })
})
