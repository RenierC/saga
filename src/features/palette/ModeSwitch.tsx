import { Kbd } from '@/components/saga/ShortcutTooltip'
import type { PaletteMode } from '@/lib/palette'
import { cn } from '@/lib/utils'

const MODES = [
  ['default', 'Search', '/'],
  ['add', 'Add', '+'],
] as const

/** Search and Add as a compact control in the field's well, each half showing the key that opens it (hidden on
 * phones). The selection slides between them (200 ms, off under reduced motion). Corners are concentric: a 4 px
 * inset, so the well is the selection's radius plus 4 px. `tabs` is the underlined alternative on `/styleguide`. */
export function ModeSwitch({
  mode,
  onMode,
  shape = 'segment',
}: {
  mode: PaletteMode
  onMode: (mode: PaletteMode) => void
  shape?: 'segment' | 'tabs'
}) {
  const add = mode === 'add'
  const segment = shape === 'segment'
  const slide = 'transition-transform duration-base ease-out motion-reduce:transition-none'
  return (
    <div
      role="group"
      aria-label="Palette mode"
      className={cn(
        'relative grid grid-cols-2',
        segment
          ? 'shrink-0 gap-1 rounded-[calc(var(--radius-sm)+4px)] border border-input bg-background p-1'
          : 'w-fit gap-4 px-4',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute',
          slide,
          segment
            ? cn(
                'inset-y-1 left-1 w-[calc(50%-0.375rem)] rounded-sm bg-selected',
                add && 'translate-x-[calc(100%+0.25rem)]',
              )
            : cn(
                'bottom-0 left-4 h-0.5 w-[calc(50%-1rem-0.5rem)] rounded-full bg-primary',
                add && 'translate-x-[calc(100%+1rem)]',
              ),
        )}
      />
      {MODES.map(([key, label, keyHint]) => {
        const active = mode === key
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onMode(key)}
            className={cn(
              't-body relative flex items-center justify-center gap-1.5 transition-colors duration-fast',
              segment ? 'h-7 rounded-sm px-2.5 max-md:h-touch max-md:px-4' : 'h-9 px-1',
              active ? 'text-foreground' : 'text-foreground/70 hover:text-foreground',
              segment && !active && 'hover:bg-hover',
            )}
          >
            {label}
            {segment ? (
              <span aria-hidden="true" className="t-value opacity-60 max-md:hidden">
                {keyHint}
              </span>
            ) : (
              <Kbd>{keyHint}</Kbd>
            )}
          </button>
        )
      })}
    </div>
  )
}
