import { Chip, ChipRow } from '@/components/saga/Chip'
import { LibraryBig } from 'lucide-react'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'

interface CategoryChipsProps {
  /** `search` toggles any number of categories (none is All); `single` picks exactly one. */
  mode: 'search' | 'single'
  value: CategoryKey[]
  onChange: (categories: CategoryKey[]) => void
  disabled?: boolean
  categories?: CategoryKey[]
  label?: string
  /** Side padding matching the surface, so the row scrolls edge to edge. */
  className?: string
}

export function CategoryChips({
  mode,
  value,
  onChange,
  disabled = false,
  categories,
  label = 'Category',
  className,
}: CategoryChipsProps) {
  const single = mode === 'single'
  const available = (categories ?? CATEGORIES.map((item) => item.key))
    .map((key) => CATEGORIES.find((item) => item.key === key))
    .filter((item): item is (typeof CATEGORIES)[number] => Boolean(item))
  const selected = value.filter((category) => available.some((item) => item.key === category))

  function select(category: CategoryKey) {
    if (disabled || !available.some((item) => item.key === category)) return
    if (single) onChange([category])
    else onChange(selected.includes(category) ? selected.filter((item) => item !== category) : [...selected, category])
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (
      !single ||
      disabled ||
      !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) ||
      !available.length
    )
      return
    const current = available.findIndex((item) => item.key === selected[0])
    const start = current < 0 ? 0 : current
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? available.length - 1
          : (start + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + available.length) %
            available.length
    event.preventDefault()
    event.stopPropagation()
    const category = available[next].key as CategoryKey
    onChange([category])
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
  }

  return (
    <ChipRow className={className} role={single ? 'radiogroup' : 'group'} aria-label={label} onKeyDown={handleKeyDown}>
      {mode === 'search' && (
        <Chip selected={!selected.length} disabled={disabled} onClick={() => onChange([])}>
          <LibraryBig size={14} aria-hidden="true" />
          All
        </Chip>
      )}
      {available.map((item) => {
        const category = item.key as CategoryKey
        const active = selected.includes(category)
        return (
          <Chip
            key={category}
            role={single ? 'radio' : undefined}
            selected={active}
            tabIndex={single ? (active || (!selected.length && available[0]?.key === category) ? 0 : -1) : undefined}
            disabled={disabled}
            onClick={() => select(category)}
          >
            <item.icon size={14} aria-hidden="true" />
            {item.label}
          </Chip>
        )
      })}
    </ChipRow>
  )
}
