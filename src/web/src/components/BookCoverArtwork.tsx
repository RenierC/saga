import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'

/** Books-only cover feedback. Retained artwork belongs to an item; each image
 * request has its own keyed DOM node so delayed events cannot settle a newer URL. */
export function BookCoverArtwork({ itemId, src, alt, processing = false, compactStatus = false, className, imageClassName, objectFit = 'cover', fallback, onError, onLoad, onStatusChange }: {
  itemId: string
  src: string | null
  alt: string
  processing?: boolean
  compactStatus?: boolean
  className?: string
  imageClassName?: string
  objectFit?: 'cover' | 'contain'
  fallback: ReactNode
  onError?: () => void
  onLoad?: (image: HTMLImageElement) => void
  onStatusChange?: (status: string | null) => void
}) {
  const imageRef = useRef<HTMLImageElement | null>(null)
  const callbacks = useRef({ onError, onLoad })
  callbacks.current = { onError, onLoad }
  const [imageState, setImageState] = useState<{ itemId: string; src: string | null; state: 'loading' | 'ready' | 'error' }>({ itemId, src, state: src ? 'loading' : 'error' })
  const [displayedArt, setDisplayedArt] = useState<{ itemId: string; src: string } | null>(null)

  useLayoutEffect(() => {
    if (!src || displayedArt?.itemId !== itemId) setDisplayedArt(null)
    const image = imageRef.current
    if (src && image?.complete) {
      if (image.naturalWidth > 0) {
        setImageState({ itemId, src, state: 'ready' })
        setDisplayedArt({ itemId, src })
        callbacks.current.onLoad?.(image)
      } else {
        setImageState({ itemId, src, state: 'error' })
        callbacks.current.onError?.()
      }
    }
  }, [itemId, src])

  const state = imageState.itemId === itemId && imageState.src === src ? imageState.state : src ? 'loading' : 'error'
  const imageBusy = Boolean(src) && state === 'loading'
  const showStatus = processing || imageBusy
  const displayedSrc = src && displayedArt?.itemId === itemId ? displayedArt.src : null
  const status = processing && (displayedSrc || src) ? 'Updating cover' : 'Loading cover'
  const retained = Boolean(src && displayedSrc && displayedSrc !== src)
  useEffect(() => { onStatusChange?.(showStatus ? status : null) }, [onStatusChange, showStatus, status])
  const finishLoad = (image: HTMLImageElement) => {
    if (imageRef.current !== image || !src) return
    setImageState({ itemId, src, state: 'ready' })
    setDisplayedArt({ itemId, src })
    callbacks.current.onLoad?.(image)
  }
  const finishError = (image: HTMLImageElement) => {
    if (imageRef.current !== image || !src) return
    setImageState({ itemId, src, state: 'error' })
    callbacks.current.onError?.()
  }
  const artwork = [
    ...(retained ? [{ imageSrc: displayedSrc!, isRetained: true, isRequest: false }] : []),
    ...(src && state !== 'error' ? [{ imageSrc: src, isRetained: false, isRequest: true }] : []),
  ]
  return <div className={`cmd-book-cover-art ${className ?? ''}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'grid', placeItems: 'center' }} aria-busy={showStatus || undefined}>
    {artwork.map(({ imageSrc, isRetained, isRequest }) => <img key={`${itemId}\u0000${imageSrc}`} ref={isRequest ? imageRef : undefined} src={imageSrc} alt={isRetained ? '' : alt}
      aria-hidden={isRetained || undefined} data-cover-src={imageSrc} className={`cmd-book-cover-image ${imageClassName ?? ''}`}
      style={{ objectFit, visibility: isRetained ? undefined : retained ? 'hidden' : undefined }} loading="lazy" decoding="async"
      onLoad={isRequest ? event => finishLoad(event.currentTarget) : undefined} onError={isRequest ? event => finishError(event.currentTarget) : undefined} />)}
    {!displayedSrc && (!src || state === 'error') ? fallback : null}
    {showStatus && <span className={`cmd-book-cover-status ${compactStatus ? 'is-compact' : ''}`} role="img" aria-label={status}>
      <LoaderCircle aria-hidden="true" className="cmd-book-cover-spinner motion-reduce:animate-none" size={13} />
      {!compactStatus && <span>{status}</span>}
    </span>}
  </div>
}
