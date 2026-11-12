import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnimeProgressField, SeriesProgressField } from './ProgressFields'
import { createLibraryRuntime, LibraryRuntimeProvider } from '@/lib/libraryRuntime'
import { StatusPopover } from './StatusPopover'

function projection(revision: number, episodes: number[] = [], activeSeason = 1) {
  let frontier = 0
  while (episodes.includes(frontier + 1)) frontier += 1
  return {
    tracked: true, category: 'series', revision,
    activeRun: { id: 'run-1', sequence: 1, startedAt: 'now', activeSeasonKey: `s:${activeSeason}` },
    runs: [], marks: episodes.map(episodeNumber => ({ runId: 'run-1', seasonKey: 's:1', episodeNumber })),
    watchedCount: episodes.length, frontier,
    legacyPosition: null, completionCount: 0, explicitCompletionCount: 0, actions: [],
  }
}

function json(body: unknown) { return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }) }

afterEach(() => vi.unstubAllGlobals())

it('shows the selected status icon and retains menu labels and selection', async () => {
  const select = vi.fn()
  render(<StatusPopover value="in_progress" onSelect={select} />)
  const trigger = screen.getByRole('button', { name: 'Active' })
  expect(trigger.querySelector('svg.lucide-circle')).toHaveAttribute('fill', 'currentColor')
  fireEvent.click(trigger)
  expect((await screen.findByRole('button', { name: 'Watchlist' })).querySelector('svg.lucide-circle')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Completed' }).querySelector('svg.lucide-check')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Paused' }).querySelector('svg.lucide-pause')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Dropped' }))
  expect(select).toHaveBeenCalledWith('dropped')
})

describe('compact tracked series +1 intent', () => {
  it('queues two distinct first clicks without writing on read', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const posts: any[] = []
    let release!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body) return Promise.resolve(json({ ...projection(0), tracked: false, activeRun: null }))
      const body = JSON.parse(String(init.body)); posts.push(body)
      if (posts.length === 1) return new Promise<Response>(resolve => { release = resolve })
      return Promise.resolve(json({ projection: projection(2, [1, 2]), action: { actionId: body.actionId }, replayed: false }))
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="first-clicks" details={{ totalSeasons: 1, totalEpisodes: 2 }} /></LibraryRuntimeProvider>)
    const plus = await screen.findByRole('button', { name: 'Mark episode 1 watched' })
    expect(posts).toHaveLength(0)
    fireEvent.click(plus)
    await waitFor(() => expect(posts).toHaveLength(1))
    fireEvent.click(plus)
    await act(async () => release(json({ projection: projection(1, [1]), action: { actionId: posts[0].actionId }, replayed: false })))
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts.map(p => p.expectedRevision)).toEqual([0, 1])
    expect(posts[0].actionId).not.toBe(posts[1].actionId)
  })
  it('uses selected-provider season orders for the active season, never the partial guide', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); requests.push(url)
      if (url.endsWith('/seasons')) return json({ seasons: [{ season: 1, episodeOrder: 12 }, { season: 2, episodeOrder: 8 }] })
      if (url.endsWith('/episodes')) return json({ episodes: [{ id: 1, name: 'Partial', season: 1, number: 1 }] })
      if (!init?.body) return json(projection(0))
      const body = JSON.parse(String(init.body))
      return json({ projection: projection(1, [], body.season), action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="seasons" details={{ totalSeasons: 2, totalEpisodes: 99 }} externalIds={[{ source: 'tvmaze', externalId: '42' }]} /></LibraryRuntimeProvider>)
    await screen.findByText('S1 · Episode 0 of 12')
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }))
    fireEvent.click(screen.getByRole('button', { name: 'S2' }))
    expect(screen.getByText('S1 · Episode 0 of 12')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Activate S2' }))
    await screen.findByText('S2 · Episode 0 of 8')
    expect(requests.some(url => url.includes('/tvmaze/shows/42/seasons'))).toBe(true)
  })

  it('leaves the denominator unknown when selected season metadata is unavailable', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/seasons')) return json({ seasons: [{ season: 1, episodeOrder: null }] })
      if (url.endsWith('/episodes')) return json({ episodes: [{ id: 1, name: 'Partial', season: 1, number: 1 }] })
      return json(projection(0))
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="unknown-season" details={{ totalSeasons: 1, totalEpisodes: 24 }} externalIds={[{ source: 'tvmaze', externalId: '42' }]} /></LibraryRuntimeProvider>)
    await screen.findByText('S1 · Episode 0')
    await waitFor(() => expect(screen.queryByRole('progressbar', { name: 'Episodes watched' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Mark episode 1 watched' })).toBeEnabled()
  })
  it.each([['unknown total', {}], ['trusted total', { totalSeasons: 1, totalEpisodes: 2 }]])('resolves two rapid deliberate clicks with %s against the latest queued projection', async (_label, details) => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const requests: Array<{ method: string; body?: any }> = []
    const resolvedEpisodes: number[] = []
    let releaseFirst!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      requests.push({ method, body })
      if (method === 'GET') return Promise.resolve(json(projection(0)))
      if (requests.filter(request => request.method === 'POST').length === 1) { resolvedEpisodes.push(1); return new Promise<Response>(resolve => { releaseFirst = resolve }) }
      resolvedEpisodes.push(2)
      return Promise.resolve(json({ projection: projection(body.expectedRevision + 1, [1, 2]), action: { actionId: body.actionId }, replayed: false }))
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="series-rapid" details={details} /></LibraryRuntimeProvider>)
    const plusOne = await screen.findByRole('button', { name: 'Mark episode 1 watched' })
    fireEvent.click(plusOne)
    await waitFor(() => expect(requests.filter(request => request.method === 'POST')).toHaveLength(1))
    fireEvent.click(plusOne)
    await act(async () => { releaseFirst(json({ projection: projection(1, [1]), action: { actionId: requests[1]!.body.actionId }, replayed: false })) })
    await waitFor(() => expect(requests.filter(request => request.method === 'POST')).toHaveLength(2))
    expect(requests.filter(request => request.method === 'POST').map(request => request.body.type)).toEqual(['mark_next', 'mark_next'])
    expect(resolvedEpisodes).toEqual([1, 2])
    expect(new Set(requests.filter(request => request.method === 'POST').map(request => request.body.actionId)).size).toBe(2)
    expect(requests.filter(request => request.method === 'POST').map(request => request.body.expectedRevision)).toEqual([0, 1])
  })

  it('does not queue past a trusted total while the last mark is delayed', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const posts: any[] = []
    let release!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body) return Promise.resolve(json(projection(0, [1, 2, 3, 4, 5, 6, 7, 8, 9])))
      const body = JSON.parse(String(init.body)); posts.push(body)
      if (posts.length === 1) return new Promise<Response>(resolve => { release = resolve })
      return Promise.resolve(json({ projection: projection(2, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), action: { actionId: body.actionId }, replayed: false }))
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="boundary" details={{ totalSeasons: 1, totalEpisodes: 10 }} /></LibraryRuntimeProvider>)
    const button = await screen.findByRole('button', { name: 'Mark episode 10 watched' })
    fireEvent.click(button)
    await waitFor(() => expect(posts).toHaveLength(1))
    fireEvent.click(button)
    await act(async () => { release(json({ projection: projection(1, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), action: { actionId: posts[0].actionId }, replayed: false })) })
    await waitFor(() => expect(screen.getByText('S1 · Episode 10 of 10')).toBeInTheDocument())
    expect(posts.map(body => body.type)).toEqual(['mark_next'])
  })

  it('reserves sparse remaining capacity and retries a failed intent with its original ID', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const posts: any[] = []
    const initial = projection(0, [1, 2, 4, 5])
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body) return json(initial)
      const body = JSON.parse(String(init.body)); posts.push(body)
      if (posts.length === 1) return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json' } })
      return json({ projection: projection(1, [1, 2, 3, 4, 5]), action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="sparse-boundary" details={{ totalSeasons: 1, totalEpisodes: 5 }} /></LibraryRuntimeProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark episode 3 watched' }))
    const retry = await screen.findByRole('button', { name: /Retry / })
    expect(screen.getByRole('button', { name: 'Mark episode 3 watched' })).toBeDisabled()
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByText('S1 · Episode 5 of 5')).toBeInTheDocument())
    expect(posts.map(body => body.type)).toEqual(['mark_next', 'mark_next'])
    expect(posts[1].actionId).toBe(posts[0].actionId)
  })

  it('checks an old failed intent against the new run before retrying it', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const posts: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body) return json(projection(0))
      const body = JSON.parse(String(init.body)); posts.push(body)
      if (posts.length === 1) return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json' } })
      if (body.type === 'start_new_run') return json({ projection: { ...projection(1), activeRun: { ...projection(1).activeRun, id: 'run-2' } }, action: { actionId: body.actionId }, replayed: false })
      return json({ projection: { ...projection(2, [1]), activeRun: { ...projection(2).activeRun, id: 'run-2' } }, action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="new-run-boundary" details={{ totalSeasons: 1, totalEpisodes: 1 }} /></LibraryRuntimeProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark episode 1 watched' }))
    await screen.findByRole('button', { name: /Retry / })
    fireEvent.click(screen.getByRole('button', { name: 'New viewing' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mark episode 1 watched' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Mark episode 1 watched' }))
    await waitFor(() => expect(screen.getByText('S1 · Episode 1 of 1')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: `Retry ${posts[0].actionId}` }))
    await screen.findByText('The episode total has been reached. Retry after changing progress if needed.')
    expect(posts.map(body => body.type)).toEqual(['mark_next', 'start_new_run', 'mark_next'])
    expect(screen.getByRole('button', { name: `Retry ${posts[0].actionId}` })).toBeInTheDocument()
  })

  it('keeps inactive-season unmark browse-only and permits it after explicit activation', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const requests: Array<{ method: string; body?: any }> = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      requests.push({ method, body })
      if (method === 'GET') return json({ ...projection(1), marks: [{ runId: 'run-1', seasonKey: 's:2', episodeNumber: 5 }], watchedCount: 1 })
      const nextSeason = body.type === 'activate_season' ? 2 : 2
      const marks = body.type === 'unmark' ? [] : [{ runId: 'run-1', seasonKey: 's:2', episodeNumber: 5 }]
      return json({ projection: { ...projection(body.expectedRevision + 1, [], nextSeason), marks, watchedCount: marks.length }, action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="series-browse" details={{ totalSeasons: 2 }} /></LibraryRuntimeProvider>)
    await screen.findByRole('button', { name: 'Mark episode 1 watched' })
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'S2' }))
    fireEvent.change(screen.getByLabelText('Episode'), { target: { value: '5' } })
    const inactiveUnmark = screen.getByRole('button', { name: 'Unmark' })
    expect(inactiveUnmark).toBeDisabled()
    fireEvent.click(inactiveUnmark)
    expect(requests.filter(request => request.method === 'POST')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Activate S2' }))
    await waitFor(() => expect(requests.filter(request => request.method === 'POST').map(request => request.body.type)).toEqual(['activate_season']))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unmark' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Unmark' }))
    await waitFor(() => expect(requests.filter(request => request.method === 'POST').map(request => request.body.type)).toEqual(['activate_season', 'unmark']))
  })

  it('retains an uncertain action identity when later queued work succeeds, then retries that identity', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const requests: Array<{ method: string; body?: any }> = []
    let posts = 0
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      requests.push({ method, body })
      if (method === 'GET') return json(projection(posts > 0 ? 1 : 0, posts > 0 ? [1] : []))
      posts += 1
      if (posts === 1) return new Response(JSON.stringify({ error: 'response lost after commit' }), { status: 503, headers: { 'content-type': 'application/json' } })
      return json({ projection: projection(posts === 2 ? 2 : 2, [1, 2]), action: { actionId: body.actionId }, replayed: posts > 2 })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="series-uncertain" details={{}} /></LibraryRuntimeProvider>)
    const plusOne = await screen.findByRole('button', { name: 'Mark episode 1 watched' })
    fireEvent.click(plusOne)
    fireEvent.click(plusOne)
    await screen.findByRole('button', { name: /Retry / })
    const firstActionId = requests.find(request => request.method === 'POST')!.body.actionId
    await waitFor(() => expect(requests.filter(request => request.method === 'POST')).toHaveLength(2))
    expect(requests.filter(request => request.method === 'POST').map(request => request.body.expectedRevision)).toEqual([0, 1])
    await waitFor(() => expect(screen.getByText('S1 · Episode 2')).toBeInTheDocument())
    expect(screen.getByText('S1 · Episode 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Retry ${firstActionId}` })).toBeInTheDocument()
    const retry = screen.getByRole('button', { name: `Retry ${firstActionId}` })
    fireEvent.click(retry)
    await waitFor(() => expect(requests.filter(request => request.method === 'POST')).toHaveLength(3))
    expect(requests.filter(request => request.method === 'POST').map(request => request.body.actionId)).toEqual([firstActionId, requests.filter(request => request.method === 'POST')[1]!.body.actionId, firstActionId])
    expect(requests.filter(request => request.method === 'POST').map(request => request.body.type)).toEqual(['mark_next', 'mark_next', 'mark_next'])
  })
})

describe('tracked presentation', () => {
  it.each([
    ['empty', [], 0, '0%'],
    ['four watched', [1, 2, 3, 4], 4, '40%'],
    ['sparse marks beyond the frontier', [1, 2, 4, 8], 4, '40%'],
    ['complete', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 10, '100%'],
    ['more marks than the total', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 10, '100%'],
  ])('shows %s against a trusted series total', async (_label, marks, value, percent) => {
    const runtime = createLibraryRuntime('demo')
    vi.stubGlobal('fetch', vi.fn(async () => json(projection(1, marks))))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="progress-series" details={{ totalSeasons: 1, totalEpisodes: 10 }} /></LibraryRuntimeProvider>)
    const bar = await screen.findByRole('progressbar', { name: 'Episodes watched' })
    expect(bar).toHaveAttribute('aria-valuemin', '0')
    expect(bar).toHaveAttribute('aria-valuemax', '10')
    expect(bar).toHaveAttribute('aria-valuenow', String(value))
    expect(bar).toHaveAttribute('aria-valuetext', `${marks.length} of 10 episodes watched`)
    expect(bar.firstElementChild).toHaveStyle({ width: percent })
    expect(screen.getByText(percent)).toBeInTheDocument()
  })

  it('clamps a negative projected count to an empty display', async () => {
    const runtime = createLibraryRuntime('demo')
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...projection(1), watchedCount: -1 })))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="negative-count" details={{ totalSeasons: 1, totalEpisodes: 10 }} /></LibraryRuntimeProvider>)
    const bar = await screen.findByRole('progressbar', { name: 'Episodes watched' })
    expect(bar).toHaveAttribute('aria-valuenow', '0')
    expect(bar.firstElementChild).toHaveStyle({ width: '0%' })
  })

  it.each([undefined, 0, -1, 1.5])('omits quantified progress for invalid or unknown total %s', async totalEpisodes => {
    const runtime = createLibraryRuntime('demo')
    vi.stubGlobal('fetch', vi.fn(async () => json(projection(1, [1, 2, 4]))))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="unknown-total" details={{ totalSeasons: 1, totalEpisodes }} /></LibraryRuntimeProvider>)
    await screen.findByText('S1 · Episode 2')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  })

  it('uses the trusted anime total and leaves active progress unchanged while browsing a guide', async () => {
    const runtime = createLibraryRuntime('demo')
    const view = { ...projection(1, [1, 2, 4, 8]), category: 'anime', activeRun: { ...projection(1).activeRun, activeSeasonKey: 'anime:main' }, marks: [1, 2, 4, 8].map(episodeNumber => ({ runId: 'run-1', seasonKey: 'anime:main', episodeNumber })) }
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json(view))
    vi.stubGlobal('fetch', fetch)
    render(<LibraryRuntimeProvider runtime={runtime}><AnimeProgressField itemId="anime-progress" details={{ totalEpisodes: 10 }} /></LibraryRuntimeProvider>)
    const bar = await screen.findByRole('progressbar', { name: 'Episodes watched' })
    expect(bar).toHaveAttribute('aria-valuenow', '4')
    expect(bar.firstElementChild).toHaveStyle({ width: '40%' })
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }))
    fireEvent.change(screen.getByLabelText('Episode'), { target: { value: '7' } })
    expect(bar).toHaveAttribute('aria-valuenow', '4')
    expect(bar.firstElementChild).toHaveStyle({ width: '40%' })
    expect(fetch.mock.calls.every(([, init]) => !init || (init as RequestInit).method !== 'POST')).toBe(true)
  })

  it('shows a legacy series position and initializes only on the first mark', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const posts: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body) return json({ ...projection(0), tracked: false, activeRun: null, legacyPosition: { season: 2, episode: 3 } })
      const body = JSON.parse(String(init.body)); posts.push(body)
      return json({ projection: { ...projection(1, [1]), legacyPosition: { season: 2, episode: 3 } }, action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="legacy-series" details={{ season: 2, episode: 3 }} /></LibraryRuntimeProvider>)
    expect(await screen.findByText('Saved position S2 · E3 (legacy)')).toBeInTheDocument()
    expect(posts).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'New viewing' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Mark episode 1 watched' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ type: 'mark_next', expectedRevision: 0 })
    expect(await screen.findByText('S1 · Episode 1')).toBeInTheDocument()
  })

  it('dismisses completion Undo outside the cluster, preserves internal focus and retries an in-flight failure with the same action', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const actions: any[] = []
    let releaseUndo!: (response: Response) => void
    const undoIds: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') return json({ ...projection(actions.length), actions, completionCount: actions.filter(a => a.type === 'log_completion').length })
      const body = JSON.parse(String(init.body))
      if (body.type === 'undo') {
        undoIds.push(body.actionId)
        if (undoIds.length === 1) return new Promise<Response>(resolve => { releaseUndo = resolve })
      }
      actions.push({ actionId: body.actionId, type: body.type, reversesActionId: body.targetActionId ?? null })
      return json({ projection: { ...projection(actions.length), actions: [...actions], completionCount: 1 }, action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="undo-test" details={{}} /><button>Outside</button></LibraryRuntimeProvider>)
    const log = await screen.findByRole('button', { name: 'Log completion' })
    fireEvent.click(log)
    const undo = await screen.findByRole('button', { name: 'Undo completion' })
    fireEvent.focus(log)
    fireEvent.blur(log, { relatedTarget: undo })
    expect(undo).toBeInTheDocument()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }))
    expect(screen.queryByRole('button', { name: 'Undo completion' })).not.toBeInTheDocument()
    fireEvent.click(log)
    const nextUndo = await screen.findByRole('button', { name: 'Undo completion' })
    nextUndo.focus()
    fireEvent.click(nextUndo)
    await waitFor(() => expect(undoIds).toHaveLength(1))
    expect(nextUndo).toHaveFocus()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }))
    expect(nextUndo).toHaveAttribute('aria-disabled', 'true')
    releaseUndo(new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json' } }))
    await waitFor(() => expect(nextUndo).toHaveAttribute('aria-disabled', 'false'))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }))
    expect(nextUndo).toBeInTheDocument()
    fireEvent.click(nextUndo)
    await waitFor(() => expect(undoIds).toHaveLength(2))
    expect(undoIds[1]).toBe(undoIds[0])
  })
  it('shows reached title and sparse decisions without treating feed length as total', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    vi.spyOn(runtime.api, 'tvMazeEpisodes').mockResolvedValue({ episodes: [
      { id: 4, season: 1, number: 4, name: 'Reached', airdate: null },
      { id: 5, season: 1, number: 5, name: 'Upcoming spoiler', airdate: null },
      { id: 8, season: 1, number: 8, name: 'Later', airdate: null },
    ] })
    vi.stubGlobal('fetch', vi.fn(async () => json(projection(4, [1, 2, 3, 4, 8]))))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="sparse" details={{ totalSeasons: 2, totalEpisodes: 20 }} externalIds={[{ source: 'tvmaze', externalId: '1' }]} /></LibraryRuntimeProvider>)
    expect(await screen.findByText('S1 · Episode 4')).toBeInTheDocument()
    expect(await screen.findByText('Reached')).toBeInTheDocument()
    expect(screen.queryByText('Upcoming spoiler')).not.toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Episode 5' }))
    expect(screen.getByRole('button', { name: 'Through E5' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Only E5' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Episode 8, watched' }))
    expect(screen.getByRole('button', { name: 'Unmark E8' })).toBeInTheDocument()
  })
  it('keeps an unknown completion count distinct and supports correction', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    let total: number | null = null
    const writes: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') { const body = JSON.parse(String(init.body)); writes.push(body); total = body.consumptionCount; return json({ item: { id: 'unknown-count', consumptionCount: total } }) }
      return json({ ...projection(1, [1]), completionCount: total, explicitCompletionCount: 1 })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="unknown-count" details={{}} /></LibraryRuntimeProvider>)
    expect(await screen.findByLabelText('Total times')).toHaveTextContent('Unknown total · 1 explicit logs')
    fireEvent.click(screen.getByRole('button', { name: 'Correct completion count' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Total times' }), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(writes).toEqual([{ consumptionCount: 3 }]))
    await waitFor(() => expect(screen.getByLabelText('Total times')).toHaveTextContent('Watched 3 times'))
  })
  it.each(['success', 'failure'])('locks a tracked count correction during save and recovers after %s', async outcome => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const itemId = `tracked-count-${outcome}`
    let total = 0
    let settle!: (response: Response) => void
    const writes: unknown[] = []
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        writes.push(JSON.parse(String(init.body)))
        return new Promise<Response>(resolve => { settle = resolve })
      }
      return Promise.resolve(json({ ...projection(1, [1]), completionCount: total }))
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId={itemId} details={{}} /></LibraryRuntimeProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Correct completion count' }))
    const input = screen.getByRole('spinbutton', { name: 'Total times' })
    fireEvent.change(input, { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(writes).toEqual([{ consumptionCount: 5 }]))
    try {
      expect(input).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Correct completion count' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    } finally {
      await act(async () => {
        if (outcome === 'success') { total = 5; settle(json({ item: { id: itemId, consumptionCount: total } })) }
        else settle(new Response(JSON.stringify({ error: 'Could not save total' }), { status: 500 }))
      })
    }
    if (outcome === 'success') await waitFor(() => expect(screen.getByLabelText('Total times')).toHaveTextContent('Watched 5 times'))
    else {
      await waitFor(() => expect(input).toBeEnabled())
      expect(input).toHaveValue(5)
      expect(screen.getByRole('alert')).toHaveTextContent('Could not save total')
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    }
  })

  it('uses the tracking command for an already tracked anime', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const posts: Array<{ url: string; body: any }> = []
    const view = { ...projection(1, [1]), category: 'anime', activeRun: { id: 'run-1', sequence: 1, startedAt: 'now', activeSeasonKey: 'anime:main' }, marks: [{ seasonKey: 'anime:main', episodeNumber: 1 }] }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body) return json(view)
      const body = JSON.parse(String(init.body)); posts.push({ url: String(input), body })
      return json({ projection: { ...view, revision: 2, watchedCount: 2, frontier: 2 }, action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><AnimeProgressField itemId="anime-tracked" details={{ episode: 1, totalEpisodes: 12 }} /></LibraryRuntimeProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark episode 2 watched' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]!.body.type).toBe('mark_next')
    expect(posts[0]!.url).not.toContain('anime-progress')
  })
  it('replaces the action row when a new viewing needs confirmation', async () => {
    const runtime = createLibraryRuntime('demo')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
    const requests: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body) return json(projection(1, [1]))
      const body = JSON.parse(String(init.body)); requests.push(body)
      return json({ projection: projection(2, []), action: { actionId: body.actionId }, replayed: false })
    }))
    render(<LibraryRuntimeProvider runtime={runtime}><SeriesProgressField itemId="new-run" details={{}} /></LibraryRuntimeProvider>)
    await screen.findByRole('button', { name: 'New viewing' })
    fireEvent.click(screen.getByRole('button', { name: 'New viewing' }))
    expect(screen.getByText('Start fresh?')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Episodes' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Episodes' })).toBeInTheDocument()
    expect(requests).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'New viewing' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(requests.map(body => body.type)).toEqual(['start_new_run']))
  })
})
