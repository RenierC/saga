import type { ReactNode } from 'react'
import { Plus, Search, X } from 'lucide-react'
import type { Id } from '@convex/_generated/dataModel'
import { CoverImage } from '@/components/saga/CoverImage'
import { getCategoryLabel } from '@/lib/categories'
import { STATUS_UI, statusWord } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { Category } from '@/lib/categories'
import type { Status } from '@/lib/status'

/** One result line: a library item, or a provider result (with `itemId` once it is in the library). */
export type ResultItem = {
  key: string
  category: Category
  title: string
  year: number | null
  coverUrl: string | null
  subtitle?: string
  status?: Status
  rating?: number | null
  itemId?: Id<'items'>
}

/** The query field: a search field (the phone keyboard shows `enterKeyHint`), with a clear button once there is text. */
export function SearchInput({
  value,
  onInput,
  inputRef,
  placeholder,
  label,
  enterKeyHint = 'search',
  onKeyDown,
}: {
  value: string
  onInput: (text: string) => void
  inputRef: React.RefObject<HTMLInputElement | null>
  placeholder: string
  label: string
  enterKeyHint?: 'search' | 'done'
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
}) {
  return (
    <div className="flex h-10 min-w-[12rem] flex-1 items-center gap-2 rounded-[calc(var(--radius-sm)+4px)] border border-input bg-background px-3 focus-within:border-ring max-md:h-touch">
      <Search size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint={enterKeyHint}
        className="t-body min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onInput(event.target.value)}
        onKeyDown={onKeyDown}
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
          aria-label="Clear search"
          className="flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground max-md:size-touch"
          onClick={() => {
            onInput('')
            requestAnimationFrame(() => inputRef.current?.focus())
          }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

/** One result: cover, title, then category · year · source, and the item's status and rating when it's in the library.
 * In Add, an added result drops the status (its own menu, passed as `trailing`, says it) and reads "Added"; on phones
 * one that would be added shows a + at the end. */
export function ResultRow({
  index,
  row,
  selected,
  inAdd = false,
  trailing,
  onClick,
  onMouseEnter,
}: {
  index?: number
  row: ResultItem
  selected: boolean
  inAdd?: boolean
  trailing?: ReactNode
  onClick: () => void
  onMouseEnter: () => void
}) {
  const subtitle = row.subtitle?.trim() && row.subtitle.trim() !== String(row.year ?? '') ? row.subtitle.trim() : null
  const meta = [getCategoryLabel(row.category), row.year, subtitle].filter((value) => value != null)
  const added = inAdd && row.itemId
  const adds = inAdd && !row.itemId
  return (
    <div className="relative">
      <button
        type="button"
        data-ri={index}
        data-selected={selected || undefined}
        onClick={onClick}
        onMouseEnter={onMouseEnter}
        className={cn(
          'flex min-h-[4.5rem] w-full items-center gap-3 rounded-md border border-transparent p-2 text-left transition-colors duration-fast hover:bg-hover',
          selected && 'border-selected-border bg-selected',
          trailing && 'pr-36 max-md:pr-32',
        )}
      >
        <span className="relative block h-[66px] w-11 shrink-0 overflow-hidden rounded-cover bg-surface">
          <CoverImage src={row.coverUrl} alt="" title={row.title} category={row.category} compact />
        </span>
        <span className="min-w-0 flex-1">
          <span className="t-caption line-clamp-2 break-words">{row.title}</span>
          <span className="result-sub t-body block truncate text-muted-foreground">
            {meta.join(' · ')}
            {!inAdd && row.status && (
              <>
                {' '}
                · <span className={STATUS_UI[row.status].text}>{statusWord(row.status, row.category)}</span>
              </>
            )}
            {!inAdd && row.rating != null && (
              <>
                {' '}
                · <span className="t-value text-rating">★ {row.rating}/10</span>
              </>
            )}
            {added && <span className="sr-only"> · Added</span>}
          </span>
        </span>
        {adds && (
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-surface text-foreground md:hidden"
          >
            <Plus size={18} />
          </span>
        )}
      </button>
      {trailing && <div className="absolute top-1/2 right-3 -translate-y-1/2">{trailing}</div>}
    </div>
  )
}
