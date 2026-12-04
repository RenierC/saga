import type { CategoryKey } from '@/lib/categories'
import { STATUS_UI, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'

/** A solid status label, as on gallery cards. */
export function StatusBadge({
  status,
  category,
  className,
}: {
  status: Status
  category: CategoryKey | 'all'
  className?: string
}) {
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 t-micro',
        STATUS_UI[status].solid,
        className,
      )}
    >
      {statusWord(status, category)}
    </span>
  )
}
