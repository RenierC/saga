import { STATUS_UI, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'

/** A solid status label, as on gallery cards. */
export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium',
        STATUS_UI[status].solid,
        className,
      )}
    >
      {STATUS_UI[status].label}
    </span>
  )
}
