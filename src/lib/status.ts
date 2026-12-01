import { STATUSES, type Status } from '@convex/shared/status'

/** Presentation for each status: its label and Tailwind classes for its `--status-<id>` theme token.
 * `text` also drives tinted pills: `border-current/35 bg-current/12` follow the text color. */
export const STATUS_UI = {
  queued: {
    label: 'Watchlist',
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

export function statusLabel(status: Status) {
  return STATUS_UI[status].label
}

export function isStatus(value: unknown): value is Status {
  return (STATUSES as readonly unknown[]).includes(value)
}
