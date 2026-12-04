import { STATUSES, type Status } from '@convex/shared/status'
import type { CategoryKey } from './categories'

/** Presentation for each status: its generic label and Tailwind classes for its `--status-<id>` theme token.
 * `text` also drives tinted pills: `border-current/35 bg-current/12` follow the text color. */
export const STATUS_UI = {
  queued: {
    label: 'Queued',
    solid: 'border-status-queued bg-status-queued text-status-queued-foreground',
    text: 'text-status-queued',
  },
  active: {
    label: 'Active',
    solid: 'border-status-active bg-status-active text-status-active-foreground',
    text: 'text-status-active',
  },
  paused: {
    label: 'Paused',
    solid: 'border-status-paused bg-status-paused text-status-paused-foreground',
    text: 'text-status-paused',
  },
  completed: {
    label: 'Completed',
    solid: 'border-status-completed bg-status-completed text-status-completed-foreground',
    text: 'text-status-completed',
  },
  dropped: {
    label: 'Dropped',
    solid: 'border-status-dropped bg-status-dropped text-status-dropped-foreground',
    text: 'text-status-dropped',
  },
} satisfies Record<Status, { label: string; solid: string; text: string }>

export { STATUSES, type Status }

/** What the queue is called, and what "started" reads as, per category. */
const QUEUE: Record<CategoryKey, string> = {
  movies: 'Watchlist',
  series: 'Watchlist',
  anime: 'Watchlist',
  books: 'Reading list',
  games: 'Backlog',
}
const DOING: Record<CategoryKey, string> = {
  movies: 'Watching',
  series: 'Watching',
  anime: 'Watching',
  books: 'Reading',
  games: 'Playing',
}

/** The queue's name in one category ("Watchlist", "Reading list", "Backlog"). */
export const queueName = (category: CategoryKey) => QUEUE[category]

/** The one word for a state, the same in the shelf, item page, palette and Activity: Watchlist / Reading list /
 * Backlog, Watching / Reading / Playing, then Paused, Completed, Dropped. Across categories (`'all'`) the plain
 * words: Queued, Active. */
export function statusWord(status: Status, category: CategoryKey | 'all') {
  if (category === 'all') return status === 'queued' ? 'Queued' : STATUS_UI[status].label
  if (status === 'queued') return QUEUE[category]
  if (status === 'active') return DOING[category]
  return STATUS_UI[status].label
}

export function isStatus(value: unknown): value is Status {
  return (STATUSES as readonly unknown[]).includes(value)
}
