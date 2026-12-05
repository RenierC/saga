// Personal progress: book pages, game plays and episode marks. Starting any of them
// moves a queued item to active. The only code that writes `viewings`.
import type { MutationCtx } from '../_generated/server'
import type { Doc } from '../_generated/dataModel'
import type { Item } from './items'
import { record } from './events'
import * as ranges from './episodes'
import * as valid from './validators'

async function activateIfQueued(ctx: MutationCtx, item: Item, now: number) {
  if (item.status !== 'queued') return
  await ctx.db.patch('items', item._id, { status: 'active' })
  await record(ctx, item, { type: 'status', from: 'queued', to: 'active' }, now)
}

/** Where the reader is in a book. */
export async function setPage(ctx: MutationCtx, item: Item, pageNumber: number) {
  if (item.progress.kind !== 'page') throw new Error('Only books track pages')
  const page = valid.page(pageNumber)
  if (item.progress.page === page) return
  const now = Date.now()
  await activateIfQueued(ctx, item, now)
  await ctx.db.patch('items', item._id, { progress: { kind: 'page', page }, updatedAt: now })
  await record(ctx, item, { type: 'progress', page }, now)
}

/** Total playtime and the platform last played on. */
export async function logPlay(
  ctx: MutationCtx,
  item: Item,
  input: { playtimeMinutes: number | null; playedOn: string | null },
) {
  if (item.progress.kind !== 'play') throw new Error('Only games log plays')
  const playtimeMinutes = valid.playtimeMinutes(input.playtimeMinutes)
  const playedOn = valid.playedOn(input.playedOn)
  if ((item.progress.playtimeMinutes ?? null) === playtimeMinutes && (item.progress.playedOn ?? null) === playedOn)
    return
  const now = Date.now()
  await activateIfQueued(ctx, item, now)
  await ctx.db.patch('items', item._id, {
    progress: {
      kind: 'play',
      ...(playtimeMinutes === null ? {} : { playtimeMinutes }),
      ...(playedOn === null ? {} : { playedOn }),
    },
    updatedAt: now,
  })
  await record(ctx, item, { type: 'progress', ...(playtimeMinutes === null ? {} : { playtimeMinutes }) }, now)
}

export type EpisodeCommand =
  | { type: 'next' }
  | { type: 'only' | 'through' | 'unmark'; episode: number; season?: number }
  | { type: 'newViewing' }
  | { type: 'undo' }

/** One change to the episodes watched. Marking starts the first viewing; `undo` reverses the latest change. */
export async function episodes(ctx: MutationCtx, item: Item, command: EpisodeCommand) {
  if (!ranges.isEpisodic(item.category)) throw new Error('Only series and anime track episodes')
  if (command.type === 'undo') return undo(ctx, item)
  const now = Date.now()
  let viewing = await ranges.latest(ctx, item._id)
  if (command.type === 'newViewing') return newViewing(ctx, item, viewing, now)
  if (!viewing) viewing = await startViewing(ctx, item, 1, now)

  const season = command.type === 'next' || command.season === undefined ? viewing.season : valid.season(command.season)
  if (item.category === 'anime' && season !== 1) throw new Error('Anime has one season')
  const before = ranges.rangesOf(viewing.marks, season)
  const number = command.type === 'next' ? ranges.nextUnmarked(before) : valid.episode(command.episode)
  const after =
    command.type === 'unmark'
      ? ranges.unmark(before, number, number)
      : command.type === 'through'
        ? ranges.mark(before, 1, number)
        : ranges.mark(before, number, number)
  const { added, removed } = ranges.diff(before, after)
  if (!added.length && !removed.length) return
  if (added.length) await activateIfQueued(ctx, item, now)
  await ctx.db.patch('viewings', viewing._id, { marks: ranges.withRanges(viewing.marks, season, after), season })
  await ctx.db.patch('items', item._id, { updatedAt: now })
  await record(ctx, item, { type: 'episodes', viewing: viewing.number, season, added, removed }, now)
}

async function startViewing(ctx: MutationCtx, item: Item, number: number, now: number) {
  const id = await ctx.db.insert('viewings', {
    itemId: item._id,
    number,
    startedAt: now,
    endedAt: null,
    season: 1,
    marks: [],
  })
  return (await ctx.db.get('viewings', id))!
}

/** Ends the current viewing and starts a fresh one. */
async function newViewing(ctx: MutationCtx, item: Item, current: Doc<'viewings'> | null, now: number) {
  if (!current) return
  if (!current.marks.length) throw new Error('Nothing is marked in this viewing yet')
  await ctx.db.patch('viewings', current._id, { endedAt: now })
  const next = await startViewing(ctx, item, current.number + 1, now)
  await record(ctx, item, { type: 'viewing_started', viewing: next.number }, now)
}

/** Reverses the latest episode change or new viewing, and the automatic start it caused. */
async function undo(ctx: MutationCtx, item: Item) {
  const recent = await ctx.db
    .query('events')
    .withIndex('by_item_at', (q) => q.eq('itemId', item._id))
    .order('desc')
    .take(10)
  const target = recent.find((event) => event.change.type === 'episodes' || event.change.type === 'viewing_started')
  if (!target || (target.change.type !== 'episodes' && target.change.type !== 'viewing_started')) return
  const number = target.change.viewing
  const viewing = await ctx.db
    .query('viewings')
    .withIndex('by_item_number', (q) => q.eq('itemId', item._id).eq('number', number))
    .unique()
  if (target.change.type === 'viewing_started') {
    if (!viewing || viewing.marks.length) throw new Error('This viewing has progress, so it cannot be undone')
    const previous = await ctx.db
      .query('viewings')
      .withIndex('by_item_number', (q) => q.eq('itemId', item._id).eq('number', viewing.number - 1))
      .unique()
    await ctx.db.delete('viewings', viewing._id)
    if (previous) await ctx.db.patch('viewings', previous._id, { endedAt: null })
  } else if (target.change.type === 'episodes') {
    if (viewing) {
      const { season, added, removed } = target.change
      const restored = removed.reduce(
        (current, { from, to }) => ranges.mark(current, from, to),
        added.reduce(
          (current, { from, to }) => ranges.unmark(current, from, to),
          ranges.rangesOf(viewing.marks, season),
        ),
      )
      await ctx.db.patch('viewings', viewing._id, { marks: ranges.withRanges(viewing.marks, season, restored) })
    }
    const start = recent.find(
      (event) =>
        event.at === target.at &&
        event.change.type === 'status' &&
        event.change.from === 'queued' &&
        event.change.to === 'active',
    )
    if (start) {
      await ctx.db.delete('events', start._id)
      if (item.status === 'active') await ctx.db.patch('items', item._id, { status: 'queued' })
    }
  }
  await ctx.db.delete('events', target._id)
}
