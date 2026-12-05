import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** Loading for a list of cover-and-title rows (palette results, Activity titles): shaped like the rows that follow. */
export function RowsSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-3', className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, key) => (
        <div key={key} className="flex items-center gap-3">
          <Skeleton className="h-[66px] w-11 shrink-0 rounded-cover" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}
