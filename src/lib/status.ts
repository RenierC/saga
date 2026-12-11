import { isStatus, STATUSES, type Status } from '@convex/shared/status'
import { categoryFacts, type Category } from '@convex/shared/categories'

/** Presentation for each status: its generic label and Tailwind classes for its `--status-<id>` theme token.
 * `text` also drives tinted pills: `border-current/35 bg-current/12` follow the text color. */
export const STATUS_UI = {
  queued: {
    label: 'Queued',
    text: 'text-status-queued',
  },
  active: {
    label: 'Active',
    text: 'text-status-active',
  },
  paused: {
    label: 'Paused',
    text: 'text-status-paused',
  },
  completed: {
    label: 'Completed',
    text: 'text-status-completed',
  },
  dropped: {
    label: 'Dropped',
    text: 'text-status-dropped',
  },
} satisfies Record<Status, { label: string; text: string }>

export { isStatus, STATUSES, type Status }

/** The queue's name in one category ("Watchlist", "Reading list", "Backlog"). */
export const queueName = (category: Category) => categoryFacts(category).words.queued

/** The one word for a state, the same in the shelf, item page, palette and Activity: Watchlist / Reading list /
 * Backlog, Watching / Reading / Playing, then Paused, Completed, Dropped. Across categories (`'all'`) the plain
 * words: Queued, Active. */
export function statusWord(status: Status, category: Category | 'all') {
  if (category === 'all') return status === 'queued' ? 'Queued' : STATUS_UI[status].label
  if (status === 'queued') return categoryFacts(category).words.queued
  if (status === 'active') return categoryFacts(category).words.active
  return STATUS_UI[status].label
}
