import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { startBackend } from '@/test/backend'
import { PastDateDrawer } from './PastDateDrawer'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function drawerFor(category: 'games' | 'movies') {
  const t = startBackend()
  await t.mutation(api.settings.captureTimeZone, { timeZone: 'UTC' })
  const { id } = await t.mutation(api.items.create, { category, title: 'Hades' })
  const onClose = vi.fn()
  render(<PastDateDrawer item={{ _id: id, category }} onClose={onClose} />)
  return { t, id, onClose }
}
/** The starts and finishes in the item's History: which, how precisely known, and the day they sit on. */
async function loggedDates(t: ReturnType<typeof startBackend>, itemId: Id<'items'>) {
  const { page } = await t.query(api.activity.history, { itemId, paginationOpts: { numItems: 20, cursor: null } })
  return page.flatMap(({ change, precision = 'day', at }) => {
    const day = new Date(at).toISOString().slice(0, 10)
    if (change.type === 'completed') return [{ logged: 'finish', known: precision, day }]
    if (change.type === 'started' || (change.type === 'status' && change.to === 'active'))
      return [{ logged: 'start', known: precision, day }]
    return []
  })
}
const choose = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const typeYear = (year: string) => fireEvent.change(screen.getByLabelText('Year'), { target: { value: year } })
const log = () => fireEvent.click(screen.getByRole('button', { name: 'Log' }))

describe('Log a past date', () => {
  it('logs a finish known to the day, in the category’s own word, and closes', async () => {
    const { t, id, onClose } = await drawerFor('games')
    expect(screen.getByRole('radio', { name: 'Finished' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2019-05-04' } })
    log()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(await loggedDates(t, id)).toEqual([{ logged: 'finish', known: 'day', day: '2019-05-04' }])
  })

  it('logs a finish known to the month', async () => {
    const { t, id, onClose } = await drawerFor('movies')
    expect(screen.getByRole('radio', { name: 'Watched' })).toHaveAttribute('aria-checked', 'true')
    choose('Month')
    typeYear('2019')
    choose('May')
    log()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const [finish] = await loggedDates(t, id)
    expect(finish).toMatchObject({ logged: 'finish', known: 'month' })
    expect(finish?.day).toMatch(/^2019-05/)
  })

  it('logs a start known only to the year', async () => {
    const { t, id, onClose } = await drawerFor('games')
    choose('Started')
    choose('Year')
    typeYear('2019')
    log()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const [start] = await loggedDates(t, id)
    expect(start).toMatchObject({ logged: 'start', known: 'year' })
    expect(start?.day).toMatch(/^2019-/)
  })

  it.each([
    ['in the future', '2027', 'That date is in the future'],
    ['before 1900', '1850', 'Dates start in 1900'],
    ['not a whole year', '19', 'A date is YYYY-MM-DD, YYYY-MM or YYYY, like 2019-05-04, 2019-05 or 2019'],
  ])('says what is wrong with a year %s, and logs nothing', async (_, year, message) => {
    const { t, id, onClose } = await drawerFor('games')
    choose('Year')
    typeYear(year)
    log()
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(onClose).not.toHaveBeenCalled()
    expect(await loggedDates(t, id)).toEqual([])
  })

  it('says a day after today is in the future', async () => {
    const { t, id } = await drawerFor('games')
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-11' } })
    log()
    expect(await screen.findByRole('alert')).toHaveTextContent('That date is in the future')
    expect(await loggedDates(t, id)).toEqual([])
  })

  it('cannot log without a year', async () => {
    await drawerFor('games')
    choose('Year')
    typeYear('')
    expect(screen.getByRole('button', { name: 'Log' })).toBeDisabled()
  })
})
