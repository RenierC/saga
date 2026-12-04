import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** A toggle choice. The selected chip is filled and outlined; the rest stay quiet until hovered, but never faint.
 * Pass `role="radio"` for a one-of-many group. */
export function Chip({ selected, className, ...props }: { selected: boolean } & ComponentProps<'button'>) {
  const radio = props.role === 'radio'
  return (
    <button
      type="button"
      aria-pressed={radio ? undefined : selected}
      aria-checked={radio ? selected : undefined}
      className={cn(
        't-body inline-flex h-7 items-center gap-1 rounded-md border px-2.5 transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50',
        selected
          ? 'border-selected-border bg-selected text-foreground'
          : 'border-transparent text-foreground/70 hover:bg-hover hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}
