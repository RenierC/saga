// Starts, finishes and the count: the rules, pure, so the server (`model/finishes.ts` writes them), the web (History,
// Activity rows) and the agent CLI's dry run all read the same ones. Which event is a start or a finish, and what a
// move does to an item's status and count: a start, a finish now, a picked status, or a past date.
import type { Doc } from '../_generated/dataModel'
import type { Status } from './status'

type Change = Doc<'events'>['change']

export type Milestone = 'started' | 'finished'

/** Which date an event is: a start (Started, or a move to Active) or a finish (Finished, or a move to Completed). */
export function milestoneOf(change: { type: string; to?: unknown }): Milestone | null {
  if (change.type === 'started' || (change.type === 'status' && change.to === 'active')) return 'started'
  if (change.type === 'completed' || (change.type === 'status' && change.to === 'completed')) return 'finished'
  return null
}

/** When something happened: now, or a past date known to the day, the month or the year (`model/dates.ts`). */
export type When = { at: number; precision?: 'month' | 'year' }

/** Where an item stands for the moves: its status, its count (stored as `items.completions`), and its events oldest first (by `at`; equal times in the
 * order they were recorded). Only a past finish reads the events. */
export type Standing = {
  status: Status
  count: number
  events: { at: number; change: Change }[]
}

export type Move =
  /** Progress on a queued item (a page, a play, an episode) starts it. */
  | { kind: 'start' }
  /** One more time through, now ("Log watch"). */
  | { kind: 'finish' }
  /** A status picked now. Moving into Completed is a finish. */
  | { kind: 'status'; to: Status }
  /** A start or a finish on a past date. */
  | { kind: 'date'; milestone: Milestone; when: When }

/** What a move does: the status and count after it, and the events it records (at its date, or now). */
export type Outcome = Standing & { changes: Change[] }

/** Where an item added in a status starts: added as Completed, it has one finish. */
export function added(status: Status, at: number): Standing {
  const changes: Change[] = [
    { type: 'added' },
    ...(status === 'completed' ? [{ type: 'completed', count: 1 } as const] : []),
  ]
  return { status, count: status === 'completed' ? 1 : 0, events: changes.map((change) => ({ at, change })) }
}

/** What a move would do to an item, without doing it: `model/finishes.ts` writes it, the CLI dry run folds it.
 *
 * A past start moves a Queued item to Active as of that date; on any other item it is a start of its own. A past
 * finish is one more time through (a replay is another finished date), unless the item has finishes without a date
 * (imported counts): then it dates one of those. It completes a Queued item, or one whose status was last set (or,
 * with no status change, added) at or before that date; a status set later stays: you're replaying it, paused it or
 * dropped it since. A date sits at local noon (`model/dates.ts`), so a status set that evening is later. */
export function planMove(item: Standing, move: Move, now: number): Outcome {
  const at = move.kind === 'date' ? move.when.at : now
  const to = (status: Status, changes: Change[], count = item.count): Outcome => {
    const events = [...item.events]
    for (const change of changes) {
      const index = events.findIndex((event) => event.at > at)
      events.splice(index < 0 ? events.length : index, 0, { at, change })
    }
    return { status, count, events, changes }
  }
  const finish = (completes: boolean, count: number) =>
    to(
      completes ? 'completed' : item.status,
      [
        ...(completes ? [{ type: 'status' as const, from: item.status, to: 'completed' as const }] : []),
        { type: 'completed', count },
      ],
      count,
    )

  switch (move.kind) {
    case 'start':
      return item.status === 'queued'
        ? to('active', [{ type: 'status', from: 'queued', to: 'active' }])
        : to(item.status, [])
    case 'finish':
      return finish(item.status !== 'completed', item.count + 1)
    case 'status':
      if (move.to === item.status) return to(item.status, [])
      if (move.to === 'completed') return finish(true, item.count + 1)
      return to(move.to, [{ type: 'status', from: item.status, to: move.to }])
    case 'date': {
      const queued = item.status === 'queued'
      if (move.milestone === 'started')
        return queued ? planMove(item, { kind: 'start' }, at) : to(item.status, [{ type: 'started' }])
      const finishes = new Set(item.events.filter((event) => milestoneOf(event.change) === 'finished').map((e) => e.at))
      const ordinal = Math.max(item.count, finishes.size + 1)
      // When the status was last set: its latest change, or (with none) the item being added with it.
      const statuses = item.events.filter((event) => event.change.type === 'status')
      const set = statuses[statuses.length - 1] ?? item.events.find((event) => event.change.type === 'added')
      return finish(item.status !== 'completed' && (queued || !set || set.at <= at), ordinal)
    }
  }
}

/** The ordinal of each finish with a date, in date order, the latest being the item's count ("1st time" in 2019,
 * "2nd" in 2024). Finishes without a date (imported counts) come before the first one with a date. */
export function finishNumbers(dated: number, count: number) {
  const undated = Math.max(count, dated) - dated
  return Array.from({ length: dated }, (_, index) => undated + index + 1)
}
