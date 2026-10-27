import * as React from 'react'
import { Star } from 'lucide-react'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

const starVariants = cva(
  'relative shrink-0 rounded-sm transition-transform duration-150',
  {
    variants: {
      readOnly: {
        true: '',
        false: 'cursor-pointer',
      },
      hover: {
        true: 'hover:scale-[1.08]',
        false: '',
      },
      pressed: {
        true: 'scale-[1.12] drop-shadow-[0_0_8px_var(--primary)]',
        false: '',
      },
    },
    defaultVariants: {
      readOnly: false,
      hover: false,
      pressed: false,
    },
  },
)

const SIZE_MAP = { sm: 12, md: 14, lg: 18 } as const

interface StarRatingProps {
  value: number | null
  onChange?: (v: number | null) => void
  /** Named size tokens — sm=12px, md=14px, lg=18px */
  size?: 'sm' | 'md' | 'lg'
  readOnly?: boolean
  className?: string
  /** Show numeric value to the left of the stars */
  showValue?: boolean
  /** Show the / 10 suffix next to the numeric value */
  showScaleLabel?: boolean
  /** Placeholder shown when value is null */
  placeholder?: string
}

export function StarRating({ value, onChange, size = 'md', readOnly = false, className, showValue = false, showScaleLabel = showValue, placeholder = '—' }: StarRatingProps) {
  const [hover, setHover] = React.useState<number | null>(null)
  const [pressedValue, setPressedValue] = React.useState<number | null>(null)
  const [valuePulse, setValuePulse] = React.useState(false)

  const pixelSize = SIZE_MAP[size]

  const displayValue = hover ?? value ?? null

  // Pulse animation when committed value changes
  React.useEffect(() => {
    if (!showValue) return
    setValuePulse(true)
    const t = window.setTimeout(() => setValuePulse(false), 180)
    return () => window.clearTimeout(t)
  }, [value, showValue])

  function getValue(e: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>, starIndex: number) {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left
    const isHalf = x < rect.width / 2
    // Re's 10-point scale: each star = 2 pts, half star = 1 pt
    return clamp(starIndex * 2 - (isHalf ? 1 : 0), 0, 10)
  }

  function commit(next: number) {
    if (readOnly) return
    // Clicking the same value again resets to 0 (not null/unrated)
    const committed = value === next ? 0 : next
    setPressedValue(next)
    window.setTimeout(() => setPressedValue(null), 220)
    onChange?.(committed)
  }

  const w = pixelSize * 1.5
  const h = pixelSize

  return (
    <div
      aria-label="Personal rating"
      className={cn('inline-flex items-center gap-2', className)}
      role="group"
    >
      <div
        className="inline-flex items-center gap-0.5"
        onPointerLeave={() => !readOnly && setHover(null)}
      >
        {/* Invisible hit area before star 1 — lets user hover to 0 */}
        <div
          className="shrink-0 cursor-pointer"
          style={{ width: 4, height: pixelSize }}
          onPointerEnter={() => !readOnly && setHover(0)}
          onClick={e => !readOnly && commit(getValue(e, 1))}
        />
        {[1, 2, 3, 4, 5].map(i => {
          const fullThreshold = i * 2
          const halfThreshold = fullThreshold - 1
          const isFull = displayValue !== null && displayValue >= fullThreshold
          const isHalf = displayValue !== null && !isFull && displayValue >= halfThreshold
          const fillPct = isFull ? 1 : isHalf ? 0.5 : 0
          const isPressed = pressedValue !== null && displayValue !== null && displayValue >= halfThreshold

          return (
            <div
              aria-label={`Set rating to ${halfThreshold} or ${fullThreshold}`}
              key={i}
              className={starVariants({ readOnly, hover: !readOnly, pressed: isPressed })}
              role="button"
              tabIndex={readOnly ? -1 : 0}
              style={{ width: w, height: h }}
              onPointerEnter={e => !readOnly && setHover(getValue(e, i))}
              onPointerMove={e => !readOnly && setHover(getValue(e, i))}
              onClick={e => !readOnly && commit(getValue(e, i))}
              onKeyDown={e => {
                if (readOnly || (e.key !== 'Enter' && e.key !== ' ')) return
                e.preventDefault()
                commit(fullThreshold)
              }}
            >
              {/* Empty / background star */}
              <Star
                size={w}
                className="absolute inset-0 text-[var(--muted-foreground)]"
                style={{ width: w, height: h }}
              />
              {/* Filled overlay — clipped to fill proportion */}
              {fillPct > 0 && (
                <span
                  className="absolute left-0 top-0 overflow-hidden"
                  style={{ width: `${fillPct * 100}%`, height: h }}
                >
                  <Star
                    size={w}
                    className="text-[var(--star-color)] fill-[var(--star-color)] transition-all duration-150"
                    style={{ width: w, height: h }}
                  />
                </span>
              )}
            </div>
          )
        })}
      </div>
      {showValue && (
        <div className="inline-flex items-center gap-1 min-w-[4.5ch]">
          {displayValue != null ? (
            <span
              className={cn(
                'text-sm font-bold tabular-nums leading-none transition-all duration-200',
                valuePulse && 'scale-[1.08] text-[var(--primary)]',
                !valuePulse && 'text-foreground',
              )}
            >
              {displayValue}
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">{placeholder}</span>
          )}
          {showScaleLabel && displayValue != null && displayValue > 0 && (
            <span className="text-xs text-muted-foreground leading-none">/ 10</span>
          )}
        </div>
      )}
      {!showValue && showScaleLabel && <span className="text-sm text-muted-foreground leading-none">/ 10</span>}
      
    </div>
  )
}
