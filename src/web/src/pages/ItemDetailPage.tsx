import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useHub } from '@/lib/HubContext'
import { ArrowLeft, ArrowUpRight, Film, Maximize2, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DetailNotes } from '@/components/DetailNotes'
import { Skeleton } from '@/components/ui/skeleton'
import { AddDetailsModal } from '@/components/AddDetailsModal'
import { StarRating } from '@/components/StarRating'
import { StatusPopover } from '@/components/StatusPopover'
import { ActivityTimeline } from '@/components/ui/activityTimeline'
import { ArtLightbox } from '@/components/ArtLightbox'
import { ArtPicker } from '@/components/ArtPicker'
import { GameSummary } from '@/components/GameSummary'
import { GameTrackingField } from '@/components/GameTrackingField'
import { SeriesProgressField, BookProgressField, AnimeProgressField } from '@/components/ProgressFields'
import {
  formatRuntimeMinutes,
  formatSeriesStatusLabel,
  isAnimeMovieFormat,
} from '@/lib/itemPresentation'
import { getCategoryLabel } from '@/lib/categories'
import { useItem, useUpdateItem, useDeleteItem } from '@/lib/queryhooks'
import { useDetailMetadata } from '@/lib/detailMetadata'
import { useLibraryRuntime } from '@/lib/libraryRuntime'
import type { ItemDetailResponse } from '@/lib/sagaApi'
import type { GameDetails } from '@saga/shared/types/domain'
import { BookDetailPresentation, DetailPageFrame, type BookPresentationItem, type BookReferenceData } from '@/pages/BookDetailPresentation'

type Item = ItemDetailResponse['item']
type ExternalId = ItemDetailResponse['externalIds'][number]

// Keep an item's pending writes ordered even if its detail page is reopened
// before an earlier request finishes. Library is part of the owner key.
type CountQueue = { queue: Promise<void>; confirmed: number | null; pending: number; owners: number }
const countQueues = new Map<string, CountQueue>()

interface SeriesDetailsData {
  description?: string | null
  totalSeasons?: number | null
  totalEpisodes?: number | null
  network?: string | null
  showStatus?: string | null
  officialSite?: string | null
  tvmazeRating?: number | null
}

// ─── Inline Metadata Row ─────────────────────────────────────────────────────

// ─── Props ───────────────────────────────────────────────────────────────────

type GameTrackingView = Pick<GameDetails, 'playtime' | 'playedOn'>

function gameTrackingView(details: Record<string, unknown> | null): GameTrackingView {
  const playtime = details?.playtime
  const playedOn = details?.playedOn
  return {
    playtime: typeof playtime === 'number' && Number.isFinite(playtime) ? playtime : null,
    playedOn: typeof playedOn === 'string' ? playedOn : null,
  }
}

function ItemDetailSkeleton() {
  return (
    <div className="space-y-4 p-5">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-32" />
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export function ItemDetailPage() {
  const { category, id } = useParams<{ category: string; id: string }>()
  const { selectedItemId } = useHub()
  const { library } = useLibraryRuntime()
  const targetId = id ?? selectedItemId ?? ''
  return <ItemDetailPageContent key={`${library}:${category ?? ''}:${targetId}`} />
}

function ItemDetailPageContent() {

  const { library } = useLibraryRuntime()
  const { category: routeCategory, id: routeId } = useParams<{ category: string; id: string }>()
  const { selectedItemId } = useHub()
  const navigate = useNavigate()
  const location = useLocation()
  const itemId = routeId ?? selectedItemId ?? undefined
  const routeCategoryFallback = routeCategory ?? ''
  const pageOwnerKey = `${library}:${routeCategoryFallback}:${itemId ?? ''}`

  const { data, isLoading, error } = useItem(itemId)

  const [item, setItem] = useState<Item | null>(() => null)
  const effectiveCategory = item?.category ?? routeCategoryFallback
  const [details, setDetails] = useState<Record<string, unknown> | null>(null)
  const [externalIds, setExternalIds] = useState<ExternalId[]>([])
  const [countEditing, setCountEditing] = useState(false)
  const [countDraft, setCountDraft] = useState('0')
  const [countError, setCountError] = useState<string | null>(null)
  const [countSaving, setCountSaving] = useState(false)
  const countStateRef = useRef<CountQueue | null>(null)
  if (!countStateRef.current) {
    countStateRef.current = countQueues.get(pageOwnerKey) ?? { queue: Promise.resolve(), confirmed: null, pending: 0, owners: 0 }
    countQueues.set(pageOwnerKey, countStateRef.current)
  }
  const countState = countStateRef.current
  const countEditorVersionRef = useRef(0)
  const [synopsisExpanded, setSynopsisExpanded] = useState(false)
  const [coverFailed, setCoverFailed] = useState(false)
  const [coverLandscape, setCoverLandscape] = useState(false)
  const coverButtonRef = useRef<HTMLButtonElement | null>(null)
  const activePageOwnerRef = useRef<string | null>(pageOwnerKey)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  const [itemTags, setItemTags] = useState<string[]>([])
  const [resolvedImdbId, setResolvedImdbId] = useState<string | null>(null)


  // Route changes must invalidate provider state before the next response is
  // synchronized. The async effects below also guard their completions.
  useEffect(() => {
    activePageOwnerRef.current = pageOwnerKey
    countQueues.set(pageOwnerKey, countState)
    countState.owners++
    return () => {
      if (activePageOwnerRef.current === pageOwnerKey) activePageOwnerRef.current = null
      countState.owners--
      if (!countState.owners && !countState.pending && countQueues.get(pageOwnerKey) === countState) countQueues.delete(pageOwnerKey)
    }
  }, [pageOwnerKey, countState])

  useEffect(() => {
    setResolvedImdbId(null)
    setCountEditing(false)
    setCountError(null)
    setSynopsisExpanded(false)
    setCoverFailed(false)
    setCoverLandscape(false)
  }, [itemId])

  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lightboxImage, setLightboxImage] = useState<string | null>(null)
  const [showArtPicker, setShowArtPicker] = useState(false)
  const updateMutation = useUpdateItem()

  useEffect(() => {
    if (!data || !itemId) return
    const nextData: ItemDetailResponse = data
    if (!nextData.item || nextData.item.id !== itemId) return
    if (countState.pending === 0) countState.confirmed = nextData.item.consumptionCount ?? null
    setItem(previous => countState.pending > 0 && previous?.id === nextData.item.id
      ? { ...nextData.item, consumptionCount: previous.consumptionCount }
      : nextData.item)
    setDetails(nextData.details ?? null)
    setExternalIds(nextData.externalIds || [])
    try { setItemTags(JSON.parse(nextData.item.tags || '[]')) } catch { setItemTags([]) }

    const stored = nextData.externalIds?.find(e => e.source === 'imdb' || e.source === 'omdb' || e.source === 'cinemeta')?.externalId
    setResolvedImdbId(stored ?? null)
  }, [data, itemId, countState])

  const loadedItem = data && data.item?.id === itemId ? data.item : null
  const metadataFeedback = useDetailMetadata({
    itemId: loadedItem?.id,
    category: loadedItem?.category ?? '',
    details: data?.details ?? null,
    externalIds: loadedItem ? data?.externalIds ?? [] : [],
    coverImage: loadedItem?.coverImage ?? null,
  })

  const deleteMutation = useDeleteItem()
  const { setDetailLayout, setSelectedItemId } = useHub()

  const handleCloseDetail = () => {
    navigate(`/${effectiveCategory}${location.search}`)
    // Clear selection after the route transition so RouteBridge cannot restore
    // the detail from the URL that is being replaced.
    setTimeout(() => {
      setSelectedItemId(null)
      setDetailLayout('split')
    }, 0)
  }

  const handleDelete = async () => {
    if (!item) return
    const deletedCategory = effectiveCategory
    try {
      await deleteMutation.mutateAsync(item.id)
      if (activePageOwnerRef.current !== pageOwnerKey) return
      // Navigate only after the server confirms deletion; otherwise the drawer
      // and route remain available for retry when deletion fails.
      setShowDetailsModal(false)
      navigate(`/${deletedCategory}${location.search}`, { replace: true })
      setTimeout(() => {
        setSelectedItemId(null)
        setDetailLayout('split')
      }, 0)
    } catch {
      toast.error('Delete failed')
      throw new Error('Delete failed')
    }
  }

  const handleDetailsSave = (newDetails: Record<string, unknown>) => {
    setDetails(previous => ({ ...(previous || {}), ...newDetails }))
  }

  const loadError = error instanceof Error
    ? (error.message === 'HTTP 404' ? 'Item not found' : 'Could not load item')
    : null

  if (isLoading) return <ItemDetailSkeleton />

  if (loadError) return (
    <div className="text-center py-12 text-muted-foreground">
      <p>{loadError}</p>
      <Button variant="ghost" size="sm" onClick={handleCloseDetail} className="mt-3">Back to {getCategoryLabel(effectiveCategory)}</Button>
    </div>
  )

  if (!item || item.id !== itemId) return <ItemDetailSkeleton />

  const imdbId = resolvedImdbId ?? externalIds.find(e => e.source === 'imdb')?.externalId ?? null
  const seriesDetails = (details as SeriesDetailsData | null)
  const consumptionCount = item.consumptionCount
  const enqueueCount = (action: { type: 'increment' } | { type: 'correct'; value: number; editorVersion: number }) => {
    const ownerId = item.id
    countState.pending++
    const run = async () => {
      try {
        const current = countState.confirmed
        if (action.type === 'increment' && current === null) throw new Error('Unknown count')
        const next = action.type === 'increment' ? current! + 1 : action.value
        const result = await updateMutation.mutateAsync({ id: ownerId, consumptionCount: next })
        if (!result.item || result.item.consumptionCount == null) throw new Error('Missing confirmed count')
        countState.confirmed = result.item.consumptionCount
        if (activePageOwnerRef.current === pageOwnerKey) {
          setItem(previous => previous?.id === ownerId ? { ...previous, consumptionCount: result.item!.consumptionCount } : previous)
          if (action.type === 'correct' && countEditorVersionRef.current === action.editorVersion) { setCountEditing(false); setCountError(null) }
        }
      } catch {
        if (activePageOwnerRef.current === pageOwnerKey) {
          if (action.type === 'correct' && countEditorVersionRef.current === action.editorVersion) setCountError('Could not save total. Retry or cancel.')
          else if (action.type === 'increment') toast.error('Could not update total')
        }
      } finally {
        countState.pending--
        if (!countState.owners && !countState.pending && countQueues.get(pageOwnerKey) === countState) countQueues.delete(pageOwnerKey)
        if (action.type === 'correct' && activePageOwnerRef.current === pageOwnerKey && countEditorVersionRef.current === action.editorVersion) setCountSaving(false)
      }
    }
    countState.queue = countState.queue.then(run, run)
  }

  // Build the external metadata rows for the current category.
  // Each row is { label, value, href? }. Rendered as a uniform grid + plot card.
  const externalMetaRows: Array<{ label: string; value: React.ReactNode; href?: string | null }> = (() => {
    const d = (details as Record<string, unknown>) || {}
    const rows: Array<{ label: string; value: React.ReactNode; href?: string | null }> = []
    switch (effectiveCategory) {
      case 'movies':
        if (item.year) rows.push({ label: 'Year', value: String(item.year) })
        if (d.runtime != null) rows.push({ label: 'Runtime', value: formatRuntimeMinutes(d.runtime as number) })
        if (d.director) rows.push({ label: 'Director', value: String(d.director) })
        if (d.imdbRating != null) rows.push({ label: 'IMDb', value: <span className="font-semibold text-primary">{Number(d.imdbRating).toFixed(1)}</span> })
        if (Array.isArray(d.writers) && d.writers.length) rows.push({ label: 'Writers', value: (d.writers as string[]).slice(0, 2).join(', ') })
        if (Array.isArray(d.producers) && d.producers.length) rows.push({ label: 'Producers', value: (d.producers as string[]).slice(0, 2).join(', ') })
        if (d.country) rows.push({ label: 'Country', value: String(d.country) })
        if (d.language) rows.push({ label: 'Language', value: String(d.language) })
        break
      case 'anime':
        if (item.year) rows.push({ label: 'Year', value: String(item.year) })
        if (d.studio) rows.push({ label: 'Studio', value: String(d.studio) })
        if (d.animeType) rows.push({ label: 'Type', value: String(d.animeType) })
        if (!isAnimeMovieFormat(d.animeType) && d.totalEpisodes != null) rows.push({ label: 'Episodes', value: String(d.totalEpisodes) })
        if (d.sourceMaterial) rows.push({ label: 'Source material', value: String(d.sourceMaterial) })
        if (d.airingStatus) rows.push({ label: 'Airing', value: String(d.airingStatus) })
        if (d.startDate) rows.push({ label: 'Aired', value: d.endDate ? `${d.startDate} → ${d.endDate}` : `${d.startDate} →` })
        if (seriesDetails?.network) rows.push({ label: 'Network', value: String(seriesDetails.network) })
        if (seriesDetails?.tvmazeRating != null) rows.push({ label: 'TVMaze', value: <span className="font-semibold text-primary">{seriesDetails.tvmazeRating.toFixed(1)} / 10</span> })
        break
      case 'series':
        if (item.year) rows.push({ label: 'Year', value: String(item.year) })
        if (seriesDetails?.totalSeasons != null) rows.push({ label: 'Seasons', value: String(seriesDetails.totalSeasons) })
        if (seriesDetails?.totalEpisodes != null) rows.push({ label: 'Episodes', value: String(seriesDetails.totalEpisodes) })
        if (seriesDetails?.network) rows.push({ label: 'Network', value: String(seriesDetails.network) })
        if (seriesDetails?.showStatus) rows.push({ label: 'Status', value: formatSeriesStatusLabel(seriesDetails.showStatus) })
        if (seriesDetails?.tvmazeRating != null) rows.push({ label: 'TVMaze', value: <span className="font-semibold text-primary">{seriesDetails.tvmazeRating.toFixed(1)} / 10</span> })
        if (seriesDetails?.officialSite) rows.push({ label: 'Official', value: (new URL(seriesDetails.officialSite)).hostname + ' ↗', href: seriesDetails.officialSite })
        break
      case 'books':
        if (d.author) rows.push({ label: 'Author', value: String(d.author) })
        if (d.publishedYear) rows.push({ label: 'Published', value: String(d.publishedYear) })
        if (d.publisher) rows.push({ label: 'Publisher', value: String(d.publisher) })
        if ((d.metadataTotalPages ?? d.totalPages) != null) rows.push({ label: 'Total pages', value: String(d.metadataTotalPages ?? d.totalPages) })
        if (d.isbn) rows.push({ label: 'ISBN', value: String(d.isbn) })
        if (d.edition) rows.push({ label: 'Edition', value: String(d.edition) })
        if (d.language) rows.push({ label: 'Language', value: String(d.language) })
        break
      case 'games':
        if (d.platform) rows.push({ label: 'Platform availability', value: String(d.platform) })
        break
    }
    return rows
  })()
  const plotValue = (details as Record<string, unknown>)?.plot
  const animeIsMovie = isAnimeMovieFormat((details as Record<string, unknown>)?.animeType)
  const detailsRecord = details as Record<string, unknown> | null
  const plotText = effectiveCategory === 'movies'
    ? (typeof plotValue === 'string' ? plotValue : null)
    : effectiveCategory === 'series'
      ? (typeof (seriesDetails?.description ?? plotValue) === 'string' ? String(seriesDetails?.description ?? plotValue) : null)
      : effectiveCategory === 'books' || effectiveCategory === 'anime'
        ? (typeof detailsRecord?.description === 'string' ? detailsRecord.description : null)
        : null

  const castValue = (details as Record<string, unknown>)?.cast
  const cast: string[] = Array.isArray(castValue)
    ? castValue as string[]
    : typeof castValue === 'string'
      ? (() => { try { return JSON.parse(castValue) as string[] } catch { return [] } })()
      : []
  const providerSources: Record<string, string[]> = {
    anime: ['kitsu', 'anilist'], series: ['tvmaze'], books: ['openlibrary'], movies: ['omdb', 'imdb', 'cinemeta'], games: ['rawg', 'steam'],
  }
  const provider = externalIds.find(source => source.canonicalUrl && providerSources[effectiveCategory]?.includes(source.source))
  const providerHref = effectiveCategory === 'movies' && imdbId ? `https://www.imdb.com/title/${imdbId}/` : provider?.canonicalUrl ?? null
  const providerLabel = effectiveCategory === 'movies' && imdbId ? 'IMDb' : provider?.source === 'openlibrary' ? 'Open Library' : provider?.source === 'kitsu' ? 'Kitsu' : provider?.source === 'anilist' ? 'AniList (legacy)' : provider?.source === 'tvmaze' ? 'TVmaze' : provider?.source === 'steam' ? 'Steam' : provider?.source === 'rawg' ? 'RAWG' : provider?.source === 'imdb' || provider?.source === 'omdb' || provider?.source === 'cinemeta' ? 'IMDb' : null

  const countControl = (
      <div className="cmd-detail-history" aria-label="Total times">
        <button type="button" className="cmd-detail-count-value" aria-label="Correct completion count" onClick={() => { countEditorVersionRef.current++; setCountDraft(consumptionCount == null ? '' : String(consumptionCount)); setCountError(null); setCountSaving(false); setCountEditing(true) }}>{consumptionCount == null ? 'Unknown total' : consumptionCount === 0 ? 'No completions logged' : `${effectiveCategory === 'games' ? 'Played' : effectiveCategory === 'books' ? 'Read' : 'Watched'} ${consumptionCount === 1 ? 'once' : consumptionCount === 2 ? 'twice' : `${consumptionCount} times`}`} <Pencil size={13} aria-hidden="true" /></button>
        <button type="button" className={effectiveCategory === 'series' || (effectiveCategory === 'anime' && !animeIsMovie) ? 'cmd-detail-completion-log' : undefined} disabled={consumptionCount === null || consumptionCount === undefined} onClick={() => enqueueCount({ type: 'increment' })}><span>+</span> {effectiveCategory === 'games' ? 'Log play' : effectiveCategory === 'books' ? 'Log read' : effectiveCategory === 'series' || (effectiveCategory === 'anime' && !animeIsMovie) ? 'Log completion' : 'Log watch'}</button>
        {countEditing && (
          <form className="cmd-detail-count-editor" noValidate onSubmit={event => {
            event.preventDefault()
            const next = Number(countDraft)
            if (!countDraft.trim() || !Number.isInteger(next) || next < 0 || !Number.isFinite(next)) { setCountError('Enter a whole number of zero or more.'); return }
            setCountError(null)
            setCountSaving(true)
            enqueueCount({ type: 'correct', value: next, editorVersion: countEditorVersionRef.current })
          }}>
            <label className="sr-only" htmlFor="detail-count">Total times</label>
            <input id="detail-count" type="number" min="0" step="1" value={countDraft} disabled={countSaving} onChange={event => { setCountDraft(event.target.value); setCountError(null) }} aria-invalid={Boolean(countError)} aria-describedby={countError ? 'detail-count-error' : undefined} />
            <button type="submit" disabled={countSaving}>Save</button>
            <button type="button" onClick={() => { countEditorVersionRef.current++; setCountEditing(false); setCountSaving(false); setCountError(null) }}>Cancel</button>
            {countError && <span id="detail-count-error" role="alert">{countError}</span>}
          </form>
        )}
      </div>
  )

  // ── Content block (used in both layouts) ───────────────────────────────────
  const content = (
    <>
      {metadataFeedback.unavailable && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <span>Metadata unavailable</span>
          <Button variant="ghost" size="sm" disabled={metadataFeedback.isPending} onClick={() => void metadataFeedback.retry()}>
            {metadataFeedback.isPending ? 'Retrying…' : 'Retry metadata'}
          </Button>
        </div>
      )}
      {/* Identity stays above the personal/reference split at every viewport. */}
      <div className="cmd-detail-hero">
      <div className="cmd-detail-identity">
        <div className="cmd-detail-cover-column">
          <button ref={coverButtonRef} type="button" className="cmd-detail-cover" onClick={() => item.coverImage && !coverFailed && (setLightboxImage(item.coverImage), setLightboxOpen(true))} disabled={!item.coverImage || coverFailed} aria-label={item.coverImage && !coverFailed ? `View full-size cover for ${item.title}` : 'No cover artwork available'}>
            {item.coverImage && !coverFailed ? <img className={coverLandscape ? 'is-landscape' : undefined} src={item.coverImage} alt="" onLoad={event => setCoverLandscape(event.currentTarget.naturalWidth > event.currentTarget.naturalHeight)} onError={() => setCoverFailed(true)} /> : <Film aria-hidden="true" />}
            {item.coverImage && !coverFailed && <span className="cmd-detail-cover-enlarge-cue" aria-hidden="true"><Maximize2 size={15} /></span>}
          </button>
        </div>
        <div className="cmd-detail-identity-text">
        <h1 className="cmd-detail-title">{item.title}</h1>
          <div className="cmd-detail-meta">
            {(item.year || (details as Record<string, unknown>)?.year) ? `${item.year || (details as Record<string, unknown>).year} · ` : ''}{getCategoryLabel(effectiveCategory)}
          </div>
        <div className="cmd-detail-hero-controls">
          <StarRating className="cmd-detail-rating" value={item.rating ?? null} onChange={v => updateMutation.mutate({ id: item.id, rating: v }, { onSuccess: data => { if (data.item && activePageOwnerRef.current === pageOwnerKey) setItem(current => current?.id === item.id ? { ...current, rating: data.item!.rating } : current); else if (!data.item) toast.error('Rating could not be saved') }, onError: () => toast.error('Rating could not be saved') })} size="md" showValue />
          <StatusPopover value={item.status ?? ''} onSelect={next => updateMutation.mutate({ id: item.id, status: next as typeof item.status }, { onSuccess: data => { if (data.item && activePageOwnerRef.current === pageOwnerKey) setItem(current => current?.id === item.id ? { ...current, status: data.item!.status } : current) } })} />
        </div>
        </div>
      </div>

      <details className="cmd-detail-reference"><summary>About</summary>
      <div className="cmd-detail-about-content">
      {providerHref && providerLabel && <a className="cmd-detail-provider" href={providerHref} target="_blank" rel="noopener noreferrer">{providerLabel} <ArrowUpRight size={13} aria-hidden="true" /></a>}
      {plotText && (
        <section className="space-y-2">
          <h3 className="cmd-detail-section-label">Synopsis</h3>
          <div className={`cmd-detail-synopsis ${synopsisExpanded ? 'is-expanded' : ''}`}>
            <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-foreground">{String(plotText)}</p>
          </div>
          {String(plotText).length > 280 && <button type="button" className="cmd-detail-disclosure" aria-expanded={synopsisExpanded} onClick={() => setSynopsisExpanded(value => !value)}>{synopsisExpanded ? 'Show less' : 'Read more'}</button>}
        </section>
      )}
      {effectiveCategory === 'games' && <GameSummary details={details} />}
      {(externalMetaRows.length > 0 || cast.length > 0) && (
        <details className="cmd-detail-subordinate">
          <summary>{effectiveCategory === 'books' ? 'Book facts' : effectiveCategory === 'games' ? 'Game facts' : 'Facts & cast'}</summary>
          <div className="space-y-4 pt-4">
            {externalMetaRows.length > 0 && (
              <dl className="grid grid-cols-[118px_1fr] gap-x-[18px] gap-y-[6px]">
                {externalMetaRows.map((row, i) => (
                  <div key={i} className="contents">
                    <dt className="cmd-detail-fact-label">{row.label}</dt>
                    <dd className="cmd-detail-fact-value">
                      {row.href ? (
                        <a
                          href={row.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-muted-foreground hover:text-primary hover:underline"
                        >
                          {row.value}
                        </a>
                      ) : row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {cast.length > 0 && (
              <div>
                <h3 className="cmd-detail-fact-label">Cast</h3>
                <p className="text-sm leading-relaxed text-foreground">{cast.join(', ')}</p>
              </div>
            )}
          </div>
        </details>
      )}
      </div></details>
      </div>
      <section className="cmd-detail-personal" aria-label="Personal tracking">
        <div className="cmd-detail-tracking">
          {effectiveCategory === 'games' && <GameTrackingField itemId={item.id} details={gameTrackingView(details)} />}
          {effectiveCategory === 'series' && <SeriesProgressField itemId={item.id} details={details || {}} externalIds={externalIds} countControl={countControl} />}
          {effectiveCategory === 'books' && <BookProgressField itemId={item.id} details={details || {}} externalIds={externalIds} />}
          {effectiveCategory === 'anime' && !animeIsMovie && <AnimeProgressField itemId={item.id} details={details || {}} externalIds={externalIds} countControl={countControl} />}
        </div>
        {(effectiveCategory !== 'series' && (effectiveCategory !== 'anime' || animeIsMovie)) && countControl}
        <DetailNotes key={pageOwnerKey} ownerKey={pageOwnerKey} itemId={item.id} value={item.notes} valueUpdatedAt={item.updatedAt} onSaved={notes => {
          if (activePageOwnerRef.current === pageOwnerKey) setItem(current => current?.id === item.id ? { ...current, notes } : current)
        }} />
        <label className="cmd-detail-revisit">{effectiveCategory === 'books' ? 'Would read again?' : effectiveCategory === 'games' ? 'Would play again?' : 'Would watch again?'}
          <select value={item.revisit === 1 ? 'yes' : item.revisit === 0 ? 'no' : 'unknown'} onChange={event => {
            const next = event.target.value === 'unknown' ? null : event.target.value === 'yes'
            setItem(prev => prev ? { ...prev, revisit: next === null ? null : (next ? 1 : 0) } : prev)
            updateMutation.mutate({ id: item.id, revisit: next === null ? null : next }, { onError: () => { setItem(prev => prev ? { ...prev, revisit: item.revisit ?? null } : prev); toast.error('Could not update') } })
          }}><option value="yes">Yes</option><option value="no">No</option><option value="unknown">Undecided</option></select>
        </label>
      </section>
      {/* Activity follows the personal and reference columns. */}
      <section className="cmd-detail-activity">
        <div className="cmd-detail-activity-scroll max-h-[320px] overflow-y-auto pt-2"><ActivityTimeline itemId={item.id} suppressAnimeProgress={effectiveCategory === 'anime' && animeIsMovie} /></div>
      </section>
    </>
  )

  if (effectiveCategory === 'books') {
    const bookDetails = (details ?? {}) as Record<string, unknown>
    const bookItem: BookPresentationItem = {
      id: item.id, title: item.title, year: item.year, coverImage: item.coverImage,
      rating: item.rating, status: item.status, notes: item.notes, updatedAt: item.updatedAt,
      consumptionCount: item.consumptionCount, revisit: item.revisit,
    }
    const bookReferences: BookReferenceData = {
      author: typeof bookDetails.author === 'string' ? bookDetails.author : null,
      publishedYear: typeof bookDetails.publishedYear === 'number' ? bookDetails.publishedYear : null,
      publisher: typeof bookDetails.publisher === 'string' ? bookDetails.publisher : null,
      totalPages: typeof (bookDetails.metadataTotalPages ?? bookDetails.totalPages) === 'number' ? Number(bookDetails.metadataTotalPages ?? bookDetails.totalPages) : null,
      isbn: typeof bookDetails.isbn === 'string' ? bookDetails.isbn : null,
      edition: typeof bookDetails.edition === 'string' ? bookDetails.edition : null,
      language: typeof bookDetails.language === 'string' ? bookDetails.language : null,
      description: typeof bookDetails.description === 'string' ? bookDetails.description : null,
      genres: Array.isArray(bookDetails.genres) ? bookDetails.genres.filter((genre): genre is string => typeof genre === 'string') : null,
      source: { provider: provider?.source ?? 'manual', id: provider?.externalId ?? '', summary: '', canonicalUrl: providerHref },
    }
    const revisitControl = <label className="cmd-detail-revisit">Would read again?
      <select value={item.revisit === 1 ? 'yes' : item.revisit === 0 ? 'no' : 'unknown'} onChange={event => {
        const next = event.target.value === 'unknown' ? null : event.target.value === 'yes'
        setItem(prev => prev ? { ...prev, revisit: next === null ? null : (next ? 1 : 0) } : prev)
        updateMutation.mutate({ id: item.id, revisit: next === null ? null : next }, { onError: () => { setItem(prev => prev ? { ...prev, revisit: item.revisit ?? null } : prev); toast.error('Could not update') } })
      }}><option value="yes">Yes</option><option value="no">No</option><option value="unknown">Undecided</option></select>
    </label>
    const overlays = <>
      <ArtLightbox src={lightboxImage} alt={item.title} open={lightboxOpen} onClose={() => setLightboxOpen(false)} returnFocusRef={coverButtonRef} />
      <ArtPicker itemId={item.id} currentCover={item.coverImage} open={showArtPicker} onOpenChange={setShowArtPicker} onSave={newCover => { if (newCover !== undefined) { setCoverFailed(false); setItem(prev => prev ? { ...prev, coverImage: newCover } : prev) } }} />
      {showDetailsModal && <AddDetailsModal itemId={item.id} itemTitle={item.title} itemYear={item.year} category="books" existingDetails={details || {}} itemTags={itemTags} coverImage={item.coverImage}
        onChangeCover={() => { setShowDetailsModal(false); setShowArtPicker(true) }} onClose={() => { if (activePageOwnerRef.current === pageOwnerKey) setShowDetailsModal(false) }}
        onSave={newDetails => handleDetailsSave(newDetails)} onItemSave={updated => { setItem(prev => prev ? { ...prev, title: updated.title, tags: JSON.stringify(updated.tags), ...(updated.year !== undefined ? { year: updated.year } : {}) } : prev); setItemTags(updated.tags) }} onDelete={handleDelete} />}
    </>
    return <DetailPageFrame onBack={handleCloseDetail} onEdit={() => setShowDetailsModal(true)} overlays={overlays}>
      <BookDetailPresentation item={bookItem} details={bookReferences} providerHref={providerHref} providerLabel={providerLabel} coverButtonRef={coverButtonRef}
        onCoverClick={() => item.coverImage && (setLightboxImage(item.coverImage), setLightboxOpen(true))}
        synopsisExpanded={synopsisExpanded} onSynopsisExpanded={setSynopsisExpanded}
        ratingControl={<StarRating className="cmd-detail-rating" value={item.rating ?? null} onChange={value => updateMutation.mutate({ id: item.id, rating: value }, { onSuccess: result => { if (result.item && activePageOwnerRef.current === pageOwnerKey) setItem(current => current?.id === item.id ? { ...current, rating: result.item!.rating } : current); else if (!result.item) toast.error('Rating could not be saved') }, onError: () => toast.error('Rating could not be saved') })} size="md" showValue />}
        statusControl={<StatusPopover value={item.status ?? ''} onSelect={next => updateMutation.mutate({ id: item.id, status: next as typeof item.status }, { onSuccess: result => { if (result.item && activePageOwnerRef.current === pageOwnerKey) setItem(current => current?.id === item.id ? { ...current, status: result.item!.status } : current) } })} />}
        progressControl={<BookProgressField itemId={item.id} details={details || {}} externalIds={externalIds} />}
        countControl={countControl}
        notesControl={<DetailNotes key={pageOwnerKey} ownerKey={pageOwnerKey} itemId={item.id} value={item.notes} valueUpdatedAt={item.updatedAt} onSaved={notes => { if (activePageOwnerRef.current === pageOwnerKey) setItem(current => current?.id === item.id ? { ...current, notes } : current) }} />}
        revisitControl={revisitControl} historyControl={<ActivityTimeline itemId={item.id} />} />
    </DetailPageFrame>
  }

  // ── Return ─────────────────────────────────────────────────────────────────
  return (
    <div className="cmd-detail-page flex-1 overflow-y-auto">
      <div className="cmd-detail-canvas">
        <header className="cmd-detail-route-head">
        <button
          type="button"
          onClick={handleCloseDetail}
          className="cmd-detail-back"
          title="Back to gallery"
        >
          <ArrowLeft size={13} />
          <span className="hidden sm:inline">Back to gallery</span>
          <span className="sm:hidden">Back</span>
        </button>
        <button
          type="button"
          onClick={() => setShowDetailsModal(true)}
          className="cmd-detail-edit"
        >
          Edit details
        </button>
        </header>
      <div className="cmd-detail-b-layout">{content}</div>
      </div>

      <ArtLightbox
        src={lightboxImage}
        alt={item.title}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        returnFocusRef={coverButtonRef}
      />

      <ArtPicker
        itemId={item.id}
        currentCover={item.coverImage}
        open={showArtPicker}
        onOpenChange={setShowArtPicker}
        onSave={newCover => {
          if (newCover !== undefined) {
            setCoverFailed(false)
            setItem(prev => prev ? { ...prev, coverImage: newCover } : prev)
          }
        }}
      />

      {showDetailsModal && item && (
        <AddDetailsModal
          itemId={item.id}
          itemTitle={item.title}
          itemYear={item.year}
          category={item.category}
          existingDetails={details || {}}
          itemTags={itemTags}
          coverImage={item.coverImage}
          onChangeCover={() => {
            setShowDetailsModal(false)
            setShowArtPicker(true)
          }}
          onClose={() => { if (activePageOwnerRef.current === pageOwnerKey) setShowDetailsModal(false) }}
          onSave={newDetails => {
            handleDetailsSave(newDetails)
          }}
          onItemSave={updated => {
            setItem(prev => prev ? { ...prev, title: updated.title, tags: JSON.stringify(updated.tags), ...(updated.year !== undefined ? { year: updated.year } : {}) } : prev)
            setItemTags(updated.tags)
          }}
          onDelete={handleDelete}
        />
      )}
    </div>
  )
}
