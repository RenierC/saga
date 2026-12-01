import { useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, Clapperboard, Gamepad2, Maximize2, Popcorn } from 'lucide-react'
import { getCategoryLabel, type CategoryKey } from '@/lib/categories'

export type Fact = { label: string; value: ReactNode }

const ICONS = { movies: Popcorn, books: BookOpen, games: Gamepad2, series: Clapperboard, anime: Clapperboard } as const

/** The detail page's chrome: a back link and "Edit details" above the content. */
export function DetailPageFrame({ onBack, onEdit, children, overlays, showEdit = true }: {
  onBack: () => void; onEdit: () => void; children: ReactNode; overlays?: ReactNode; showEdit?: boolean
}) {
  return <div className="cmd-detail-page flex-1 overflow-y-auto">
    <div className="cmd-detail-canvas">
      <header className="cmd-detail-route-head">
        <button type="button" onClick={onBack} className="cmd-detail-back" title="Back to gallery"><ArrowLeft size={13} /><span className="hidden sm:inline">Back to gallery</span><span className="sm:hidden">Back</span></button>
        {showEdit && <button type="button" onClick={onEdit} className="cmd-detail-edit">Edit details</button>}
      </header>
      <div className="cmd-detail-b-layout">{children}</div>
    </div>
    {overlays}
  </div>
}

/** One layout for every category: hero, About, the personal section, then history. */
export function ItemFrame({ category, title, year, coverUrl, providerHref, providerLabel, description, facts, coverButtonRef, onCoverClick, rating, status, progress, count, notes, revisit, history }: {
  category: CategoryKey; title: string; year: number | null; coverUrl: string | null
  providerHref: string | null; providerLabel: string | null; description: string | null; facts: Fact[]
  coverButtonRef: RefObject<HTMLButtonElement | null>; onCoverClick: () => void
  rating: ReactNode; status: ReactNode; progress: ReactNode; count: ReactNode; notes: ReactNode; revisit: ReactNode; history: ReactNode
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const [wide, setWide] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const showCover = coverUrl !== null && broken !== coverUrl
  const Icon = ICONS[category]
  return <>
    <header className="cmd-detail-hero">
      <div className="cmd-detail-identity">
        <div className="cmd-detail-cover-column">
          <button ref={coverButtonRef} type="button" className="cmd-detail-cover" onClick={onCoverClick} disabled={!showCover} aria-label={showCover ? `View full-size cover for ${title}` : 'No cover artwork available'}>
            {showCover
              ? <img className={wide === coverUrl ? 'is-landscape' : undefined} src={coverUrl} alt="" onError={() => setBroken(coverUrl)} onLoad={event => { if (event.currentTarget.naturalWidth > event.currentTarget.naturalHeight) setWide(coverUrl) }} />
              : <Icon aria-hidden="true" />}
            {showCover && <span className="cmd-detail-cover-enlarge-cue" aria-hidden="true"><Maximize2 size={15} /></span>}
          </button>
        </div>
        <div className="cmd-detail-identity-text">
          <h1 className="cmd-detail-title">{title}</h1>
          <div className="cmd-detail-meta">{year ? `${year} · ` : ''}{getCategoryLabel(category)}</div>
          <div className="cmd-detail-hero-controls">{rating}{status}</div>
        </div>
      </div>
      <details className="cmd-detail-reference"><summary>About</summary>
        <div className="cmd-detail-about-content">
          {providerHref && providerLabel && <a className="cmd-detail-provider" href={providerHref} target="_blank" rel="noopener noreferrer">{providerLabel} <ArrowUpRight size={13} aria-hidden="true" /></a>}
          {description && <section className="space-y-2"><h3 className="cmd-detail-section-label">Synopsis</h3>
            <div className={`cmd-detail-synopsis ${expanded ? 'is-expanded' : ''}`}><p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-foreground">{description}</p></div>
            {description.length > 280 && <button type="button" className="cmd-detail-disclosure" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>{expanded ? 'Show less' : 'Show more'}</button>}</section>}
          {facts.length > 0 && <details className="cmd-detail-subordinate"><summary>Facts</summary>
            <div className="space-y-4 pt-4"><dl className="grid grid-cols-[130px_1fr] gap-x-[18px] gap-y-[6px]">
              {facts.map(row => <div key={row.label} className="contents"><dt className="cmd-detail-fact-label">{row.label}</dt><dd className="cmd-detail-fact-value">{row.value}</dd></div>)}
            </dl></div></details>}
        </div>
      </details>
    </header>
    <section className="cmd-detail-personal" aria-label="Personal tracking">
      {progress}{count}{notes}{revisit}
    </section>
    <section className="cmd-detail-activity"><div className="cmd-detail-activity-scroll max-h-[320px] overflow-y-auto pt-2">{history}</div></section>
  </>
}
