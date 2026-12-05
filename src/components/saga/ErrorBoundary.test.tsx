import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'

test('a failure offers a retry that remounts its child', () => {
  let failed = true
  function Query() {
    if (failed) throw new Error('injected query failure')
    return <div>Library loaded</div>
  }
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    render(
      <ErrorBoundary message="Couldn’t load your library.">
        <Query />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load your library')
    failed = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByText('Library loaded')).toBeInTheDocument()
  } finally {
    consoleError.mockRestore()
  }
})
