import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Counts } from './ActivityPage'
import { monthGroups, titlesPerYear, totals, type Day } from './rollup'
import { PAGE, periodSummary, TitleList, type Title } from './TitleRows'

afterEach(cleanup)

const day = (key: string, touched: string[], extra: Partial<Day> = {}): Day => ({
  day: key,
  touched: touched as Day['touched'],
  episodes: 0,
  finished: 0,
  added: 0,
  ...extra,
})
const title = (name: string, records: Title['records'], category: Title['category'] = 'series') =>
  ({
    itemId: name,
    title: name,
    category,
    coverUrl: null,
    rating: null,
    recordCount: records.length,
    onlyAdded: false,
    records,
  }) as unknown as Title
const at = Date.parse('2026-12-05T12:00:00Z')

describe('the rollup', () => {
  const days = [
    day('2026-12-05', ['a', 'b'], { episodes: 3, finished: 1 }),
    day('2026-12-06', ['a'], { episodes: 1, added: 2 }),
    day('2025-03-01', ['c']),
  ]
  it('counts distinct titles, and sums the rest', () => {
    expect(totals(days)).toEqual({ titles: 3, episodes: 4, finished: 1, added: 2 })
    expect(titlesPerYear(days)).toEqual(
      new Map([
        [2026, 2],
        [2025, 1],
      ]),
    )
  })
  it('lists the months with titles, newest first', () => {
    expect(monthGroups(days).map((month) => [month.key, month.count])).toEqual([
      ['2026-12', 2],
      ['2025-03', 1],
    ])
  })
  it('puts a title known only to the month in its month, and one known only to the year after that year’s months', () => {
    const groups = monthGroups([...days, day('2025-03', ['d'], { finished: 1 }), day('2025', ['e'], { finished: 1 })])
    expect(groups.map((group) => [group.label, group.count, group.yearOnly ?? false])).toEqual([
      ['December 2026', 2, false],
      ['March 2025', 2, false],
      ['2025, month unknown', 1, true],
    ])
    expect(totals([day('2025', ['e'], { finished: 1 })]).finished).toBe(1)
  })
})

describe('counts line', () => {
  it('uses singular and leaves out zeros', () => {
    const { container } = render(<Counts counts={{ titles: 1, episodes: 1, finished: 0, added: 14 }} />)
    expect(screen.getByText(/episode$/)).toBeInTheDocument()
    expect(container.textContent).toBe('1 title · 1 episode · 14 added')
    expect(screen.queryByText(/finished/)).toBeNull()
  })
})

describe('titles', () => {
  it('summarises what happened, with status words for the filter', () => {
    const record = (change: unknown, n = 1) => ({ id: String(n), at: at - n, change })
    const t = title('Severance', [
      record({ type: 'episodes', viewing: 1, season: 2, added: [{ from: 1, to: 3 }], removed: [] }),
      record({ type: 'rating', to: 9 }, 2),
    ] as Title['records'])
    expect(periodSummary(t, 'all')).toBe('Watched S2 E1–3, rated 9')
    const queued = title(
      'Dune',
      [record({ type: 'status', from: 'active', to: 'queued' })] as Title['records'],
      'books',
    )
    expect(periodSummary(queued, 'all')).toBe('Queued')
    expect(periodSummary(queued, 'books')).toBe('Reading list')
  })

  it('says a note was removed when that is all that happened to it', () => {
    const note = (...actions: string[]) =>
      title(
        'Heat',
        actions.map((action, n) => ({
          id: String(n),
          at: at - n,
          change: { type: 'note', action },
        })) as Title['records'],
      )
    expect(periodSummary(note('removed'), 'all')).toBe('Removed the note')
    expect(periodSummary(note('removed', 'added'), 'all')).toBe('Wrote in the note')
  })

  it('shows 30 at a time', () => {
    const many = Array.from({ length: PAGE + 5 }, (_, i) =>
      title(`Title ${i}`, [{ id: String(i), at, change: { type: 'rating', to: 5 } }] as Title['records']),
    )
    render(
      <MemoryRouter>
        <TitleList titles={many} words="all" />
      </MemoryRouter>,
    )
    expect(screen.getAllByRole('listitem')).toHaveLength(PAGE)
    fireEvent.click(screen.getByRole('button', { name: 'Show 5 more of 35' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(PAGE + 5)
  })
})
