import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { GameSummary } from './GameSummary'

describe('game summary rendering', () => {
  it('renders a saved summary from the game metadata object, separate from personal notes', () => {
    const metadata = { platform: 'windows, mac', description: 'Defy the god of the dead.', descriptionChecked: true }
    render(<><GameSummary details={metadata} /><p>Personal note</p><p>No notes yet</p></>)

    expect(screen.getByRole('heading', { name: 'Summary' })).toBeVisible()
    expect(screen.getByText(metadata.description)).toBeVisible()
    expect(screen.getByText('No notes yet')).toBeVisible()
  })

  it('says the summary is not available when checked metadata has no description', () => {
    render(<GameSummary details={{ platform: 'windows, mac', description: null, descriptionChecked: true }} />)

    expect(screen.getByText('Summary not available')).toBeVisible()
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/personal notes/i)).not.toBeInTheDocument()
  })

  it('does not mistake a legacy platform-only game record for a checked empty summary', () => {
    render(<GameSummary details={{ platform: 'windows, mac' }} />)

    expect(screen.queryByRole('heading', { name: 'Summary' })).not.toBeInTheDocument()
    expect(screen.queryByText('Summary not available')).not.toBeInTheDocument()
  })
})
