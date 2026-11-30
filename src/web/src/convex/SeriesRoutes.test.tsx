import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SeriesTracking } from './SeriesRoutes'

const mocks = vi.hoisted(() => ({ useQuery: vi.fn(), useAction: vi.fn(), useMutation: vi.fn(), search: vi.fn(), guide: vi.fn(), enrich: vi.fn(), command: vi.fn(), create: vi.fn(), tracking: undefined as unknown, local: [] as Array<{_id:string;title:string;year:number|null;status:string}>, matches: [] as Array<{id:string;itemId:string}> }))
vi.mock('convex/react', () => ({ useQuery: mocks.useQuery, useAction: mocks.useAction, useMutation: mocks.useMutation }))

beforeEach(() => {
  vi.clearAllMocks(); mocks.local=[]; mocks.matches=[]; mocks.tracking=undefined; mocks.search.mockResolvedValue([]); mocks.guide.mockResolvedValue({seasons:[],episodes:[]});mocks.enrich.mockResolvedValue(null);mocks.command.mockResolvedValue({revision:1,replayed:false});mocks.create.mockResolvedValue({id:'series-new'})
  mocks.useQuery.mockImplementation((_ref: unknown, args: {text?:string;ids?:string[];browseSeason?:number}|'skip') => args==='skip'?[]:args.text?mocks.local:args.ids?mocks.matches:args.browseSeason?mocks.tracking:[])
  mocks.useAction.mockReturnValue(mocks.search); mocks.useMutation.mockReturnValue(mocks.create)
})

describe('SeriesTracking', () => {
  it('can activate a later season as the first tracking write', () => {
    const series = { _id: 'series-id', source: null, details: { totalSeasons: 2 } } as never
    mocks.tracking = { tracked: false, revision: 0, activeRun: null, actions: [], browsedMarks: [], completionCount: 0 }
    render(<SeriesTracking series={series} />)
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }))
    fireEvent.click(screen.getByRole('button', { name: 'S2' }))
    expect(screen.getByRole('button', { name: 'Activate S2' })).toBeEnabled()
    expect(mocks.command).not.toHaveBeenCalled()
  })

  it('keeps an explicitly browsed season when its query returns', async () => {
    const series = { _id: 'series-id', source: null, details: { totalSeasons: 2 } } as never
    const projection = { tracked: true, revision: 2, activeRun: { id: 'run', activeSeasonKey: 's:2' }, actions: [], browsedMarks: [] }
    mocks.tracking = projection
    const { rerender } = render(<SeriesTracking series={series} />)
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }))
    fireEvent.click(screen.getByRole('button', { name: 'S1' }))
    mocks.tracking = undefined
    rerender(<SeriesTracking series={series} />)
    mocks.tracking = { ...projection, browsedMarks: [{ from: 1, to: 2 }] }
    rerender(<SeriesTracking series={series} />)
    expect(await screen.findByRole('button', { name: 'Activate S1' })).toBeEnabled()
    expect(mocks.command).not.toHaveBeenCalled()
  })

  it('loads the guide with the selected TVmaze ID via an action and survives loading state', async () => {
    const series = { _id: 'series-id', source: { provider: 'tvmaze', id: '42', canonicalUrl: 'https://www.tvmaze.com/shows/42/example' }, details: {} } as never
    mocks.guide.mockReturnValue(new Promise(() => {}))
    mocks.useAction.mockReturnValueOnce(mocks.guide).mockReturnValueOnce(mocks.enrich)
    render(<SeriesTracking series={series} />)
    expect(screen.getByText('Loading progress…')).toBeInTheDocument()
    expect(mocks.guide).toHaveBeenCalledWith({ id: '42' })
    expect(mocks.useQuery.mock.calls.every(([,args]) => JSON.stringify(args)!==JSON.stringify({id:'42'}))).toBe(true)
  })
})
