import type { ResolverHit } from './primitives'
import { getCategoryLabel } from '@/lib/categories'
import { formatStatusLabel } from '@/lib/itemPresentation'

export function InputRow({ visibleValue, onInput, onClear, inputRef, placeholder }: {
  visibleValue: string
  onInput: (text: string) => void
  onClear: () => void
  inputRef: React.RefObject<HTMLInputElement>
  placeholder: string
}) {
  return <div className="cmd-input-row">
    <span className="cmd-input-lead" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg></span>
    <input ref={inputRef} className="cmd-input" aria-label={placeholder.replace(/[.…]+$/, '')} placeholder={placeholder} value={visibleValue} onChange={event => onInput(event.target.value)} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore="true" data-bw="ignore" />
    {visibleValue && <button type="button" className="cmd-input-clear" aria-label="Clear search" onClick={() => { onClear(); requestAnimationFrame(() => inputRef.current?.focus()) }}>×</button>}
  </div>
}

export function ResultRowVisual({ hit, libraryMatch, showAdded = false }: {
  hit: ResolverHit
  libraryMatch?: { rating?: number | null; status?: string } | null
  showAdded?: boolean
}) {
  const inLibrary = Boolean(libraryMatch)
  const subtitle = hit.subtitle?.trim() && hit.subtitle.trim() !== String(hit.year ?? '').trim() ? hit.subtitle.trim() : null
  const metadata = [getCategoryLabel(hit.category), hit.year, subtitle].filter(value => value != null)
  return <>
    <div className="result-img">{hit.coverImage ? <img src={hit.coverImage} alt="" loading="lazy" decoding="async" /> : hit.title.slice(0, 1)}</div>
    <div className="result-info">
      <p className="result-title">{hit.snippet?.replace(/<\/?mark>/g, '') ?? hit.title}</p>
      <p className="result-sub">
        {metadata.join(' · ')}
        {inLibrary && libraryMatch?.status && <> · <span className={`result-status result-status-${libraryMatch.status}`}>{formatStatusLabel(libraryMatch.status).replace(/^\w/, letter => letter.toUpperCase())}</span></>}
        {inLibrary && libraryMatch?.rating != null && <> · <span className="result-rating">★ {libraryMatch.rating}/10</span></>}
      </p>
    </div>
    {showAdded && inLibrary && <span className="result-added">✓ Added</span>}
  </>
}

export function ResultRow({ ri, hit, selected, libraryMatch, showAdded = false, onClick, onMouseEnter }: {
  ri?: number | string
  hit: ResolverHit
  selected: boolean
  libraryMatch?: { rating?: number | null; status?: string } | null
  showAdded?: boolean
  onClick: () => void
  onMouseEnter: () => void
}) {
  return <button type="button" className={`result-item ${selected ? 'selected' : ''} ${libraryMatch ? 'in-library' : ''}`} data-ri={ri} data-selected={selected || undefined} onClick={onClick} onMouseEnter={onMouseEnter}>
    <ResultRowVisual hit={hit} libraryMatch={libraryMatch} showAdded={showAdded} />
  </button>
}

export function EmptyHint({ message, hint }: { message: string; hint: React.ReactNode }) {
  return <div className="cmd-empty"><p>{message}</p><p className="cmd-empty-hint">{hint}</p></div>
}
