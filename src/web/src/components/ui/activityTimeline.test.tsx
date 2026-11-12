import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ActivityTimeline } from './activityTimeline'

const query = vi.hoisted(() => ({ current: {} as any }))
vi.mock('@/lib/queryhooks', () => ({ useActivityLog: () => query.current }))

const event = (id: string, eventType: string) => ({ id, eventType, eventTime: '2024-01-01T12:00:00Z', payload: null })
beforeEach(() => { query.current = { data: { events: [] }, isLoading: false, isError: false, refetch: vi.fn() } })

describe('item activity preview', () => {
  it('omits empty activity and previews five newest events with expansion and collapse', () => {
    const view = render(<ActivityTimeline itemId="a" />)
    expect(screen.queryByText('Recent activity')).toBeNull()
    query.current.data.events = ['started', 'rated', 'paused', 'resumed', 'completed', 'dropped'].map((type, index) => event(String(index), type))
    view.rerender(<ActivityTimeline itemId="a" />)
    expect(screen.getByText('Started')).toBeVisible()
    expect(screen.getByText('Rated')).toBeVisible()
    expect(screen.getByText('Completed')).toBeVisible()
    expect(Array.from(view.container.querySelectorAll('.cmd-activity-event'), node => node.textContent)).toEqual(['Started', 'Rated', 'Paused', 'Resumed', 'Completed'])
    expect(screen.queryByText('Dropped')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'View all' }))
    expect(screen.getByText('Dropped')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(screen.queryByText('Dropped')).toBeNull()
  })
  it('uses the filtered count for the five-entry boundary', () => {
    query.current.data.events = ['started', 'rated', 'paused', 'resumed', 'completed'].map((type, index) => event(String(index), type))
    query.current.data.events.push({ ...event('hidden', 'progressed'), payload: { category: 'anime' } })
    render(<ActivityTimeline itemId="a" suppressAnimeProgress />)
    expect(screen.getByText('Completed')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'View all' })).toBeNull()
  })
  it('omits activity when every event is filtered out', () => {
    query.current.data.events = [{ ...event('hidden', 'progressed'), payload: { category: 'anime' } }]
    const view = render(<ActivityTimeline itemId="a" suppressAnimeProgress />)
    expect(view.container).toBeEmptyDOMElement()
  })
  it('shows an actionable error instead of treating failure as empty', () => {
    query.current.isError = true
    render(<ActivityTimeline itemId="a" />)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(query.current.refetch).toHaveBeenCalledOnce()
  })
})
