import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { STATUS_OPTIONS as CATEGORIES_STATUS_OPTIONS } from '@/lib/categories'

const statusTabVariants = cva(
  'inline-flex items-center rounded-md border bg-transparent font-semibold transition-all capitalize focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60',
  {
    variants: {
      active: {
        true: 'border-primary/50 bg-primary/10 text-primary',
        false: 'border-border/60 text-muted-foreground hover:border-primary/40 hover:text-foreground',
      },
      size: {
        sm: 'text-[11px] py-0.5 px-1',
        default: 'text-xs py-1 px-2',
      },
    },
    defaultVariants: {
      active: false,
      size: 'sm',
    },
  },
)

export type { VariantProps as StatusTabVariantProps }

export const STATUS_OPTIONS = CATEGORIES_STATUS_OPTIONS.map(o => ({
  value: o.value,
  label: o.label,
}))

export type StatusValue = (typeof STATUS_OPTIONS)[number]['value']

interface StatusTabsProps {
  value: StatusValue
  onChange?: (next: StatusValue) => void
  readOnly?: boolean
  className?: string
}

/**
 * Status as compact filter pills — same visual language as the toolbar
 * filter pills in Layout.tsx (cmd-filter-pill). Uses SHORT_LABELS so the
 * buttons are small enough to fit in the detail header without dominating
 * the title.
 */
export function StatusTabs({
  value,
  onChange,
  readOnly = false,
  className,
}: StatusTabsProps) {
  return (
    <div
      className={cn('inline-flex flex-wrap gap-1', className)}
      role="radiogroup"
      aria-label="Status"
    >
      {STATUS_OPTIONS.map(opt => {
        const isActive = value === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            disabled={readOnly}
            onClick={() => { if (!readOnly && opt.value !== value) onChange?.(opt.value) }}
            className={statusTabVariants({ active: isActive, size: 'sm' })}
          >
            {CATEGORIES_STATUS_OPTIONS.find(o => o.value === opt.value)?.shortLabel ?? opt.label.split(' ')[0]}
          </button>
        )
      })}
    </div>
  )
}
