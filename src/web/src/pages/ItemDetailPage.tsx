import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useHub } from '@/lib/HubContext'
import { ArrowLeft, ArrowUpRight, Film } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { RichTextToolbar } from '@/components/RichTextToolbar'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Skeleton } from '@/components/ui/skeleton'
import { AddDetailsModal } from '@/components/AddDetailsModal'
import { StarRating } from '@/components/StarRating'
import { TriStateSelect } from '@/components/TriStateSelect'
import { StatusPopover } from '@/components/StatusPopover'
import { ActivityTimeline } from '@/components/ui/activityTimeline'
import { ArtLightbox } from '@/components/ArtLightbox'
import { ArtPicker } from '@/components/ArtPicker'
import { GameSummary } from '@/components/GameSummary'
import { SeriesProgressField, BookProgressField, AnimeProgressField } from '@/components/ProgressFields'
import {
  formatRuntimeMinutes,
  formatSeriesStatusLabel,
} from '@/lib/itemPresentation'
import { validateUpdateItem, formatZodIssues } from '@/lib/validation'
import { getCategoryLabel } from '@/lib/categories'
import { useItem, useUpdateItem, useDeleteItem, useProgressUpdate } from '@/lib/queryhooks'
import { syncDetailDraftsFromItem, useDetailMetadata } from '@/lib/detailMetadata'
import type { ItemDetailResponse } from '@/lib/sagaApi'

type Item = ItemDetailResponse['item']
type ExternalId = ItemDetailResponse['externalIds'][number]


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

interface ItemDetailPageProps {
  detailLayout?: 'split' | 'focus'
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

export function ItemDetailPage({ detailLayout = 'split' }: ItemDetailPageProps) {

  const { category: routeCategory, id: routeId } = useParams<{ category: string; id: string }>()
  const { selectedItemId } = useHub()
  const navigate = useNavigate()
  const location = useLocation()
  const itemId = routeId ?? selectedItemId ?? undefined
  const routeCategoryFallback = routeCategory ?? ''

  const { data, isLoading, error } = useItem(itemId)

  const [item, setItem] = useState<Item | null>(() => null)
  // effectiveCategory is computed here (after item is initialized) to avoid
  // TDZ error: item is declared below this line with const, so accessing it
  // before this point would throw "Cannot access 'item' before initialization".
  // item?.category ?? routeCategoryFallback gives the right value on every render.
  const effectiveCategory = item?.category ?? routeCategoryFallback
  const [details, setDetails] = useState<Record<string, unknown> | null>(null)
  const [externalIds, setExternalIds] = useState<ExternalId[]>([])
  const [editing, setEditing] = useState(false)
  const [editNotes, setEditNotes] = useState('')
  const [editRating, setEditRating] = useState<number | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const notesTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  const [itemTags, setItemTags] = useState<string[]>([])
  const [resolvedImdbId, setResolvedImdbId] = useState<string | null>(null)


  // Route changes must invalidate provider state before the next response is
  // synchronized. The async effects below also guard their completions.
  useEffect(() => {
    setResolvedImdbId(null)
    setEditing(false)
    setSaveError(null)
  }, [itemId])

  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lightboxImage, setLightboxImage] = useState<string | null>(null)
  const [showArtPicker, setShowArtPicker] = useState(false)
  const updateMutation = useUpdateItem()
  const progressUpdate = useProgressUpdate()

  useEffect(() => {
    if (!data || !itemId) return
    const nextData: ItemDetailResponse = data
    if (!nextData.item || nextData.item.id !== itemId) return
    setItem(nextData.item)
    setDetails(nextData.details ?? null)
    setExternalIds(nextData.externalIds || [])
    syncDetailDraftsFromItem(nextData.item, editing, setEditNotes, setEditRating)
    try { setItemTags(JSON.parse(nextData.item.tags || '[]')) } catch { setItemTags([]) }

    const stored = nextData.externalIds?.find(e => e.source === 'imdb' || e.source === 'omdb' || e.source === 'cinemeta')?.externalId
    setResolvedImdbId(stored ?? null)
  }, [data, itemId, editing])

  const loadedItem = data && data.item?.id === itemId ? data.item : null
  const metadataProviderSources: Record<string, string[]> = {
    anime: ['kitsu'], series: ['tvmaze'], books: ['openlibrary'], movies: ['omdb', 'imdb', 'cinemeta'], games: ['steam'],
  }
  const metadataIdentity = loadedItem
    ? data?.externalIds?.find(entry => metadataProviderSources[loadedItem.category]?.includes(entry.source) && entry.externalId.trim())
    : undefined
  const metadataFeedback = useDetailMetadata({
    itemId: loadedItem?.id,
    category: loadedItem?.category ?? '',
    details: data?.details ?? null,
    providerIdentity: metadataIdentity ? { source: metadataIdentity.source, externalId: metadataIdentity.externalId } : null,
    coverImage: loadedItem?.coverImage ?? null,
  })

  const handleSave = () => {
    if (!item) return
    setSaveError(null)
    const validation = validateUpdateItem({ notes: editNotes, rating: editRating })
    if ('error' in validation) {
      setSaveError(formatZodIssues(validation.issues))
      return
    }
    updateMutation.mutate(
      { id: item.id, notes: editNotes, rating: editRating },
      {
        onSuccess: data => {
          const updatedItem = data.item
          if (updatedItem) {
            setItem(updatedItem)
            setEditRating(updatedItem.rating ?? null)
            setEditing(false)
            toast.success('Notes saved')
          } else {
            const message = 'Save failed'
            setSaveError(message)
            toast.error(message)
          }
        },
        onError: () => { setSaveError('Network error'); toast.error('Could not save notes') },
      }
    )
  }

  const beginNotesEdit = () => {
    setEditing(true)
    setEditNotes(item?.notes || '')
  }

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
  const genres: string[] = (() => {
    if (typeof details?.genres === 'string') {
      try { return JSON.parse(details.genres) } catch { return [] }
    }
    return Array.isArray(details?.genres) ? details.genres : []
  })()
  const seriesDetails = (details as SeriesDetailsData | null)
  const repeatCount = item.rewatchCount ?? 0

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
        if (d.totalEpisodes != null) rows.push({ label: 'Episodes', value: String(d.totalEpisodes) })
        if (d.sourceMaterial) rows.push({ label: 'Source Material', value: String(d.sourceMaterial) })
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
        if (d.totalPages != null) rows.push({ label: 'Pages', value: d.totalChapters ? `${d.totalPages} · ${d.totalChapters} chapters` : String(d.totalPages) })
        if (d.isbn) rows.push({ label: 'ISBN', value: String(d.isbn) })
        if (d.edition) rows.push({ label: 'Edition', value: String(d.edition) })
        if (d.language) rows.push({ label: 'Language', value: String(d.language) })
        break
      case 'games':
        if (d.platform) rows.push({ label: 'Platform', value: String(d.platform) })
        if (d.playtime != null) rows.push({ label: 'Playtime', value: `${d.playtime}h` })
        break
    }
    return rows
  })()
  const plotText = (details as Record<string, unknown>)?.plot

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
      {/* Identity and contextual metadata */}
      <div className="cmd-detail-identity">
        <h1 className="cmd-detail-title">{item.title}</h1>
        {Boolean(item.year || genres.length > 0 || (details as Record<string, unknown>)?.year || (providerHref && providerLabel)) && (
          <div className="cmd-detail-meta">
            {item.year && <span>{item.year}</span>}
            {genres.length > 0 && (
              <span className="cmd-detail-genres">
                {genres.slice(0, 2).map(genre => <span key={genre} className="cmd-detail-genre">{genre}</span>)}
              </span>
            )}
            {(() => {
              // Fallback: if item.year is null, try to show year from API metadata (anime seasonYear, etc.)
              const detailsYear = (details as Record<string, unknown>)?.year as number | null | undefined
              if (!item.year && detailsYear) {
                return <span>{detailsYear}</span>
              }
              return null
            })()}
            {providerHref && providerLabel && <a className="cmd-detail-provider" href={providerHref} target="_blank" rel="noopener noreferrer">{providerLabel} <ArrowUpRight size={13} aria-hidden="true" /></a>}
          </div>
        )}
      </div>

      {/* Status and rating share one compact, responsive control row. */}
      <div className="flex flex-wrap items-center gap-2">
        <StatusPopover
          value={item.status ?? ''}
          onSelect={next => {
            updateMutation.mutate(
              { id: item.id, status: next as typeof item.status },
              { onSuccess: data => { const updatedItem = data.item; if (updatedItem) setItem(updatedItem) } },
            )
          }}
        />
        <StarRating
          value={item.rating ?? null}
          onChange={v => {
            setEditRating(v)
            updateMutation.mutate(
              { id: item.id, rating: v },
              { onSuccess: data => { const updatedItem = data.item; if (updatedItem) { setItem(updatedItem); setEditRating(updatedItem.rating ?? null); toast.success('Rating saved') } else toast.error('Rating could not be saved') }, onError: () => toast.error('Rating could not be saved') },
            )
          }}
          size="md"
          showValue
        />
      </div>

      {/* Personal tracking */}
      <section className="cmd-detail-tracking">
        <h2 className="cmd-detail-section-label">Tracking</h2>
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        {effectiveCategory !== 'games' && (
          <TriStateSelect
            label={effectiveCategory === 'books' ? 'Reread?' : 'Rewatch?'}
            value={item.revisit === 1 ? true : item.revisit === 0 ? false : null}
            onChange={next => {
              if (!item) return
              // When starting a rewatch, reset episode/chapter progress to 1
              const isStartingRewatch = next === true
              if (isStartingRewatch && ['series', 'anime', 'books'].includes(effectiveCategory)) {
                const resets: Record<string, () => void> = {
                  series: () => progressUpdate.mutate({ itemId: item.id, category: 'series', season: 1, episode: 1 }),
                  anime: () => progressUpdate.mutate({ itemId: item.id, category: 'anime', episode: 1 }),
                  books: () => progressUpdate.mutate({ itemId: item.id, category: 'books', currentChapter: 1, currentPage: 0 }),
                }
                const reset = resets[effectiveCategory]
                if (reset) {
                  reset()
                  // Update local details state so the guide reflects reset immediately
                  setDetails(prev => prev ? {
                    ...prev,
                    ...(effectiveCategory === 'series' ? { season: 1, episode: 1 } : {}),
                    ...(effectiveCategory === 'anime' ? { episode: 1 } : {}),
                    ...(effectiveCategory === 'books' ? { currentChapter: 1, currentPage: 0 } : {}),
                  } : prev)
                }
              }
              setItem(prev => prev ? { ...prev, revisit: next === null ? null : (next ? 1 : 0) } : prev)
              updateMutation.mutate({ id: item.id, revisit: next === null ? null : next }, { onError: () => { setItem(prev => prev ? { ...prev, revisit: item.revisit ?? null } : prev); toast.error('Could not update') } })
            }}
          />
        )}
        <button
          type="button"
          onClick={() => {
            if (!item) return
            const next = repeatCount + 1
            setItem(prev => prev ? { ...prev, rewatchCount: next } : prev)
            updateMutation.mutate({ id: item.id, rewatchCount: next }, { onError: () => { setItem(prev => prev ? { ...prev, rewatchCount: repeatCount } : prev); toast.error('Could not update') } })
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-foreground/20 bg-secondary/70 px-2.5 py-1 text-xs cursor-pointer hover:bg-secondary/80 transition-colors"
          title={effectiveCategory === 'games' ? 'Tap to increment plays' : 'Tap to increment playcount'}
        >
          {effectiveCategory === 'games' ? (
            <span className="tabular-nums font-semibold text-primary">Plays: {repeatCount}</span>
          ) : (
            <>
              <span className="tabular-nums font-semibold text-primary">{repeatCount}</span>
              <span className="text-muted-foreground">plays</span>
            </>
          )}
        </button>
        </div>
        {effectiveCategory === 'books' && <BookProgressField itemId={item.id} details={details || {}} externalIds={externalIds} />}
        {effectiveCategory === 'series' && <SeriesProgressField itemId={item.id} details={details || {}} externalIds={externalIds} />}
        {effectiveCategory === 'anime' && <AnimeProgressField itemId={item.id} details={details || {}} externalIds={externalIds} />}

      </section>

      {plotText && (
        <section className="space-y-2">
          <h2 className="cmd-detail-section-label">Plot</h2>
          <p className="max-w-3xl text-sm leading-relaxed text-foreground">{String(plotText)}</p>
        </section>
      )}

      {effectiveCategory === 'anime' && typeof details?.description === 'string' && details.description.trim() && (
        <section className="space-y-2" aria-label="Anime summary">
          <h2 className="cmd-detail-section-label">Summary</h2>
          <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-foreground">{details.description}</p>
        </section>
      )}
      {effectiveCategory === 'games' && <GameSummary details={details} />}


      {/* Inline notes */}
      <section className="mt-1">
        {/* Section header and editing controls */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            Personal note
          </div>
        </div>

        {/* Notes content */}
        <div className="pt-2">
          {editing ? (
            <div className="space-y-2">
              <RichTextToolbar textareaRef={notesTextareaRef} value={editNotes} onChange={v => { setEditNotes(v); setSaveError(null) }} />
              <textarea
                ref={notesTextareaRef}
                value={editNotes}
                onChange={e => { setEditNotes(e.target.value); setSaveError(null) }}
                rows={5}
                placeholder="Your thoughts..."
                className="min-h-[120px] w-full resize-y rounded-md border border-input bg-transparent px-3 py-2.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
              <div className="flex items-center justify-between gap-3">
                {saveError && <p className="text-destructive text-sm">{saveError}</p>}
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => { setEditing(false); setEditNotes(item.notes || ''); setSaveError(null) }} className="rounded-md px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">Cancel</button>
                  <button type="button" onClick={handleSave} className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity">Save</button>
                </div>
              </div>
            </div>
          ) : item.notes ? (
            <div
              className="cmd-detail-notes-surface"
              role="button"
              aria-label={`Edit my notes for ${item.title}`}
              tabIndex={0}
              onClick={beginNotesEdit}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  beginNotesEdit()
                }
              }}
            >
              <div className="prose prose-invert prose-sm max-w-none text-foreground">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {item.notes}
                </ReactMarkdown>
              </div>
            </div>
          ) : (
            <div
              className="cmd-detail-notes-surface cmd-detail-notes-surface-empty"
              role="button"
              aria-label={`Add notes for ${item.title}`}
              tabIndex={0}
              onClick={beginNotesEdit}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  beginNotesEdit()
                }
              }}
            >
              <span className="text-sm text-muted-foreground">No notes yet</span>
              <span className="mt-1 text-xs text-muted-foreground/60">Click to add your thoughts</span>
            </div>
          )}
        </div>
      </section>

      {/* Existing activity remains available after the specified composition. */}
      <section className="border-t border-border/60 pt-4">
        <div className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
          Timeline
        </div>
        <div className="max-h-[320px] overflow-y-auto pt-2">
          <ActivityTimeline itemId={item.id} />
        </div>
      </section>

      {(externalMetaRows.length > 0 || cast.length > 0) && (
        <details className="cmd-detail-subordinate">
          <summary>Facts and cast</summary>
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

    </>
  )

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
        <span className="cmd-detail-crumb-separator" aria-hidden="true">/</span>
        <span className="cmd-detail-crumb-category">{getCategoryLabel(effectiveCategory)}</span>
        <span className="cmd-detail-crumb-separator" aria-hidden="true">/</span>
        <span className="cmd-detail-crumb-current">{item.title}</span>
        <button
          type="button"
          onClick={() => setShowDetailsModal(true)}
          className="cmd-detail-edit"
        >
          Edit details
        </button>
        </header>
      {detailLayout === 'split' ? (
        <div className="flex flex-col gap-5 p-5 min-h-full">
          {/* Cover — always shown on mobile full-screen detail */}
          {item.coverImage ? (
            <div className="w-full aspect-[2/3] max-w-[200px] mx-auto overflow-hidden rounded-xl border border-border/70 bg-card/40 shadow-sm md:hidden">
              <img
                src={item.coverImage}
                alt={item.title}
                className={`w-full h-full ${effectiveCategory === 'games' ? 'object-contain bg-secondary' : 'object-cover'} cursor-pointer`}
                onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
                onClick={() => { setLightboxImage(item.coverImage); setLightboxOpen(true) }}
              />
            </div>
          ) : (
            <div className="w-full max-w-[200px] mx-auto aspect-[2/3] flex flex-col items-center justify-center gap-2 rounded-xl border border-border/70 bg-gradient-to-br from-muted to-muted/60 p-4 text-center md:hidden">
              <Film className="h-10 w-10 text-muted-foreground/50" />
              <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-widest">No Cover</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowArtPicker(true)}
            className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline mx-auto md:hidden"
          >
            Change cover
          </button>
          <div className="space-y-5">{content}</div>
        </div>
      ) : (
        <div className="cmd-detail-composition">
          <aside className="w-full shrink-0 md:w-[280px]">
            {item.coverImage ? (
              <button
                type="button"
                className="block w-full cursor-zoom-in rounded-md"
                onClick={() => { setLightboxImage(item.coverImage); setLightboxOpen(true) }}
                aria-label={`View full-size cover for ${item.title}`}
              >
                <img
                  src={item.coverImage}
                  alt={item.title}
                  className={`w-full aspect-[2/3] rounded-md ${effectiveCategory === 'games' ? 'object-contain bg-secondary' : 'object-cover'} shadow-lg`}
                  onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
                />
              </button>
            ) : (
              <div className="aspect-[2/3] flex flex-col items-center justify-center gap-2 rounded-md bg-secondary p-4 text-center">
                <Film className="h-10 w-10 text-muted-foreground/50" />
                <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-widest">No Cover</p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowArtPicker(true)}
              className="mt-2 flex w-full items-center justify-center px-3 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Change cover
            </button>
          </aside>
          <div className="min-w-0 max-w-[680px] space-y-5">{content}</div>
        </div>
      )}
      </div>

      <ArtLightbox
        src={lightboxImage}
        alt={item.title}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
      />

      <ArtPicker
        itemId={item.id}
        currentCover={item.coverImage}
        open={showArtPicker}
        onOpenChange={setShowArtPicker}
        onSave={newCover => {
          if (newCover !== undefined) {
            setItem(prev => prev ? { ...prev, coverImage: newCover } : prev)
          }
        }}
      />

      {showDetailsModal && item && (
        <AddDetailsModal
          itemId={item.id}
          itemTitle={item.title}
          category={item.category}
          existingDetails={details || {}}
          itemTags={itemTags}
          coverImage={item.coverImage}
          onChangeCover={() => {
            setShowDetailsModal(false)
            setShowArtPicker(true)
          }}
          onClose={() => setShowDetailsModal(false)}
          onSave={newDetails => {
            handleDetailsSave(newDetails)
          }}
          onItemSave={updated => {
            setItem(prev => prev ? { ...prev, title: updated.title, tags: JSON.stringify(updated.tags) } : prev)
            setItemTags(updated.tags)
          }}
          onDelete={handleDelete}
        />
      )}
    </div>
  )
}
