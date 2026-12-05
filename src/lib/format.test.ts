import { describe, expect, it } from 'vitest'
import { eventParts, playtimeText } from './format'

describe('playtimeText', () => {
  it('shows whole hours and minutes, never a decimal', () => {
    expect(playtimeText(514)).toBe('8h 34m')
    expect(playtimeText(9.07 * 60)).toBe('9h 4m')
    expect(playtimeText(480)).toBe('8h')
    expect(playtimeText(34)).toBe('34m')
  })
})

describe('eventParts', () => {
  it('colors a status change by the status it moved to, in the category’s words', () => {
    const event = eventParts({ type: 'status', from: 'queued', to: 'completed' }, 'games')
    expect(event).toMatchObject({ kind: 'Status', tone: 'completed' })
    expect(event.detail.map((part) => part.text).join('')).toBe('Backlog → Completed')
  })

  it('names episodes with the season for series only', () => {
    const added = [{ from: 1, to: 3 }]
    expect(eventParts({ type: 'episodes', season: 2, added }, 'series').detail[0]?.text).toBe('S2 E1–3')
    expect(eventParts({ type: 'episodes', season: 1, added }, 'anime').detail[0]?.text).toBe('E1–3')
  })

  it('writes playtime as hours and minutes and ordinals for finishes', () => {
    expect(eventParts({ type: 'progress', playtimeMinutes: 514 }, 'games').detail[0]?.text).toBe('8h 34m')
    expect(eventParts({ type: 'completed', count: 12 }, 'movies').detail[0]?.text).toBe('12th time')
  })
})
