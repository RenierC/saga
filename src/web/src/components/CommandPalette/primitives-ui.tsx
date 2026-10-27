/**
 * Render primitives for the unified command palette.
 *
 * Each row component is a thin React wrapper over a class — the styling
 * lives in command.css and was ported from the v3 wireframe.
 */

import type { PageHit, ResolverHit } from './primitives'

// ── Input row ──────────────────────────────────────────────────────────────
export function InputRow({
  visibleValue,
  prefix,
  onInput,
  inputRef,
  children,
}: {
  visibleValue: string
  prefix: string | null
  onInput: (text: string) => void
  inputRef: React.RefObject<HTMLInputElement>
  children?: React.ReactNode
}) {
  return (
    <div className="cmd-input-row">
      <span className="cmd-input-lead" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
      </span>
      {prefix && <PrefixChip prefix={prefix} onClear={() => onInput('')} />}
      {children}
      <input
        ref={inputRef}
        className="cmd-input"
        placeholder="Type to search, add, or jump…"
        value={visibleValue}
        onChange={e => onInput(e.target.value)}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore="true"
        data-bw="ignore"
      />
      <span className="cmd-esc-chip">esc</span>
    </div>
  )
}

export function PrefixChip({ prefix, onClear }: { prefix: string; onClear: () => void }) {
  const label = prefix === '+' ? 'Add' : prefix === '>' ? 'Jump' : prefix
  return (
    <span className="prefix-chip" title="Click × to clear">
      {prefix !== '+' && <span className="prefix-chip-glyph">{prefix}</span>}
      <span>{label}</span>
      <button
        type="button"
        className="prefix-chip-clear"
        onClick={onClear}
        aria-label="Clear prefix"
      >×</button>
    </span>
  )
}

// ── Meta row (verbs on empty input) ──────────────────────────────────────
export function MetaRow({
  ri,
  prefix,
  glyph,
  title,
  sub,
  hint,
  selected,
  onClick,
  onMouseEnter,
}: {
  ri?: number | string
  prefix: '+' | '>'
  glyph: string
  title: string
  sub: string
  hint: string
  selected: boolean
  onClick: () => void
  onMouseEnter?: () => void
}) {
  return (
    <button
      type="button"
      className={`meta-row ${selected ? 'selected' : ''}`}
      data-prefix={prefix}
      data-ri={ri}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
    >
      <span className="meta-row-glyph">{glyph}</span>
      <div className="meta-row-info">
        <p className="meta-row-title">{title}</p>
        <p className="meta-row-sub">{sub}</p>
      </div>
      <span className="meta-row-hint">{hint}</span>
    </button>
  )
}

// ── Result row visual (shared between custom button and cmdk CommandItem) ──
export function ResultRowVisual({
  hit,
  libraryMatch,
  action,
}: {
  hit: ResolverHit
  /** What the item does: 'open' = library item navigate, 'add' = resolver add. */
  action: 'open' | 'add'
  /** If the user already has this item, surface the rating + status. */
  libraryMatch?: { rating?: number | null; status?: string } | null
}) {
  const cover = hit.coverImage
    ? <div className="result-img"><img src={hit.coverImage} alt="" loading="lazy" decoding="async" /></div>
    : <div className="result-img">{hit.title?.slice(0, 1) ?? '?'}</div>

  // Render snippet as plain text (strip FTS5 <mark> highlight tags)
  const plainText = hit.snippet?.replace(/<\/?mark>/g, '') ?? hit.title
  const titleHTML = <span>{plainText}</span>

  const isAlreadyInLibrary = !!libraryMatch
  const effectiveAction = isAlreadyInLibrary ? 'open' : action
  const libraryRating = libraryMatch?.rating
  const libraryStatus = libraryMatch?.status

  return (
    <>
      {cover}
      <div className="result-info">
        <p className="result-title">{titleHTML}</p>
        <p className="result-sub">
          {isAlreadyInLibrary && libraryRating != null && libraryRating > 0 ? (
            <>
              <span className="result-rating">★ {libraryRating}/10</span>
              {libraryStatus && <span className="result-sep">·</span>}
              {libraryStatus && <span>{libraryStatus}</span>}
              {!libraryRating && libraryStatus && <span>{libraryStatus}</span>}
            </>
          ) : (
            <>{hit.subtitle || hit.status || ''}</>
          )}
        </p>
        {isAlreadyInLibrary && (
          <p className="result-in-lib-tag">✓ In your library</p>
        )}
      </div>
      {!isAlreadyInLibrary && (
        <span className="result-action-chip" data-action={effectiveAction}>
          {effectiveAction === 'add' ? 'Add' : 'Open'}
        </span>
      )}
      {isAlreadyInLibrary && (
        <span className="result-action-chip" data-action="open">Open</span>
      )}
    </>
  )
}

// ── Result row (library + resolver hits) ──────────────────────────────────
export function ResultRow({
  ri,
  hit,
  action,
  selected,
  libraryMatch,
  onClick,
  onMouseEnter,
}: {
  ri?: number | string
  hit: ResolverHit
  /** What ↵/click does. 'open' = library item. 'add' = resolver hit. */
  action: 'open' | 'add'
  selected: boolean
  /** If the user already has this item, surface the rating + status. */
  libraryMatch?: { rating?: number | null; status?: string } | null
  onClick: () => void
  onMouseEnter: () => void
}) {
  const isAlreadyInLibrary = !!libraryMatch

  return (
    <button
      type="button"
      className={`result-item ${selected ? 'selected' : ''} ${isAlreadyInLibrary ? 'in-library' : ''}`}
      data-ri={ri}
      data-selected={selected || undefined}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
    >
      <ResultRowVisual hit={hit} libraryMatch={libraryMatch} action={action} />
    </button>
  )
}

// ── Page row (jump mode) ─────────────────────────────────────────────────
export function PageRow({
  ri,
  hit,
  selected,
  onClick,
  onMouseEnter,
}: {
  ri?: number | string
  hit: PageHit
  selected: boolean
  onClick: () => void
  onMouseEnter: () => void
}) {
  return (
    <button
      type="button"
      className={`result-item ${selected ? 'selected' : ''}`}
      data-ri={ri}
      data-selected={selected || undefined}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
    >
      <div className="result-img result-img--letter">{hit.title.slice(0, 1)}</div>
      <div className="result-info">
        <p className="result-title">{hit.title}</p>
        <p className="result-sub">{hit.sub}</p>
      </div>
      <span className="result-action-chip">Jump</span>
    </button>
  )
}

// ── Section label ─────────────────────────────────────────────────────────
export function SectionLabel({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="section-label">
      <span>{text}</span>
      {hint && <span className="kbd-hint">{hint}</span>}
    </div>
  )
}

// ── Empty state ───────────────────────────────────────────────────────────
export function EmptyHint({ message, hint }: { message: string; hint: React.ReactNode }) {
  return (
    <div className="cmd-empty">
      <p>{message}</p>
      <p className="cmd-empty-hint">{hint}</p>
    </div>
  )
}
