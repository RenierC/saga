import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ItemDoc } from './facts'
import { CountValue, RatingValue, showsPage } from './values'
import { PlaytimeValue } from './play'

const mutations = vi.hoisted(() => ({ setCompletions: vi.fn(), logPlay: vi.fn(), update: vi.fn() }))
vi.mock('convex/react', () => ({
  useQuery: () => [],
  useMutation: (ref: { name?: string }) => {
    const name = String(ref)
    return name.includes('logPlay')
      ? mutations.logPlay
      : name.includes('update')
        ? mutations.update
        : mutations.setCompletions
  },
}))
vi.mock('@convex/_generated/api', () => ({
  api: {
    items: { update: 'update' },
    progress: {
      logPlay: 'logPlay',
      setCompletions: 'setCompletions',
      logCompletion: 'logCompletion',
      platforms: 'platforms',
    },
  },
}))

beforeEach(() => {
  mutations.setCompletions.mockReset().mockResolvedValue(null)
  mutations.logPlay.mockReset().mockResolvedValue(null)
  mutations.update.mockReset().mockResolvedValue(null)
})
afterEach(cleanup)

const item = (patch: object) =>
  ({ _id: 'item', category: 'movies', completions: 1, progress: { kind: 'none' }, ...patch }) as unknown as ItemDoc

it('typing a finish count and pressing Enter saves it once, even though the field then blurs', () => {
  render(<CountValue item={item({})} />)
  fireEvent.click(screen.getByTitle('Type a number'))
  const field = screen.getByRole('textbox')
  fireEvent.change(field, { target: { value: '4' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  fireEvent.blur(field)
  expect(mutations.setCompletions).toHaveBeenCalledTimes(1)
  expect(mutations.setCompletions).toHaveBeenCalledWith({ id: 'item', count: 4 })
})

it('playtime minutes carry into hours: typed 75 m saves 75, and ↑ at 59 m reads 1 h 00 m', () => {
  render(<PlaytimeValue item={item({ category: 'games', progress: { kind: 'play', playtimeMinutes: 59 } })} />)
  const hours = screen.getByLabelText('Hours')
  const minutes = screen.getByLabelText('Minutes')
  fireEvent.focus(minutes)
  fireEvent.keyDown(minutes, { key: 'ArrowUp' })
  expect(hours).toHaveValue('1')
  expect(minutes).toHaveValue('00')
  fireEvent.change(minutes, { target: { value: '75' } })
  expect(minutes).toHaveValue('75')
  fireEvent.blur(screen.getByRole('group', { name: 'Playtime' }))
  expect(mutations.logPlay).toHaveBeenCalledTimes(1)
  expect(mutations.logPlay.mock.calls[0][0]).toMatchObject({ playtimeMinutes: 135 })
})

it('the rating is a radio group with one tab stop; arrows step it, digits jump (0 is 10), Backspace clears', () => {
  render(<RatingValue item={item({ rating: 7 })} />)
  const group = screen.getByRole('radiogroup', { name: 'Rating' })
  const radios = screen.getAllByRole('radio')
  expect(radios).toHaveLength(10)
  expect(radios.filter((radio) => radio.tabIndex === 0)).toEqual([screen.getByRole('radio', { name: '7 of 10' })])
  expect(screen.getByRole('radio', { name: '7 of 10' })).toBeChecked()
  fireEvent.keyDown(group, { key: 'ArrowRight' })
  expect(mutations.update).toHaveBeenLastCalledWith({ id: 'item', change: { field: 'rating', value: 8 } })
  fireEvent.keyDown(group, { key: 'ArrowLeft' })
  expect(mutations.update).toHaveBeenLastCalledWith({ id: 'item', change: { field: 'rating', value: 6 } })
  fireEvent.keyDown(group, { key: '0' })
  expect(mutations.update).toHaveBeenLastCalledWith({ id: 'item', change: { field: 'rating', value: 10 } })
  fireEvent.keyDown(group, { key: 'Backspace' })
  expect(mutations.update).toHaveBeenLastCalledWith({ id: 'item', change: { field: 'rating', value: null } })
  fireEvent.click(screen.getByRole('radio', { name: '7 of 10' }))
  expect(mutations.update).toHaveBeenLastCalledWith({ id: 'item', change: { field: 'rating', value: null } })
})

it('a queued book shows no page control until a page is set', () => {
  const book = (status: string, page: number) =>
    item({ category: 'books', status, progress: page ? { kind: 'page', page } : { kind: 'none' } })
  expect(showsPage(book('queued', 0))).toBe(false)
  expect(showsPage(book('queued', 12))).toBe(true)
  expect(showsPage(book('active', 0))).toBe(true)
  expect(showsPage(item({ category: 'movies', status: 'active' }))).toBe(false)
})
