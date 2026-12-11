// Starts, finishes and the count, written. The only code that moves an item's status on a start or a finish, or
// changes its count: a start from progress, a finish, a picked status, a past date, and taking one back. The rules
// themselves are pure, in `shared/finishes.ts`, so the agent CLI's dry run predicts exactly what this does.
import type { MutationCtx } from '../_generated/server'
import type { Id } from '../_generated/dataModel'
import { finishNumbers, milestoneOf, planMove, type Move } from '../shared/finishes'
import { all as allEvents, record, recount, remove } from './events'
import type { Item } from './items'
import * as valid from '../shared/validators'

/** Makes a move: the status and count it reaches, and its events, at its past date or at `now`. A past finish also
 * renumbers the item's finishes into date order. */
export async function move(ctx: MutationCtx, item: Item, move: Move, now = Date.now()) {
  const finishing = move.kind === 'date' && move.milestone === 'finished'
  const events = finishing ? await allEvents(ctx, item._id) : []
  const outcome = planMove({ status: item.status, count: item.completions, events }, move, now)
  if (!outcome.changes.length) return
  await ctx.db.patch('items', item._id, {
    ...(outcome.status !== item.status ? { status: outcome.status } : {}),
    ...(outcome.count !== item.completions ? { completions: outcome.count } : {}),
    updatedAt: now,
  })
  for (const change of outcome.changes) await record(ctx, item, change, move.kind === 'date' ? move.when : now)
  if (finishing) await numberFinishes(ctx, item._id, outcome.count)
}

/** Reverses the automatic start recorded at `at` (episodes undone): a Queued item moved on by them goes back. */
export async function undoStart(ctx: MutationCtx, item: Item, at: number) {
  const start = (
    await ctx.db
      .query('events')
      .withIndex('by_item_at', (q) => q.eq('itemId', item._id).eq('at', at))
      .take(10)
  ).find((event) => event.change.type === 'status' && event.change.from === 'queued' && event.change.to === 'active')
  if (!start) return
  await remove(ctx, start)
  if (item.status === 'active') await ctx.db.patch('items', item._id, { status: 'queued' })
}

/** Corrects the count. A correction is not a finish, so it records no event. */
export async function setCount(ctx: MutationCtx, item: Item, count: number) {
  await ctx.db.patch('items', item._id, { completions: valid.count(count), updatedAt: Date.now() })
}

/** Removes a start or a finish from History (a date logged by mistake). A finish goes with the move to Completed it
 * made at the same moment, and counts one time fewer. When the removed date made the item's current status (its
 * latest status change) and no other start or finish of its kind is left, the item goes back to the status before
 * it. Activity follows, as for any removed event. */
export async function removeDate(ctx: MutationCtx, item: Item, eventId: Id<'events'>) {
  const target = await ctx.db.get('events', eventId)
  const milestone = target && target.itemId === item._id ? milestoneOf(target.change) : null
  if (!target || !milestone) throw new Error('Only a start or a finish in this item’s History can be removed')
  const events = await allEvents(ctx, item._id)
  const gone = events.filter((event) => event.at === target.at && milestoneOf(event.change) === milestone)
  const statuses = events.filter((event) => event.change.type === 'status')
  const current = statuses[statuses.length - 1]
  const others = events.some((event) => !gone.includes(event) && milestoneOf(event.change) === milestone)
  const revert =
    current &&
    gone.includes(current) &&
    !others &&
    current.change.type === 'status' &&
    current.change.to === item.status
      ? current.change.from
      : null
  const finishes = gone.filter((event) => event.change.type === 'completed').length
  const completions = Math.max(0, item.completions - finishes)
  for (const event of gone) await remove(ctx, event)
  await ctx.db.patch('items', item._id, {
    completions,
    ...(revert ? { status: revert } : {}),
    updatedAt: Date.now(),
  })
  if (finishes) await numberFinishes(ctx, item._id, completions)
}

/** Numbers the finishes in date order (`finishNumbers`). */
async function numberFinishes(ctx: MutationCtx, itemId: Id<'items'>, completions: number) {
  const finishes = (await allEvents(ctx, itemId)).filter((event) => event.change.type === 'completed')
  const numbers = finishNumbers(finishes.length, completions)
  for (const [index, event] of finishes.entries()) await recount(ctx, event, numbers[index]!)
}
