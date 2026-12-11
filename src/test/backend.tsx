// A real in-memory Convex backend (convex-test) behind the `convex/react` hooks, so a component test renders the UI,
// acts as the user, and reads what ended up stored through the app's own queries. Only provider actions are faked:
// they are the network. Use it with
//   vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)
// and `const t = startBackend(fakeAction(api.providers.index.search, async () => hits))` in each test.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { getFunctionName, type FunctionArgs, type FunctionReference, type FunctionReturnType } from 'convex/server'
import { ConvexError } from 'convex/values'
import { vi } from 'vitest'
import { backend } from '@convex/test.setup'

type Backend = ReturnType<typeof backend>
type Ref = FunctionReference<'query' | 'mutation' | 'action'>
type Args = Record<string, unknown>
type FakeAction = readonly [name: string, run: (args: Args) => unknown]

let current: { t: Backend; actions: Map<string, FakeAction[1]> } | null = null
let version = 0
const listeners = new Set<() => void>()
/** Every write re-runs the mounted queries, as Convex's subscriptions would. */
function changed() {
  version++
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function live() {
  if (!current) throw new Error('Call startBackend() before rendering')
  return current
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
  // Scheduled work (the details fill after adding a linked item) runs too; it finds no network.
  vi.stubGlobal('fetch', () => Promise.reject(new Error('No network in tests')))
  const t = backend()
  // Writes the test makes itself reach the mounted queries too, as any write would.
  const notifying = <Write,>(write: Write) => {
    const run = write as (...args: unknown[]) => Promise<unknown>
    return ((...args: unknown[]) => run(...args).finally(changed)) as Write
  }
  const handle: Backend = { ...t, mutation: notifying(t.mutation), run: notifying(t.run) }
  current = { t: handle, actions: new Map(actions) }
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

type Answer = { key: string; value?: unknown; error?: unknown }
function useAnswer(ref: Ref, args: Args | 'skip', run: (t: Backend, args: Args) => Promise<unknown>) {
  const seen = useSyncExternalStore(subscribe, () => version)
  const key = args === 'skip' ? null : `${getFunctionName(ref)}:${JSON.stringify(args)}`
  const [answer, setAnswer] = useState<Answer>()
  useEffect(() => {
    if (key === null || args === 'skip') return
    let mounted = true
    run(live().t, args).then(
      (value) => mounted && setAnswer({ key, value }),
      (error: unknown) => mounted && setAnswer({ key, error }),
    )
    return () => {
      mounted = false
    }
  }, [key, seen]) // eslint-disable-line react-hooks/exhaustive-deps
  if (answer?.key !== key) return undefined
  if (answer.error) throw answer.error
  return answer.value
}

export const convexReact = {
  useQuery(ref: FunctionReference<'query'>, args: Args | 'skip' = {}) {
    return useAnswer(ref, args, (t, args) => call('Q', ref, () => t.query(ref, args)))
  },
  usePaginatedQuery(ref: FunctionReference<'query'>, args: Args | 'skip', options: { initialNumItems: number }) {
    const [numItems, setNumItems] = useState(options.initialNumItems)
    const page = useAnswer(ref, args === 'skip' ? args : { ...args, numItems }, (t, { numItems, ...args }) =>
      call('Q', ref, () => t.query(ref, { ...args, paginationOpts: { numItems, cursor: null } })),
    ) as { page: unknown[]; isDone: boolean } | undefined
    const loadMore = useCallback((more: number) => setNumItems((n) => n + more), [])
    return {
      results: page?.page ?? [],
      status: !page ? 'LoadingFirstPage' : page.isDone ? 'Exhausted' : 'CanLoadMore',
      isLoading: !page,
      loadMore,
    }
  },
  useMutation(ref: FunctionReference<'mutation'>) {
    return useCallback((args: Args = {}) => call('M', ref, () => live().t.mutation(ref, args)), [ref])
  },
  useAction(ref: FunctionReference<'action'>) {
    return useCallback(
      async (args: Args = {}) => {
        const name = getFunctionName(ref)
        const fake = live().actions.get(name)
        if (!fake) throw new Error(`No fake for the action ${name}: actions reach providers, so a test supplies them`)
        return call('A', ref, async () => fake(args))
      },
      [ref],
    )
  },
  useConvexConnectionState() {
    return { isWebSocketConnected: true, hasEverConnected: true }
  },
}
