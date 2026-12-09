import type { PaletteMode } from '@/lib/palette'
import { cn } from '@/lib/utils'

const MODES = [
  ['default', 'Search', '/'],
  ['add', 'Add', '+'],
] as const

/** Search and Add as a compact control beside the field, each half showing the key that opens it. Desktop only: on
 * phones the bottom bar's Search and Add switch modes. The selection slides between them (200 ms, off under reduced motion). Corners are concentric: a 4 px
 * inset, so the well is the selection's radius plus 4 px. */
export function ModeSwitch({ mode, onMode }: { mode: PaletteMode; onMode: (mode: PaletteMode) => void }) {
  const add = mode === 'add'
  return (
    <div
      role="group"
      aria-label="Palette mode"
      className="relative grid shrink-0 grid-cols-2 max-md:hidden gap-1 rounded-[calc(var(--radius-sm)+4px)] border border-input bg-background p-1"
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-1 left-1 w-[calc(50%-0.375rem)] rounded-sm bg-selected transition-transform duration-base ease-out motion-reduce:transition-none',
          add && 'translate-x-[calc(100%+0.25rem)]',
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
              't-body relative flex h-7 items-center justify-center gap-1.5 rounded-sm px-2.5 transition-colors duration-fast',
              active ? 'text-foreground' : 'text-foreground/70 hover:bg-hover hover:text-foreground',
            )}
          >
            {label}
            <span aria-hidden="true" className="t-value opacity-60">
              {keyHint}
            </span>
          </button>
        )
      })}
    </div>
  )
}
