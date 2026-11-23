import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowUpRight, Film, Maximize2 } from 'lucide-react'
import { getCategoryLabel } from '@/lib/categories'
import { type BookPresentationItem } from './BookDetailPresentation'

export type MovieReferenceData = {
  runtime: number | null
  director: string | null
  plot: string | null
  genres: string[] | null
  imdbRating: number | null
}

export function MovieDetailPresentation({ item, details, providerHref, coverButtonRef, onCoverClick, synopsisExpanded, onSynopsisExpanded, ratingControl, statusControl, countControl, notesControl, revisitControl, historyControl }: {
  item: BookPresentationItem
  details: MovieReferenceData
  providerHref: string | null
  coverButtonRef: RefObject<HTMLButtonElement | null>
  onCoverClick: () => void
  synopsisExpanded: boolean
  onSynopsisExpanded: (expanded: boolean) => void
  ratingControl: ReactNode
  statusControl: ReactNode
  countControl: ReactNode
  notesControl: ReactNode
  revisitControl: ReactNode
  historyControl: ReactNode
}) {
  const [failedArtwork, setFailedArtwork] = useState<{ id: string; src: string | null } | null>(null)
  const coverFailed = failedArtwork?.id === item.id && failedArtwork.src === item.coverImage
  const [landscapeArtwork, setLandscapeArtwork] = useState<{ id: string; src: string; landscape: boolean } | null>(null)
  const coverLandscape = landscapeArtwork?.id === item.id && landscapeArtwork.src === item.coverImage && landscapeArtwork.landscape
  const artworkOwner = useRef({ id: item.id, src: item.coverImage })
  if (artworkOwner.current.id !== item.id || artworkOwner.current.src !== item.coverImage) artworkOwner.current = { id: item.id, src: item.coverImage }
  const synopsisOpen = synopsisExpanded
  const facts = [
    ...(details.runtime != null ? [{ label: 'Runtime', value: `${Math.floor(details.runtime / 60)}h ${details.runtime % 60}m` }] : []),
    ...(details.director ? [{ label: 'Director', value: details.director }] : []),
    ...(details.genres?.length ? [{ label: 'Genres', value: details.genres.join(', ') }] : []),
    ...(details.imdbRating != null ? [{ label: 'IMDb rating', value: <><strong className="font-semibold text-primary">{details.imdbRating.toFixed(1)}</strong> / 10</> }] : []),
  ]
  return <>
    <header className="cmd-detail-hero">
      <div className="cmd-detail-identity">
        <div className="cmd-detail-cover-column">
          <button ref={coverButtonRef} type="button" className="cmd-detail-cover" onClick={onCoverClick} disabled={!item.coverImage || coverFailed} aria-label={item.coverImage && !coverFailed ? `View full-size cover for ${item.title}` : 'No cover artwork available'}>
            {item.coverImage && !coverFailed ? <img className={coverLandscape ? 'is-landscape' : undefined} src={item.coverImage} alt="" onLoad={event => { if (artworkOwner.current.id === item.id && artworkOwner.current.src === item.coverImage) setLandscapeArtwork({ id: item.id, src: item.coverImage!, landscape: event.currentTarget.naturalWidth > event.currentTarget.naturalHeight }) }} onError={() => { if (artworkOwner.current.id === item.id && artworkOwner.current.src === item.coverImage) setFailedArtwork({ id: item.id, src: item.coverImage }) }} /> : <Film aria-hidden="true" />}
            {item.coverImage && !coverFailed && <span className="cmd-detail-cover-enlarge-cue" aria-hidden="true"><Maximize2 size={15} /></span>}
          </button>
        </div>
        <div className="cmd-detail-identity-text">
          <h1 className="cmd-detail-title">{item.title}</h1>
          <div className="cmd-detail-meta">{item.year ? `${item.year} · ` : ''}{getCategoryLabel('movies')}</div>
          <div className="cmd-detail-hero-controls">{ratingControl}{statusControl}</div>
        </div>
      </div>
      <details className="cmd-detail-reference"><summary>About</summary>
        <div className="cmd-detail-about-content">
          {providerHref && <a className="cmd-detail-provider" href={providerHref} target="_blank" rel="noopener noreferrer">IMDb <ArrowUpRight size={13} aria-hidden="true" /></a>}
          {details.plot && <section className="space-y-2"><h3 className="cmd-detail-section-label">Synopsis</h3><div className={`cmd-detail-synopsis ${synopsisOpen ? 'is-expanded' : ''}`}><p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-foreground">{details.plot}</p></div>{details.plot.length > 280 && <button type="button" className="cmd-detail-disclosure" aria-expanded={synopsisOpen} onClick={() => onSynopsisExpanded(!synopsisOpen)}>{synopsisOpen ? 'Show less' : 'Read more'}</button>}</section>}
          {facts.length > 0 && <details className="cmd-detail-subordinate"><summary>Movie facts</summary><div className="space-y-4 pt-4"><dl className="grid grid-cols-[118px_1fr] gap-x-[18px] gap-y-[6px]">{facts.map(row => <div key={row.label} className="contents"><dt className="cmd-detail-fact-label">{row.label}</dt><dd className="cmd-detail-fact-value">{row.value}</dd></div>)}</dl></div></details>}
        </div>
      </details>
    </header>
    <section className="cmd-detail-personal" aria-label="Personal tracking">
      {countControl}
      {notesControl}
      {revisitControl}
    </section>
    <section className="cmd-detail-activity"><div className="cmd-detail-activity-scroll max-h-[320px] overflow-y-auto pt-2">{historyControl}</div></section>
  </>
}
