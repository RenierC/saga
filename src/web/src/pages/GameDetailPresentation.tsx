import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowUpRight, Gamepad2, Maximize2 } from 'lucide-react'
import { getCategoryLabel } from '@/lib/categories'
import type { BookPresentationItem } from './BookDetailPresentation'
import { GameSummary } from '@/components/GameSummary'

export function GameDetailPresentation({
  item,
  platform,
  description,
  descriptionChecked,
  appId,
  providerHref,
  providerLabel,
  coverButtonRef,
  onCoverClick,
  ratingControl,
  statusControl,
  trackingControl,
  countControl,
  notesControl,
  revisitControl,
  historyControl,
}: {
  item: BookPresentationItem
  platform: string | null
  description: string | null
  descriptionChecked: boolean
  appId: string | null
  providerHref: string | null
  providerLabel: string | null
  coverButtonRef: RefObject<HTMLButtonElement | null>
  onCoverClick: () => void
  ratingControl: ReactNode
  statusControl: ReactNode
  trackingControl: ReactNode
  countControl: ReactNode
  notesControl: ReactNode
  revisitControl: ReactNode
  historyControl: ReactNode
}) {
  const [failed, setFailed] = useState<{ id: string; src: string | null } | null>(null)
  const [landscape, setLandscape] = useState<{ id: string; src: string; value: boolean } | null>(null)
  const owner = useRef({ id: item.id, src: item.coverImage })
  if (owner.current.id !== item.id || owner.current.src !== item.coverImage) owner.current = { id: item.id, src: item.coverImage }
  const broken = failed?.id === item.id && failed.src === item.coverImage
  const wide = landscape?.id === item.id && landscape.src === item.coverImage && landscape.value

  return <>
    <header className="cmd-detail-hero">
      <div className="cmd-detail-identity">
        <div className="cmd-detail-cover-column">
          <button ref={coverButtonRef} type="button" className="cmd-detail-cover" onClick={onCoverClick} disabled={!item.coverImage || broken} aria-label={item.coverImage && !broken ? `View full-size cover for ${item.title}` : 'No cover artwork available'}>
            {item.coverImage && !broken
              ? <img className={wide ? 'is-landscape' : undefined} src={item.coverImage} alt="" onLoad={event => {
                  if (owner.current.id === item.id && owner.current.src === item.coverImage) {
                    setLandscape({ id: item.id, src: event.currentTarget.getAttribute('src') ?? '', value: event.currentTarget.naturalWidth > event.currentTarget.naturalHeight })
                  }
                }} onError={() => {
                  if (owner.current.id === item.id && owner.current.src === item.coverImage) setFailed({ id: item.id, src: item.coverImage })
                }} />
              : <Gamepad2 aria-hidden="true" />}
            {item.coverImage && !broken && <span className="cmd-detail-cover-enlarge-cue" aria-hidden="true"><Maximize2 size={15} /></span>}
          </button>
        </div>
        <div className="cmd-detail-identity-text">
          <h1 className="cmd-detail-title">{item.title}</h1>
          <div className="cmd-detail-meta">{item.year ? `${item.year} · ` : ''}{getCategoryLabel('games')}</div>
          <div className="cmd-detail-hero-controls">{ratingControl}{statusControl}</div>
        </div>
      </div>
      <details className="cmd-detail-reference">
        <summary>About</summary>
        <div className="cmd-detail-about-content">
          {providerHref && providerLabel && <a className="cmd-detail-provider" href={providerHref} target="_blank" rel="noopener noreferrer">{providerLabel} <ArrowUpRight size={13} aria-hidden="true" /></a>}
          {(description || descriptionChecked) && <GameSummary details={{ description, descriptionChecked }} />}
          <details className="cmd-detail-subordinate">
            <summary>Game facts</summary>
            <div className="space-y-4 pt-4">
              <dl className="grid grid-cols-[160px_1fr] gap-x-[18px] gap-y-[6px]">
                <div className="contents"><dt className="cmd-detail-fact-label">Platform availability</dt><dd className="cmd-detail-fact-value">{platform || 'Not available'}</dd></div>
                {appId && <div className="contents"><dt className="cmd-detail-fact-label">Steam app ID</dt><dd className="cmd-detail-fact-value">{appId}</dd></div>}
              </dl>
            </div>
          </details>
        </div>
      </details>
    </header>
    <section className="cmd-detail-personal" aria-label="Personal tracking">
      {trackingControl}{countControl}{notesControl}{revisitControl}
    </section>
    <section className="cmd-detail-activity"><div className="cmd-detail-activity-scroll max-h-[320px] overflow-y-auto pt-2">{historyControl}</div></section>
  </>
}
