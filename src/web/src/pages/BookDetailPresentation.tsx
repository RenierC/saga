import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ArrowUpRight, Film, Maximize2 } from 'lucide-react'
import { getCategoryLabel } from '@/lib/categories'
import { BookCoverArtwork } from '@/components/BookCoverArtwork'

export type BookPresentationItem = {
  id: string
  title: string
  year: number | null
  coverImage: string | null
  coverState?: 'none' | 'loading' | 'failed' | 'absent' | 'ready' | 'custom_loading' | 'custom_failed'
  rating: number | null
  status: string
  notes: string | null
  updatedAt: string | null
  consumptionCount: number | null
  revisit: number | null
}

export type BookReferenceData = {
  author: string | null
  publishedYear: number | null
  publisher: string | null
  totalPages: number | null
  isbn: string | null
  edition: string | null
  language: string | null
  description: string | null
  genres: string[] | null
  source: { provider: string; id: string; summary: string; canonicalUrl: string | null }
}

export function DetailPageFrame({ onBack, onEdit, children, overlays, showEdit = true }: {
  onBack: () => void
  onEdit: () => void
  children: ReactNode
  overlays?: ReactNode
  showEdit?: boolean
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

export function BookDetailPresentation({ item, details, providerHref, providerLabel, coverButtonRef, onCoverClick, synopsisExpanded, onSynopsisExpanded, ratingControl, statusControl, progressControl, countControl, notesControl, revisitControl, historyControl, coverFeedback = false }: {
  item: BookPresentationItem
  details: BookReferenceData
  providerHref: string | null
  providerLabel: string | null
  coverButtonRef: RefObject<HTMLButtonElement | null>
  onCoverClick: () => void
  synopsisExpanded: boolean
  onSynopsisExpanded: (expanded: boolean) => void
  ratingControl: ReactNode
  statusControl: ReactNode
  progressControl: ReactNode
  countControl: ReactNode
  notesControl: ReactNode
  revisitControl: ReactNode
  historyControl: ReactNode
  coverFeedback?: boolean
}) {
  const [failedArtwork, setFailedArtwork] = useState<{ id: string; src: string | null } | null>(null)
  const coverFailed = failedArtwork?.id === item.id && failedArtwork.src === item.coverImage
  const [coverLandscape, setCoverLandscape] = useState(false)
  const [coverAnnouncement, setCoverAnnouncement] = useState<string | null>(null)
  const artworkOwner = useRef({ id: item.id, src: item.coverImage })
  if (artworkOwner.current.id !== item.id || artworkOwner.current.src !== item.coverImage) {
    artworkOwner.current = { id: item.id, src: item.coverImage }
  }
  const coverFitOwner = useRef(item.id)
  useLayoutEffect(() => {
    if (coverFitOwner.current !== item.id) {
      coverFitOwner.current = item.id
      setCoverLandscape(false)
    } else if (!item.coverImage) setCoverLandscape(false)
  }, [item.id, item.coverImage])
  const externalMetaRows = [
    ...(details.author ? [{ label: 'Author', value: details.author }] : []),
    ...(details.publishedYear != null ? [{ label: 'Published', value: String(details.publishedYear) }] : []),
    ...(details.publisher ? [{ label: 'Publisher', value: details.publisher }] : []),
    ...(details.totalPages != null ? [{ label: 'Total pages', value: String(details.totalPages) }] : []),
    ...(details.isbn ? [{ label: 'ISBN', value: details.isbn }] : []),
    ...(details.edition ? [{ label: 'Edition', value: details.edition }] : []),
    ...(details.language ? [{ label: 'Language', value: details.language }] : []),
    ...(details.genres?.length ? [{ label: 'Genres', value: details.genres.join(', ') }] : []),
  ]
  return <>
    <div className="cmd-detail-hero">
      <div className="cmd-detail-identity">
        <div className="cmd-detail-cover-column">
          <button ref={coverButtonRef} type="button" className="cmd-detail-cover" onClick={onCoverClick} disabled={!item.coverImage || coverFailed} aria-label={item.coverImage && !coverFailed ? `View full-size cover for ${item.title}` : 'No cover artwork available'}>
          {coverFeedback ? <BookCoverArtwork itemId={item.id} src={item.coverImage} alt=""
              processing={item.coverState === 'loading' || item.coverState === 'custom_loading'}
              objectFit={coverLandscape ? 'contain' : 'cover'}
              fallback={<Film aria-hidden="true" />}
              onStatusChange={setCoverAnnouncement}
              onLoad={image => { if (artworkOwner.current.id === item.id && artworkOwner.current.src === item.coverImage) setCoverLandscape(image.naturalWidth > image.naturalHeight) }}
              onError={() => { if (artworkOwner.current.id === item.id && artworkOwner.current.src === item.coverImage) setFailedArtwork({ id: item.id, src: item.coverImage }) }} />
              : item.coverImage && !coverFailed ? <img className={coverLandscape ? 'is-landscape' : undefined} src={item.coverImage} alt="" onLoad={event => { if (artworkOwner.current.id === item.id && artworkOwner.current.src === item.coverImage) setCoverLandscape(event.currentTarget.naturalWidth > event.currentTarget.naturalHeight) }} onError={() => { if (artworkOwner.current.id === item.id && artworkOwner.current.src === item.coverImage) setFailedArtwork({ id: item.id, src: item.coverImage }) }} /> : <Film aria-hidden="true" />}
            {item.coverImage && !coverFailed && <span className="cmd-detail-cover-enlarge-cue" aria-hidden="true"><Maximize2 size={15} /></span>}
          </button>
        </div>
        <div className="cmd-detail-identity-text">
          <h1 className="cmd-detail-title">{item.title}</h1>
          <div className="cmd-detail-meta">{(item.year || details.publishedYear) ? `${item.year || details.publishedYear} · ` : ''}{getCategoryLabel('books')}</div>
          <div className="cmd-detail-hero-controls">{ratingControl}{statusControl}</div>
        </div>
      </div>
      <details className="cmd-detail-reference"><summary>About</summary>
        <div className="cmd-detail-about-content">
          {providerHref && providerLabel ? <a className="cmd-detail-provider" href={providerHref} target="_blank" rel="noopener noreferrer">{providerLabel} <ArrowUpRight size={13} aria-hidden="true" /></a> : providerLabel && <p className="cmd-detail-provider">{providerLabel}{details.source.id ? ` · ${details.source.id}` : ''}</p>}
          {details.source.summary && <p className="text-sm leading-relaxed text-muted-foreground" aria-label="Provider summary">{details.source.summary}</p>}
          {details.description && <section className="space-y-2"><h3 className="cmd-detail-section-label">Synopsis</h3><div className={`cmd-detail-synopsis ${synopsisExpanded ? 'is-expanded' : ''}`}><p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-foreground">{details.description}</p></div>{details.description.length > 280 && <button type="button" className="cmd-detail-disclosure" aria-expanded={synopsisExpanded} onClick={() => onSynopsisExpanded(!synopsisExpanded)}>{synopsisExpanded ? 'Show less' : 'Read more'}</button>}</section>}
          {externalMetaRows.length > 0 && <details className="cmd-detail-subordinate"><summary>Book facts</summary><div className="space-y-4 pt-4"><dl className="grid grid-cols-[118px_1fr] gap-x-[18px] gap-y-[6px]">{externalMetaRows.map(row => <div key={row.label} className="contents"><dt className="cmd-detail-fact-label">{row.label}</dt><dd className="cmd-detail-fact-value">{row.value}</dd></div>)}</dl></div></details>}
        </div>
      </details>
    </div>
    {coverFeedback && <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{coverAnnouncement ?? ''}</div>}
    <section className="cmd-detail-personal" aria-label="Personal tracking">
      <div className="cmd-detail-tracking">{progressControl}</div>
      {countControl}
      {notesControl}
      {revisitControl}
    </section>
    <section className="cmd-detail-activity"><div className="cmd-detail-activity-scroll max-h-[320px] overflow-y-auto pt-2">{historyControl}</div></section>
  </>
}
