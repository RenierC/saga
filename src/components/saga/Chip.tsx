import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** Saga's outlined square control: a border and a surface fill at rest, so it reads as tappable before it's touched.
 * Drawn 32 px; on phones a pseudo-element stretches the hit area to 44 px (6 px above and below), so a row of them
 * needs about 12 px of room above and below. Chips and the picker control share it. */
export const outlinedControl =
  "t-body relative items-center gap-1.5 rounded-md border px-2.5 transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50 h-8 max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-1.5 max-md:after:content-['']"

/** How an outlined control answers the pointer: the strong border and the hover fill. Every outlined control, chip
 * and picker control uses it, so the hover changes in one place. */
export const controlHover = 'hover:border-selected-border hover:bg-hover'

/** An outlined control whose menu or sheet is open reads as chosen (Radix and the Picker set `data-state`). */
export const controlOpen = 'data-[state=open]:border-selected-border data-[state=open]:bg-selected'

/** The chevron on a control that opens a menu or sheet: it turns over while that is open (the control carries
 * `group`). */
export const openChevron = 'text-muted-foreground transition-transform group-data-[state=open]:rotate-180'

/** The look of a chosen control: the selected fill and the strong border. */
export const controlSelected = 'border-selected-border bg-selected text-foreground'

/** The chip's look, for a chip that is a link rather than a toggle (the shelf's categories). */
export const chipClass = (selected: boolean) =>
  cn(
    outlinedControl,
    'inline-flex shrink-0 whitespace-nowrap',
    selected ? controlSelected : cn('border-border bg-surface text-foreground/80 hover:text-foreground', controlHover),
  )

/** A toggle choice in the outlined style. Selected is filled with the strong border; the rest sit on the surface.
 * Put an icon first when there is one. Pass `role="radio"` for a one-of-many group. */
export function Chip({ selected, className, ...props }: { selected: boolean } & ComponentProps<'button'>) {
  const radio = props.role === 'radio'
  return (
    <button
      type="button"
      aria-pressed={radio ? undefined : selected}
      aria-checked={radio ? selected : undefined}
      className={cn(chipClass(selected), className)}
      {...props}
    />
  )
}

/** One line of chips that scrolls sideways and never wraps. The far edge fades, so a cut-off chip says the row
 * scrolls; the trailing spacer lets the last chip clear the fade. The vertical padding keeps the chips' 44 px hit
 * areas inside the scroller. Give it the side padding of the surface it sits in. */
export function ChipRow({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex items-center gap-1.5 overflow-x-auto py-1.5 [scrollbar-width:none] [mask-image:linear-gradient(to_right,var(--foreground)_calc(100%-2rem),transparent)] [&::-webkit-scrollbar]:hidden',
        className,
      )}
      {...props}
    >
      {children}
      <span aria-hidden="true" className="w-4 shrink-0" />
    </div>
  )
}
