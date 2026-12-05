import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ActivityOverview, type ActivityFilters, type Genres, type Overview } from './ActivityPage'

const filters: ActivityFilters = { mode: 'month', dateKey: '2026-12-01', category: 'all' }
const title = (
  category: Overview['journal'][number]['category'],
  name: string,
  change: Overview['journal'][number]['records'][number]['change'],
) =>
  ({
    itemId: name,
    title: name,
    category,
    coverUrl: null,
    rating: null,
    recordCount: 1,
    latestAt: Date.parse('2026-12-05T12:00:00Z'),
    onlyAdded: false,
    records: [{ id: `${name}-1`, at: Date.parse('2026-12-05T12:00:00Z'), change }],
  }) as unknown as Overview['journal'][number]
const overview = (
  totals: Overview['totals'],
  journal: Overview['journal'] = [],
  additions: Overview['additions'] = [],
): Overview => ({ totals, truncated: false, journal, additions })
const noGenres: Genres = { eligibleTitleCount: 0, missingGenreTitleCount: 0, genres: [] }

afterEach(cleanup)
const show = (
  data: Overview | undefined,
  genres: Genres | undefined = noGenres,
  onFilters: (change: Partial<ActivityFilters>) => void = () => {},
) =>
  render(
    <MemoryRouter>
      <ActivityOverview filters={filters} onFilters={onFilters} overview={data} genres={genres} />
    </MemoryRouter>,
  )

describe('Activity page', () => {
  it('writes counts with the right plural', () => {
    show(overview({ episodes: 1, completions: 2, progress: 1, additions: 1 }))
    expect(screen.getByText(/episode watched/)).toBeInTheDocument()
    expect(screen.getByText(/completions logged/)).toBeInTheDocument()
    expect(screen.getByText(/progress update$/)).toBeInTheDocument()
    expect(screen.getByText(/title added/)).toBeInTheDocument()
    cleanup()
    show(overview({ episodes: 2, completions: 1, progress: 0, additions: 0 }))
    expect(screen.getByText(/episodes watched/)).toBeInTheDocument()
    expect(screen.getByText(/completion logged/)).toBeInTheDocument()
  })

  it('lists titles from every category, and a title opens to its dated records', () => {
    show(
      overview({ episodes: 0, completions: 1, progress: 0, additions: 0 }, [
        title('movies', 'Arrival', { type: 'completed', count: 1 }),
        title('games', 'Hades', { type: 'progress', playtimeMinutes: 720 }),
      ]),
    )
    expect(screen.getByText('Arrival')).toBeInTheDocument()
    expect(screen.getByText('Hades')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'View title' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show records for Arrival' }))
    expect(screen.getByRole('link', { name: 'View title' })).toHaveAttribute('href', '/movies/Arrival')
  })

  it('reports the chosen category and an empty period', () => {
    const changes: Partial<ActivityFilters>[] = []
    show(overview({ episodes: 0, completions: 0, progress: 0, additions: 0 }), noGenres, (change) => {
      changes.push(change)
    })
    expect(screen.getByText(/No records for these filters/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Movies' }))
    expect(changes).toEqual([{ category: 'movies' }])
  })

  it('waits for the data before showing totals', () => {
    show(undefined, undefined)
    expect(screen.queryByText(/episodes? watched/)).toBeNull()
  })
})
