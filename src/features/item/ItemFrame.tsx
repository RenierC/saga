import { useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ArrowUpRight, Maximize2 } from 'lucide-react'
import { categoryOf, type CategoryKey } from '@/lib/categories'
import './item.css'

export type Fact = { label: string; value: ReactNode }

/** The detail page's chrome: a back link and "Edit details" above the content. */
export function DetailPageFrame({
  onBack,
  onEdit,
  children,
  overlays,
}: {
  onBack: () => void
  onEdit?: () => void
  children: ReactNode
  overlays?: ReactNode
}) {
  return (
    <div className="detail-page flex-1 overflow-y-auto">
      <div className="detail-canvas">
        <header className="detail-route-head">
          <button type="button" onClick={onBack} className="detail-back" title="Back to gallery">
            <ArrowLeft size={13} />
            <span className="hidden sm:inline">Back to gallery</span>
            <span className="sm:hidden">Back</span>
          </button>
          {onEdit && (
            <button type="button" onClick={onEdit} className="detail-edit">
              Edit details
            </button>
          )}
        </header>
        <div className="detail-b-layout">{children}</div>
      </div>
      {overlays}
    </div>
  )
}

/** One layout for every category: hero, About, the personal section, then history. */
export function ItemFrame({
  category,
  title,
  year,
  coverUrl,
  providerHref,
  providerLabel,
  description,
  facts,
  coverButtonRef,
  onCoverClick,
  rating,
  status,
  progress,
  count,
  notes,
  revisit,
  history,
}: {
  category: CategoryKey
  title: string
  year: number | null
  coverUrl: string | null
  providerHref: string | null
  providerLabel: string | null
  description: string | null
  facts: Fact[]
  coverButtonRef: RefObject<HTMLButtonElement | null>
  onCoverClick: () => void
  rating: ReactNode
  status: ReactNode
  progress: ReactNode
  count: ReactNode
  notes: ReactNode
  revisit: ReactNode
  history: ReactNode
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const [wide, setWide] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const showCover = coverUrl !== null && broken !== coverUrl
  const { icon: Icon, label } = categoryOf(category)
  return (
    <>
      <header className="detail-hero">
        <div className="detail-identity">
          <div className="detail-cover-column">
            <button
              ref={coverButtonRef}
              type="button"
              className="detail-cover"
              onClick={onCoverClick}
              disabled={!showCover}
              aria-label={showCover ? `View full-size cover for ${title}` : 'No cover artwork available'}
            >
              {showCover ? (
                <img
                  className={wide === coverUrl ? 'is-landscape' : undefined}
                  src={coverUrl}
                  alt=""
                  onError={() => setBroken(coverUrl)}
                  onLoad={(event) => {
                    if (event.currentTarget.naturalWidth > event.currentTarget.naturalHeight) setWide(coverUrl)
                  }}
                />
              ) : (
                <Icon aria-hidden="true" />
              )}
              {showCover && (
                <span className="detail-cover-enlarge-cue" aria-hidden="true">
                  <Maximize2 size={15} />
                </span>
              )}
            </button>
          </div>
          <div className="detail-identity-text">
            <h1 className="detail-title">{title}</h1>
            <div className="detail-meta">
              {year ? `${year} · ` : ''}
              {label}
            </div>
            <div className="detail-hero-controls">
              {rating}
              {status}
            </div>
          </div>
        </div>
        <details className="detail-reference">
          <summary>About</summary>
          <div className="detail-about-content">
            {providerHref && providerLabel && (
              <a className="detail-provider" href={providerHref} target="_blank" rel="noopener noreferrer">
                {providerLabel} <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
            {description && (
              <section className="space-y-2">
                <h3 className="detail-section-label">Synopsis</h3>
                <div className={`detail-synopsis ${expanded ? 'is-expanded' : ''}`}>
                  <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-foreground">{description}</p>
                </div>
                {description.length > 280 && (
                  <button
                    type="button"
                    className="detail-disclosure"
                    aria-expanded={expanded}
                    onClick={() => setExpanded((open) => !open)}
                  >
                    {expanded ? 'Show less' : 'Show more'}
                  </button>
                )}
              </section>
            )}
            {facts.length > 0 && (
              <details className="detail-subordinate">
                <summary>Facts</summary>
                <div className="space-y-4 pt-4">
                  <dl className="grid grid-cols-[130px_1fr] gap-x-[18px] gap-y-[6px]">
                    {facts.map((row) => (
                      <div key={row.label} className="contents">
                        <dt className="detail-fact-label">{row.label}</dt>
                        <dd className="detail-fact-value">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </details>
            )}
          </div>
        </details>
      </header>
      <section className="detail-personal" aria-label="Personal tracking">
        {progress}
        {count}
        {notes}
        {revisit}
      </section>
      <section className="detail-activity">
        <div className="detail-activity-scroll max-h-[320px] overflow-y-auto pt-2">{history}</div>
      </section>
    </>
  )
}
