// A real in-memory Convex backend (convex-test) behind the `convex/react` hooks, so a component test renders the UI,
// acts as the user, and reads what ended up stored through the app's own queries. Only provider actions are faked:
// they are the network. Use it with
//   vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)
// and `const t = startBackend(fakeAction(api.providers.index.search, async () => hits))` in each test.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { OptimisticLocalStore, OptimisticUpdate } from 'convex/browser'
import { getFunctionName, type FunctionArgs, type FunctionReference, type FunctionReturnType } from 'convex/server'
import { ConvexError, type Value } from 'convex/values'
import { vi } from 'vitest'
import { backend } from '@convex/test.setup'

export type Backend = ReturnType<typeof backend>
type Ref = FunctionReference<'query' | 'mutation' | 'action'>
type Args = Record<string, unknown>
type FakeAction = readonly [name: string, run: (args: Args) => unknown]

let active: { t: Backend; actions: Map<string, FakeAction[1]>; failing: Set<string> } | null = null
/** How many writes so far: the mounted queries re-run when it moves. */
let writes = 0
const listeners = new Set<() => void>()
/** Every write re-runs the mounted queries, as Convex's subscriptions would. */
function changed() {
  writes++
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function activeBackend() {
  if (!active) throw new Error('Call startBackend() before rendering')
  return active
}

/** Stands in for an action: the provider calls, which would reach the network. */
export function fakeAction<Action extends FunctionReference<'action'>>(
  ref: Action,
  run: (args: FunctionArgs<Action>) => Promise<FunctionReturnType<Action>>,
): FakeAction {
  return [getFunctionName(ref), run as FakeAction[1]]
}

/** A fresh backend for one test, with its fake actions. Returns the convex-test handle, to seed data and to read it
 * back through the app's queries. */
export function startBackend(...actions: FakeAction[]) {
  // Scheduled work runs too: the details fill after adding a linked item finds nothing (every request is a 404).
  vi.stubGlobal('fetch', async () => new Response('Not found', { status: 404 }))
  const t = backend()
  // Writes the test makes itself reach the mounted queries too, as any write would.
  const notifying = <Write,>(write: Write) => {
    const run = write as (...args: unknown[]) => Promise<unknown>
    return ((...args: unknown[]) => run(...args).finally(changed)) as Write
  }
  const handle: Backend = { ...t, mutation: notifying(t.mutation), run: notifying(t.run) }
  optimistic.clear()
  answers.clear()
  inFlight = 0
  active = { t: handle, actions: new Map(actions), failing: new Set() }
  return handle
}

/** What the Convex client throws: the function's name in front of the message, and a ConvexError's data kept. */
function asClientError(kind: 'Q' | 'M' | 'A', ref: Ref, cause: unknown) {
  const message = `[CONVEX ${kind}(${getFunctionName(ref)})] Uncaught ${String(cause)}\n  Called by client`
  if (!(cause instanceof ConvexError)) return new Error(message)
  return Object.assign(new ConvexError(message), { data: cause.data as unknown })
}
async function call(kind: 'Q' | 'M' | 'A', ref: Ref, run: () => Promise<unknown>) {
  try {
    return await run()
  } catch (cause) {
    throw asClientError(kind, ref, cause)
  } finally {
    if (kind !== 'Q') changed()
  }
}

/** The UI's next call of this mutation fails before reaching the backend, as when the connection drops. */
export function failNextCall(ref: FunctionReference<'mutation'>) {
  activeBackend().failing.add(getFunctionName(ref))
}

/** What optimistic updates show while their writes are in flight, over the stored answers, by query key. */
const optimistic = new Map<string, unknown>()
const answers = new Map<string, unknown>()
let inFlight = 0
const queryKey = (ref: Ref, args: Args) => `${getFunctionName(ref)}:${JSON.stringify(args)}`
const optimisticStore = {
  getQuery: (ref: Ref, args: Args = {}) => {
    const key = queryKey(ref, args)
    return optimistic.has(key) ? optimistic.get(key) : answers.get(key)
  },
  setQuery: (ref: Ref, args: Args, value: unknown) => void optimistic.set(queryKey(ref, args), value),
} as unknown as OptimisticLocalStore

type LiveResult = { key: string; value?: unknown; error?: unknown }
/** Runs a query on the backend, and again after every write, as a Convex subscription would. */
function useLiveResult(ref: Ref, args: Args | 'skip', run: (t: Backend, args: Args) => Promise<unknown>) {
  const seen = useSyncExternalStore(subscribe, () => writes)
  const key = args === 'skip' ? null : queryKey(ref, args)
  const [answer, setAnswer] = useState<LiveResult>()
  useEffect(() => {
    if (key === null || args === 'skip') return
    let mounted = true
    run(activeBackend().t, args).then(
      (value) => {
        if (!mounted) return
        answers.set(key, value)
        setAnswer({ key, value })
      },
      (error: unknown) => mounted && setAnswer({ key, error }),
    )
    return () => {
      mounted = false
    }
  }, [key, seen]) // eslint-disable-line react-hooks/exhaustive-deps
  if (key !== null && optimistic.has(key)) return optimistic.get(key)
  if (answer?.key !== key) return undefined
  if (answer.error) throw answer.error
  return answer.value
}

export const convexReact = {
  useQuery(ref: FunctionReference<'query'>, args: Args | 'skip' = {}) {
    return useLiveResult(ref, args, (t, args) => call('Q', ref, () => t.query(ref, args)))
  },
  /** Pages as the Convex client loads them: the first `initialNumItems`, then one page per `loadMore`, each asked of
   * the server with the previous page's cursor (so a page size the server refuses fails here too). */
  usePaginatedQuery(ref: FunctionReference<'query'>, args: Args | 'skip', options: { initialNumItems: number }) {
    const [sizes, setSizes] = useState([options.initialNumItems])
    const page = useLiveResult(ref, args === 'skip' ? args : { ...args, sizes }, async (t, { sizes, ...args }) => {
      const rows: unknown[] = []
      let cursor: string | null = null
      let isDone = false
      for (const numItems of sizes as number[]) {
        const next = (await call('Q', ref, () => t.query(ref, { ...args, paginationOpts: { numItems, cursor } }))) as {
          page: unknown[]
          isDone: boolean
          continueCursor: string
        }
        rows.push(...next.page)
        ;({ isDone, continueCursor: cursor } = next)
        if (isDone) break
      }
      return { page: rows, isDone }
    }) as { page: unknown[]; isDone: boolean } | undefined
    const loadMore = useCallback((more: number) => setSizes((all) => [...all, more]), [])
    return {
      results: page?.page ?? [],
      status: !page ? 'LoadingFirstPage' : page.isDone ? 'Exhausted' : 'CanLoadMore',
      isLoading: !page,
      loadMore,
    }
  },
  useMutation(ref: FunctionReference<'mutation'>) {
    const name = getFunctionName(ref)
    // Stable per function, as Convex's own hooks are.
    return useMemo(() => {
      const mutate =
        (update?: OptimisticUpdate<Record<string, Value>>) =>
        async (args: Args = {}) => {
          inFlight++
          if (update) {
            update(optimisticStore, args as Record<string, Value>)
            changed()
          }
          try {
            return await call('M', ref, async () => {
              if (activeBackend().failing.delete(name)) throw new Error('Connection lost')
              return activeBackend().t.mutation(ref, args)
            })
          } finally {
            // The server's answer replaces what was shown early.
            if (--inFlight === 0 && optimistic.size) {
              optimistic.clear()
              changed()
            }
          }
        }
      return Object.assign(mutate(), { withOptimisticUpdate: mutate })
    }, [name]) // eslint-disable-line react-hooks/exhaustive-deps
  },
  useAction(ref: FunctionReference<'action'>) {
    const name = getFunctionName(ref)
    return useCallback(
      async (args: Args = {}) => {
        const fake = activeBackend().actions.get(name)
        if (!fake) throw new Error(`No fake for the action ${name}: actions reach providers, so a test supplies them`)
        return call('A', ref, async () => fake(args))
      },
      [name], // eslint-disable-line react-hooks/exhaustive-deps
    )
  },
  useConvexConnectionState() {
    return { isWebSocketConnected: true, hasEverConnected: true }
  },
}
