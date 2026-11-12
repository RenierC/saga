import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/**
 * Tri-state select for "would revisit" intent.
 *
 * Three states, intentionally ordered No → ? → Yes to mirror the
 * decision flow described in the UX handoff:
 *   - false  = No     (user has decided they wouldn't)
 *   - null   = ?      (Unknown — meaningful data, not the same as No)
 *   - true   = Yes    (user has decided they would)
 *
 * The component is uncontrolled-by-default (renders the value as
 * committed), but emits onChange so the parent can persist. The
 * parent is responsible for the PATCH.
 */
export type TriState = boolean | null

// Separate cva for each state avoids boolean|null variant key collision
const triStateNoVariants = cva(
  'inline-flex items-center justify-center rounded-md border px-3.5 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60',
  {
    variants: {
      selected: {
        true: 'border-red-500/50 bg-red-500/15 text-red-300',
        false: 'border-border bg-card/40 text-muted-foreground hover:border-red-500/40 hover:text-red-300',
      },
    },
    defaultVariants: {
      selected: false,
    },
  },
)

const triStateUnknownVariants = cva(
  'inline-flex items-center justify-center rounded-md border px-3.5 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60',
  {
    variants: {
      selected: {
        true: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
        false: 'border-border bg-card/40 text-muted-foreground hover:border-sky-400/40 hover:text-foreground',
      },
    },
    defaultVariants: {
      selected: false,
    },
  },
)

const triStateYesVariants = cva(
  'inline-flex items-center justify-center rounded-md border px-3.5 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60',
  {
    variants: {
      selected: {
        true: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
        false: 'border-border bg-card/40 text-muted-foreground hover:border-emerald-400/40 hover:text-foreground',
      },
    },
    defaultVariants: {
      selected: false,
    },
  },
)

export type { VariantProps as TriStateSelectVariantProps }

type TriStateKey = 'no' | 'unknown' | 'yes'

interface TriStateOption {
  key: TriStateKey
  state: TriState
  label: string
  variants: typeof triStateNoVariants | typeof triStateUnknownVariants | typeof triStateYesVariants
}

const TRI_STATE_OPTIONS: TriStateOption[] = [
  {
    key: 'no',
    state: false,
    label: '✗',
    variants: triStateNoVariants,
  },
  {
    key: 'unknown',
    state: null,
    label: '?',
    variants: triStateUnknownVariants,
  },
  {
    key: 'yes',
    state: true,
    label: '✓',
    variants: triStateYesVariants,
  },
]

interface TriStateSelectProps {
  value: TriState
  onChange?: (next: TriState) => void
  /** Label shown to the left of the buttons, e.g. "Rewatch?" */
  label?: string
  /** Per-locale noun: "Rewatch" / "Reread" */
  noun?: string
  /** Disable interaction. */
  readOnly?: boolean
  className?: string
  /** Use words for compact, scannable detail-page revisit controls. */
  presentation?: 'symbols' | 'words'
}

export function TriStateSelect({
  value,
  onChange,
  label,
  noun,
  readOnly = false,
  className,
  presentation = 'symbols',
}: TriStateSelectProps) {
  const handleClick = (next: TriState) => {
    if (readOnly) return
    if (onChange) onChange(next)
  }

  return (
    <div className={cn('inline-flex items-center gap-2', presentation === 'words' && 'cmd-tristate-words', className)}>
      {label && (
        <span className="text-xs font-medium text-muted-foreground shrink-0">
          {label}
        </span>
      )}
      <div
        className="inline-flex items-center rounded-full bg-secondary/50 p-0.5"
        role="radiogroup"
        aria-label={label ?? (noun ? `${noun}?` : 'Tri-state select')}
      >
        {TRI_STATE_OPTIONS.map(opt => {
          const isActive = value === opt.state
          return (
            <button
              key={opt.key}
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={presentation === 'words' ? (opt.state === false ? 'No' : opt.state === null ? 'Undecided' : 'Yes') : opt.label}
              disabled={readOnly}
              onClick={() => handleClick(opt.state)}
              className={opt.variants({ selected: isActive })}
            >
              <span className="tabular-nums">{presentation === 'words' ? (opt.state === false ? 'No' : opt.state === null ? 'Undecided' : 'Yes') : opt.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
