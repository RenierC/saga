import { Search } from 'lucide-react'
import { getCategoryLabel } from '@/lib/categories'
import { STATUS_UI, statusWord } from '@/lib/status'
import type { PaletteRow } from './usePaletteData'

export function SearchInput({
  value,
  onInput,
  inputRef,
  placeholder,
}: {
  value: string
  onInput: (text: string) => void
  inputRef: React.RefObject<HTMLInputElement | null>
  placeholder: string
}) {
  return (
    <div className="palette-input-row">
      <span className="palette-input-lead" aria-hidden="true">
        <Search size={16} />
      </span>
      <input
        ref={inputRef}
        className="palette-input"
        aria-label={placeholder.replace(/[.…]+$/, '')}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onInput(event.target.value)}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore="true"
        data-bw="ignore"
      />
      {value && (
        <button
          type="button"
          className="palette-input-clear"
          aria-label="Clear search"
          onClick={() => {
            onInput('')
            requestAnimationFrame(() => inputRef.current?.focus())
          }}
        >
          ×
        </button>
      )}
    </div>
  )
}

/** One result: cover, title, then category · year · source, and the item's status and rating when it's in the library. */
export function ResultRow({
  index,
  row,
  selected,
  showAdded = false,
  onClick,
  onMouseEnter,
}: {
  index?: number
  row: PaletteRow
  selected: boolean
  showAdded?: boolean
  onClick: () => void
  onMouseEnter: () => void
}) {
  const subtitle = row.subtitle?.trim() && row.subtitle.trim() !== String(row.year ?? '') ? row.subtitle.trim() : null
  const meta = [getCategoryLabel(row.category), row.year, subtitle].filter((value) => value != null)
  return (
    <button
      type="button"
      className={`result-item ${selected ? 'selected' : ''} ${row.itemId ? 'in-library' : ''}`}
      data-ri={index}
      data-selected={selected || undefined}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
    >
      <div className="result-img">
        {row.coverUrl ? <img src={row.coverUrl} alt="" loading="lazy" decoding="async" /> : row.title.slice(0, 1)}
      </div>
      <div className="result-info">
        <p className="result-title">{row.title}</p>
        <p className="result-sub">
          {meta.join(' · ')}
          {row.status && (
            <>
              {' '}
              · <span className={STATUS_UI[row.status].text}>{statusWord(row.status, row.category)}</span>
            </>
          )}
          {row.rating != null && (
            <>
              {' '}
              · <span className="result-rating">★ {row.rating}/10</span>
            </>
          )}
        </p>
      </div>
      {showAdded && row.itemId && <span className="result-added">✓ Added</span>}
    </button>
  )
}
