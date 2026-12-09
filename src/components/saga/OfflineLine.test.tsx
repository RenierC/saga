import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { OfflineLine } from './OfflineLine'

let connected = true
vi.mock('convex/react', () => ({ useConvexConnectionState: () => ({ isWebSocketConnected: connected }) }))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  connected = true
})

describe('offline line', () => {
  it('waits a few seconds without a connection, then says so, and clears on reconnect', () => {
    vi.useFakeTimers()
    connected = false
    const { rerender } = render(<OfflineLine />)
    expect(screen.queryByText(/Offline/)).toBeNull()
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(screen.getByRole('status')).toHaveTextContent('Offline. Changes wait until Saga reconnects.')
    connected = true
    rerender(<OfflineLine />)
    expect(screen.queryByText(/Offline/)).toBeNull()
  })
  it('trusts the browser when the network goes, before the socket notices', () => {
    vi.useFakeTimers()
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<OfflineLine />)
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(screen.getByText(/Offline/)).toBeInTheDocument()
    online.mockRestore()
  })
})
