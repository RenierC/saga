import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ItemDoc } from './facts'
import { CountValue } from './values'
import { PlaytimeValue } from './play'

const mutations = vi.hoisted(() => ({ setCompletions: vi.fn(), logPlay: vi.fn() }))
vi.mock('convex/react', () => ({
  useQuery: () => [],
  useMutation: (ref: { name?: string }) => {
    const name = String(ref)
    return name.includes('logPlay') ? mutations.logPlay : mutations.setCompletions
  },
}))
vi.mock('@convex/_generated/api', () => ({
  api: {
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
