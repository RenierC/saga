import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Drawer } from '@/components/saga/Drawer'

afterEach(cleanup)
beforeEach(() => history.replaceState({ page: 'shelf' }, ''))

function Sheets() {
  const [outer, setOuter] = useState(false)
  const [inner, setInner] = useState(false)
  return (
    <>
      <button onClick={() => setOuter(true)}>Open outer</button>
      {outer && (
        <Drawer title="Outer" onClose={() => setOuter(false)}>
          <button onClick={() => setInner(true)}>Open inner</button>
        </Drawer>
      )}
      {inner && (
        <Drawer title="Inner" onClose={() => setInner(false)}>
          inner body
        </Drawer>
      )}
    </>
  )
}

const back = () => act(() => history.back())
const onPageEntry = () => expect(history.state).toEqual({ page: 'shelf' })

describe('Back closes overlays', () => {
  it('closes the topmost sheet first, one at a time, and the page stays', async () => {
    render(<Sheets />)
    fireEvent.click(screen.getByText('Open outer'))
    fireEvent.click(await screen.findByText('Open inner'))
    await screen.findByRole('dialog', { name: 'Inner' })

    back()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Inner' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Outer' })).toBeInTheDocument()

    back()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Outer' })).toBeNull())
    onPageEntry()
  })

  it('closing by the X leaves no stray history entry', async () => {
    render(<Sheets />)
    fireEvent.click(screen.getByText('Open outer'))
    await screen.findByRole('dialog', { name: 'Outer' })
    expect(history.state.sagaOverlay).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(onPageEntry)
  })
})
