import { beforeAll, describe, expect, test } from 'bun:test'

// Keep this contract test safe when invoked directly (`bun test <file>`),
// rather than relying on the package script's environment prefix.
Bun.env.SAGA_DB_PATH ??= ':memory:'

const { ensureDatabaseReady } = await import('../db')
const { app } = await import('./app')
const { activityLogRepository } = await import('./repositories/activityLogRepository')

async function createItem(category: string, title: string) {
  const response = await app.request('/api/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category, title }),
  })
  expect(response.status).toBe(201)
  return (await response.json()).item as { id: string }
}

describe('activity log filtering and grouping contract', () => {
  beforeAll(() => ensureDatabaseReady())

  test('filters plain activity events by joined item category', async () => {
    const book = await createItem('books', 'Activity filter book')
    const movie = await createItem('movies', 'Activity filter movie')
    await activityLogRepository.logEvent({
      itemId: book.id,
      eventType: 'rated',
      payload: { rating: 8, category: 'books' } as never,
      eventTime: '2099-02-10T12:00:00.000Z',
    })
    await activityLogRepository.logEvent({
      itemId: movie.id,
      eventType: 'rated',
      payload: { rating: 7, category: 'movies' } as never,
      eventTime: '2099-02-10T13:00:00.000Z',
    })

    const response = await app.request('/api/activity-log?category=books&from=2099-02-10&to=2099-02-10')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.events).toHaveLength(1)
    expect(body.events[0].itemId).toBe(book.id)
    expect(body.summary.byCategory).toEqual({ books: 1 })
  })

  test('aggregates events into their actual UTC week and month buckets', async () => {
    const book = await createItem('books', 'Activity grouping book')
    await activityLogRepository.logEvent({
      itemId: book.id,
      eventType: 'progressed',
      payload: { category: 'books', chapter: 1 } as never,
      eventTime: '2099-03-04T23:00:00.000Z',
    })
    await activityLogRepository.logEvent({
      itemId: book.id,
      eventType: 'progressed',
      payload: { category: 'books', chapter: 2 } as never,
      eventTime: '2099-03-06T01:00:00.000Z',
    })

    const week = await app.request('/api/activity-log?group=week&from=2099-03-01&to=2099-03-08')
    const weekBody = await week.json()
    expect(weekBody.entries.find((entry: { date: string }) => entry.date === '2099-03-02')?.count).toBe(2)

    const month = await app.request('/api/activity-log?group=month&from=2099-03-01&to=2099-03-31')
    const monthBody = await month.json()
    expect(monthBody.entries.find((entry: { date: string }) => entry.date === '2099-03-01')?.count).toBe(2)
  })

  test('fills week and month buckets using the requested UTC date range', async () => {
    const week = await app.request('/api/activity-log?group=week&from=2099-03-07&to=2099-03-08')
    const weekBody = await week.json()
    expect(weekBody.entries.map((entry: { date: string }) => entry.date)).toEqual(['2099-03-02'])

    const month = await app.request('/api/activity-log?group=month&from=2099-03-31&to=2099-04-01')
    const monthBody = await month.json()
    expect(monthBody.entries.map((entry: { date: string }) => entry.date)).toEqual(['2099-03-01', '2099-04-01'])
  })
})
