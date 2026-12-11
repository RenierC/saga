import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useQuery } from 'convex/react'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { startBackend } from '@/test/backend'
import type { ItemDoc } from './facts'
import { CountValue, RatingValue } from './values'
import { PlaytimeValue } from './play'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)
afterEach(cleanup)

/** Renders a value on the stored item, as the item page does: a save shows once it is stored. */
async function valueOf(
  Value: (props: { item: ItemDoc }) => React.ReactNode,
  item: { category: 'movies' | 'games'; status?: 'completed' },
) {
  const t = startBackend()
  const { id } = await t.mutation(api.items.create, { title: 'A title', ...item })
  function Live({ id }: { id: Id<'items'> }) {
    const stored = useQuery(api.items.get, { id })
    return stored ? <Value item={stored} /> : null
  }
  render(<Live id={id} />)
  return { t, stored: async () => (await t.query(api.items.get, { id }))! }
}

it('typing a finish count and pressing Enter saves it and closes the field, though the field then blurs', async () => {
  const { stored } = await valueOf(CountValue, { category: 'movies', status: 'completed' })
  fireEvent.click(await screen.findByTitle('Type a number'))
  const field = screen.getByRole('textbox')
  fireEvent.change(field, { target: { value: '4' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  fireEvent.blur(field)
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  await waitFor(async () => expect((await stored()).completions).toBe(4))
  expect(await screen.findByTitle('Type a number')).toHaveTextContent('4')
})

it('playtime minutes carry into hours: typed 75 m saves 75, and ↑ at 59 m reads 1 h 00 m', async () => {
  const { t, stored } = await valueOf(PlaytimeValue, { category: 'games' })
  const item = await stored()
  await t.mutation(api.progress.logPlay, { id: item._id, playtimeMinutes: 59, playedOn: null })
  const hours = await screen.findByLabelText('Hours')
  const minutes = screen.getByLabelText('Minutes')
  await waitFor(() => expect(minutes).toHaveValue('59'))
  fireEvent.focus(minutes)
  fireEvent.keyDown(minutes, { key: 'ArrowUp' })
  expect(hours).toHaveValue('1')
  expect(minutes).toHaveValue('00')
  fireEvent.change(minutes, { target: { value: '75' } })
  expect(minutes).toHaveValue('75')
  fireEvent.blur(screen.getByRole('group', { name: 'Playtime' }))
  await waitFor(async () => expect((await stored()).progress).toMatchObject({ playtimeMinutes: 135 }))
})

it('the rating is a radio group with one tab stop; arrows step it, digits jump (0 is 10), Backspace clears', async () => {
  const { t, stored } = await valueOf(RatingValue, { category: 'movies' })
  await t.mutation(api.items.update, { id: (await stored())._id, change: { field: 'rating', value: 7 } })
  const radio = (name: string) => screen.getByRole('radio', { name })
  await waitFor(() => expect(radio('7 of 10')).toBeChecked())
  const group = screen.getByRole('radiogroup', { name: 'Rating' })
  const radios = screen.getAllByRole('radio')
  expect(radios).toHaveLength(10)
  expect(radios.filter((radio) => radio.tabIndex === 0)).toEqual([radio('7 of 10')])

  const press = async (key: string, rating: number | null) => {
    fireEvent.keyDown(group, { key })
    await waitFor(async () => expect((await stored()).rating).toBe(rating))
    if (rating === null) await waitFor(() => expect(screen.queryByRole('radio', { checked: true })).toBeNull())
    else await waitFor(() => expect(radio(`${rating} of 10`)).toBeChecked())
  }
  await press('ArrowRight', 8)
  await press('ArrowLeft', 7)
  await press('0', 10)
  await press('Backspace', null)
  fireEvent.click(radio('7 of 10'))
  await waitFor(() => expect(radio('7 of 10')).toBeChecked())
  // Clicking the rating it has clears it.
  fireEvent.click(radio('7 of 10'))
  await waitFor(async () => expect((await stored()).rating).toBeNull())
})
