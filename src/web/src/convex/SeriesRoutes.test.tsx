import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SeriesEntryDialog, SeriesTracking } from './SeriesRoutes'

const mocks = vi.hoisted(() => ({ useQuery: vi.fn(), useAction: vi.fn(), useMutation: vi.fn(), search: vi.fn(), guide: vi.fn(), enrich: vi.fn(), command: vi.fn(), create: vi.fn(), tracking: undefined as unknown, local: [] as Array<{_id:string;title:string;year:number|null;status:string}>, matches: [] as Array<{id:string;itemId:string}> }))
vi.mock('convex/react', () => ({ useQuery: mocks.useQuery, useAction: mocks.useAction, useMutation: mocks.useMutation }))

const base = { open: true, onClose: vi.fn(), onManualEntry: vi.fn(), onCreated: vi.fn() }
beforeEach(() => {
  vi.clearAllMocks(); mocks.local=[]; mocks.matches=[]; mocks.tracking=undefined; mocks.search.mockResolvedValue([]); mocks.guide.mockResolvedValue({seasons:[],episodes:[]});mocks.enrich.mockResolvedValue(null);mocks.command.mockResolvedValue({revision:1,replayed:false});mocks.create.mockResolvedValue({id:'series-new'})
  mocks.useQuery.mockImplementation((_ref: unknown, args: {text?:string;ids?:string[];browseSeason?:number}|'skip') => args==='skip'?[]:args.text?mocks.local:args.ids?mocks.matches:args.browseSeason?mocks.tracking:[])
  mocks.useAction.mockReturnValue(mocks.search); mocks.useMutation.mockReturnValue(mocks.create)
})

describe('SeriesEntryDialog', () => {
  it('opens an exact active-library match without searching or writing', () => {
    mocks.local=[{_id:'series-existing',title:'Local Show',year:2020,status:'in_progress'}]
    render(<SeriesEntryDialog {...base} mode="find" />)
    fireEvent.change(screen.getByLabelText('Find a title in your library'),{target:{value:'Local'}})
    fireEvent.click(screen.getByText('Local Show'))
    expect(base.onCreated).toHaveBeenCalledWith('series-existing'); expect(mocks.search).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled()
  })
  it('preserves selected provider identity and converges to an existing exact match', async () => {
    const row={id:'tvmaze-42',title:'Different Show',year:2018,canonicalUrl:'https://www.tvmaze.com/shows/42',posterUrl:'https://img.test/poster',details:{network:'N',description:'Provider synopsis'}}
    mocks.search.mockResolvedValue([row]); mocks.matches=[{id:'tvmaze-42',itemId:'series-existing'}]
    render(<SeriesEntryDialog {...base} mode="provider" />)
    fireEvent.change(screen.getByLabelText('Search TVmaze',{selector:'input'}),{target:{value:'Different'}})
    fireEvent.click(screen.getByRole('button',{name:'Search'})); await screen.findByText('Different Show')
    fireEvent.click(screen.getByText('Different Show'))
    expect(base.onCreated).toHaveBeenCalledWith('series-existing'); expect(mocks.create).not.toHaveBeenCalled()
  })
  it('preserves the selected source and retries the exact create intent', async () => {
    const row={id:'tvmaze-92',title:'Selected Show',year:2007,canonicalUrl:'https://www.tvmaze.com/shows/92',posterUrl:'https://img.test/92',details:{network:'Example',description:'Provider text'}}
    mocks.search.mockResolvedValue([row]); mocks.create.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({id:'series-new'})
    render(<SeriesEntryDialog {...base} mode="provider" />)
    fireEvent.change(screen.getByLabelText('Search TVmaze',{selector:'input'}),{target:{value:'Selected'}});fireEvent.click(screen.getByRole('button',{name:'Search'}));await screen.findByText('Selected Show')
    fireEvent.click(screen.getByText('Selected Show'));await screen.findByText('Could not add the selected series. Retry the same selection or enter it manually.')
    fireEvent.click(screen.getByText('Selected Show'))
    await waitFor(()=>expect(mocks.create).toHaveBeenCalledTimes(2))
    const first=mocks.create.mock.calls[0][0];const second=mocks.create.mock.calls[1][0]
    expect(first).toEqual(expect.objectContaining({title:row.title,year:row.year,provider:{id:row.id,canonicalUrl:row.canonicalUrl,posterUrl:row.posterUrl,details:row.details}}))
    expect(second.intentId).toBe(first.intentId);expect(base.onCreated).toHaveBeenCalledWith('series-new')
  })
  it('keeps manual entry available and sends personal note separately', async () => {
    render(<SeriesEntryDialog {...base} mode="manual" />)
    fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Manual series'}})
    fireEvent.change(screen.getByLabelText('Personal note'),{target:{value:'Private note'}})
    fireEvent.click(screen.getByRole('button',{name:'Add series'}))
    await waitFor(()=>expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({title:'Manual series',note:'Private note',status:'watchlist'})))
  })
  it('does not navigate after an entry dialog is no longer mounted', async () => {
    let complete!: (value: { id: string }) => void
    mocks.create.mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
    const view = render(<SeriesEntryDialog {...base} mode="manual" />)
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Pending Series' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add series' }))
    expect(mocks.create).toHaveBeenCalledOnce()
    view.unmount()
    complete({ id: 'late-id' })
    await Promise.resolve()
    expect(base.onCreated).not.toHaveBeenCalled()
  })
  it('ignores a late provider response after the query changes', async () => {
    let resolve!: (rows: unknown[])=>void
    mocks.search.mockReturnValue(new Promise(done=>{resolve=done}))
    render(<SeriesEntryDialog {...base} mode="provider" />)
    const query=screen.getByLabelText('Search TVmaze',{selector:'input'})
    fireEvent.change(query,{target:{value:'Old query'}});fireEvent.click(screen.getByRole('button',{name:'Search'}));fireEvent.change(query,{target:{value:'New query'}})
    resolve([{id:'old',title:'Stale result',year:null,canonicalUrl:'https://tvmaze.com/old',details:{}}])
    await waitFor(()=>expect(screen.queryByText('Stale result')).not.toBeInTheDocument())
  })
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
