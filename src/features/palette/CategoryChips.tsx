import { CATEGORIES, type CategoryKey } from '@/lib/categories'

interface CategoryChipsProps {
  mode: 'search' | 'provider' | 'manual'
  value: CategoryKey[]
  onChange: (categories: CategoryKey[]) => void
  disabled?: boolean
  categories?: CategoryKey[]
}

export function CategoryChips({ mode, value, onChange, disabled = false, categories }: CategoryChipsProps) {
  const single = mode !== 'search'
  const label =
    mode === 'provider' ? 'Choose one category' : mode === 'manual' ? 'Category' : 'Filter library categories'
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
    <div
      className={`category-chips category-chips-${mode}`}
      role={single ? 'radiogroup' : 'group'}
      aria-label={label}
      onKeyDown={handleKeyDown}
    >
      {mode === 'search' && (
        <button
          type="button"
          className={!selected.length ? 'selected' : ''}
          aria-pressed={!selected.length}
          disabled={disabled}
          onClick={() => onChange([])}
        >
          All
        </button>
      )}
      {available.map((item) => {
        const category = item.key as CategoryKey
        const active = selected.includes(category)
        return (
          <button
            key={category}
            type="button"
            role={single ? 'radio' : undefined}
            aria-label={item.label}
            aria-checked={single ? active : undefined}
            aria-pressed={single ? undefined : active}
            tabIndex={single ? (active || (!selected.length && available[0]?.key === category) ? 0 : -1) : undefined}
            className={active ? 'selected' : ''}
            disabled={disabled}
            onClick={() => select(category)}
          >
            {mode === 'manual' && <span aria-hidden="true">{item.emoji}</span>}
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
