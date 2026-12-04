import { describe, expect, it } from 'vitest'
import { queueName, statusWord } from './status'

describe('statusWord', () => {
  it('names the queue and the started state per category', () => {
    expect(statusWord('queued', 'movies')).toBe('Watchlist')
    expect(statusWord('queued', 'books')).toBe('Reading list')
    expect(statusWord('queued', 'games')).toBe('Backlog')
    expect(statusWord('active', 'anime')).toBe('Watching')
    expect(statusWord('active', 'books')).toBe('Reading')
    expect(statusWord('active', 'games')).toBe('Playing')
    expect(queueName('series')).toBe('Watchlist')
  })

  it('uses plain words across categories and for the shared states', () => {
    expect(statusWord('queued', 'all')).toBe('Queued')
    expect(statusWord('active', 'all')).toBe('Active')
    expect(statusWord('completed', 'games')).toBe('Completed')
    expect(statusWord('dropped', 'all')).toBe('Dropped')
  })
})
