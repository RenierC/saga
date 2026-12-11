import { Check, ChevronDown, Circle, CircleSlash, Pause } from 'lucide-react'
import { controlHover, openChevron } from '@/components/saga/Chip'
import { fieldWell } from '@/components/saga/field'
import { Picker } from '@/components/saga/Picker'
import { STATUSES, STATUS_UI, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { ItemDoc } from './facts'
import { usePersonal, type Size } from './values'

const ICONS = {
  queued: Circle,
  active: Circle,
  paused: Pause,
  completed: Check,
  dropped: CircleSlash,
} satisfies Record<Status, unknown>

function StatusIcon({ status }: { status: Status }) {
  const Icon = ICONS[status]
  return <Icon size={13} aria-hidden="true" fill={status === 'active' ? 'currentColor' : 'none'} />
}

const dot = (status: Status) => (
  <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full bg-current', STATUS_UI[status].text)} />
)

/** The item's status, opening the list of statuses (`s` opens it too). In a field well with its icon on desktop, the
 * word in its color; on phones a 44 px control with a dot, beside +1. */
export function StatusValue({ item, size = 'field' }: { item: ItemDoc; size?: Size }) {
  const personal = usePersonal(item._id)
  const word = (status: Status) => statusWord(status, item.category)
  const current = item.status
  const trigger =
    size === 'lg' ? (
      <button
        type="button"
        aria-label={`Status: ${word(current)}. Change`}
        className={cn(
          't-body flex h-touch min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 text-foreground transition-colors duration-fast',
          controlHover,
        )}
      >
        <span className={cn('flex min-w-0 items-center gap-1.5', STATUS_UI[current].text)}>
          {dot(current)}
          <span className="truncate">{word(current)}</span>
        </span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
      </button>
    ) : (
      <button
        type="button"
        data-status={current}
        aria-label={`Status: ${word(current)}`}
        className={cn(
          fieldWell,
          'group gap-1.5 px-2.5 t-label transition-colors',
          controlHover,
          STATUS_UI[current].text,
        )}
      >
        <StatusIcon status={current} />
        <span className="flex-1 text-left">{word(current)}</span>
        <ChevronDown size={12} strokeWidth={3} className={openChevron} />
      </button>
    )
  return (
    <Picker
      label="Status"
      trigger={trigger}
      align="start"
      shortcut="s"
      value={current}
      options={STATUSES.map((status) =>
        size === 'lg'
          ? { value: status, label: word(status), icon: dot(status) }
          : {
              value: status,
              label: word(status),
              icon: <StatusIcon status={status} />,
              tone: STATUS_UI[status].text,
              tinted: true,
            },
      )}
      onChange={(status) => void personal({ field: 'status', value: status })}
    />
  )
}
