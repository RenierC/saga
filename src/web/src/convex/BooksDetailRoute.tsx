import { useLibraryNavigate } from './useLibraryNavigate'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { usePaginatedQuery, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { api } from '../../../..//convex/_generated/api'
import { StarRating } from '@/components/StarRating'
import { StatusPopover } from '@/components/StatusPopover'
import { BookProgressPresentation } from '@/components/BookProgressPresentation'
import { DetailNotesPresentation } from '@/components/DetailNotes'
import { ActivityTimelineView } from '@/components/ui/ActivityTimelineView'
import { ArtLightbox } from '@/components/ArtLightbox'
import { AddDetailsModalView } from '@/components/AddDetailsModalView'
import { Skeleton } from '@/components/ui/skeleton'
import { BookDetailPresentation, DetailPageFrame } from '@/pages/BookDetailPresentation'
import { useHub } from '@/lib/HubContext'
import { BooksCoverDialog } from './BooksCoverDialog'
import { ReadCountControl } from './ReadCountControl'
import { bookId, useBooksPort } from './BooksContext'
import { bookProviderLabel, mapBookToDetail } from './booksPresentation'

function BooksHistory({ id }: { id: string }) {
  const data = usePaginatedQuery(api.books.activityFor, { id: bookId(id) }, { initialNumItems: 50 })
  const [expanded, setExpanded] = useState(false)
  const events = data.results.map(event => {
    const eventTime = new Date(event._creationTime).toISOString()
    return { id: event._id, itemId: id, eventType: event.meaning, eventTime, payload: { ...event.payload, category: event.category }, source: 'convex-books', sourceId: null, createdAt: eventTime }
  })
  return <ActivityTimelineView events={events} isLoading={data.status === 'LoadingFirstPage'} isError={false} onRetry={() => {}} expanded={expanded} onExpandedChange={setExpanded} hasMore={data.status === 'CanLoadMore'} onLoadMore={() => data.loadMore(50)} />
}

export function BooksDetailRoute({ id }: { id: string }) {
  const navigate = useLibraryNavigate()
  const location = useLocation()
  const port = useBooksPort()
  const { setSelectedItemId, setDetailLayout } = useHub()
  const book = useQuery(api.books.get, { id: bookId(id) })
  const [synopsisExpanded, setSynopsisExpanded] = useState(false)
  const [coverOpen, setCoverOpen] = useState(false)
  const [coverLightboxOpen, setCoverLightboxOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [detailsFocusField, setDetailsFocusField] = useState<'totalPages' | undefined>()
  const coverButtonRef = useRef<HTMLButtonElement | null>(null)
  const detailsBaseRevision = useRef(0)
  const activeOwner = useRef(id)
  useEffect(() => { activeOwner.current = id; return () => { if (activeOwner.current === id) activeOwner.current = '' } }, [id])

  const back = () => {
    navigate(`/books${location.search}`)
    setTimeout(() => { setSelectedItemId(null); setDetailLayout('split') }, 0)
  }
  if (book === undefined) return <div className="space-y-4 p-5"><Skeleton className="h-5 w-24" /><Skeleton className="h-8 w-48" /><Skeleton className="h-4 w-32" /></div>
  if (book === null) return <DetailPageFrame onBack={back} onEdit={() => {}}><div role="status" className="py-12 text-center text-muted-foreground">Book not found.</div></DetailPageFrame>
  const { item, details } = mapBookToDetail(book)
  const sourceLabel = bookProviderLabel(details.source.provider)

  const onRating = async (rating: number | null) => { try { await port.saveRating({ id: book._id, rating }) } catch { toast.error('Rating could not be saved') } }
  const onStatus = async (status: string) => { try { await port.saveStatus({ id: book._id, status: status as typeof book.status }) } catch { toast.error('Could not update status') } }
  const revisitControl = <label className="cmd-detail-revisit">Would read again?
    <select value={book.revisit === null ? 'unknown' : book.revisit ? 'yes' : 'no'} onChange={event => {
      const revisit = event.target.value === 'unknown' ? null : event.target.value === 'yes'
      void port.saveRevisit({ id: book._id, revisit }).catch(() => toast.error('Could not update reread preference'))
    }}><option value="yes">Yes</option><option value="no">No</option><option value="unknown">Undecided</option></select>
  </label>
  const existingDetails = {
    author: book.author, publishedYear: book.publishedYear, totalPages: book.totalPages,
    publisher: book.publisher, isbn: book.isbn, edition: book.edition, language: book.language,
    description: book.description, genres: book.genres ?? [],
  }
  const openDetails = (focusField?: 'totalPages') => {
    detailsBaseRevision.current = book.detailsRevision ?? 0
    setDetailsFocusField(focusField)
    setDetailsOpen(true)
  }
  const overlays = <>
    <ArtLightbox src={item.coverImage} alt={item.title} open={coverLightboxOpen} onClose={() => setCoverLightboxOpen(false)} returnFocusRef={coverButtonRef} />
    <BooksCoverDialog id={id} open={coverOpen} coverImage={item.coverImage} coverMode={book.coverMode} coverState={book.coverState} providerCoverAvailable={book.providerCoverAvailable} providerRetryAvailable={book.providerRetryAvailable} hasProviderSource={details.source.provider === 'openlibrary'} onClose={() => setCoverOpen(false)} />
    {detailsOpen && <AddDetailsModalView itemId={id} itemTitle={book.title} itemYear={book.publishedYear} category="books" focusField={detailsFocusField} existingDetails={existingDetails} itemTags={[]} coverImage={item.coverImage}
      onChangeCover={() => { setDetailsOpen(false); setDetailsFocusField(undefined); setCoverOpen(true) }} onClose={() => { if (activeOwner.current === id) { setDetailsOpen(false); setDetailsFocusField(undefined) } }}
      onSave={() => {}} onItemSave={() => {}} onDelete={async () => { await port.remove({ id: book._id }); if (activeOwner.current === id) { setDetailsOpen(false); navigate(`/books${location.search}`, { replace: true }); setSelectedItemId(null); setDetailLayout('split') } }}
      saveReferences={async input => {
        const value = input.details as { author?: string; publishedYear?: number; totalPages?: number; publisher?: string; isbn?: string; edition?: string; language?: string; description?: string; genres?: string[] }
        await port.saveDetails({ id: book._id, expectedRevision: detailsBaseRevision.current, ...value })
      }}
      updateItem={async input => { await port.saveDetails({ id: book._id, expectedRevision: detailsBaseRevision.current, title: input.title, ...(input.year !== undefined ? { publishedYear: input.year } : {}) }); detailsBaseRevision.current++ }} />}
  </>
  const countControl = <ReadCountControl key={book._id} itemId={id} count={book.consumptionCount} onSave={(consumptionCount, expectedCount) => port.saveCount({ id: book._id, consumptionCount, expectedCount })} onLogRead={intentId => port.logRead({ id: book._id, intentId })} />
  const noteControl = <DetailNotesPresentation key={`convex:${id}`} itemId={id} ownerKey={`convex:${id}`} value={book.note} valueUpdatedAt={null} saveMode="explicit"
    send={async input => { await port.saveNote({ id: book._id, note: input.notes, expectedNote: input.expectedNotes ?? book.note }); return {} }} />

  return <DetailPageFrame onBack={back} onEdit={() => openDetails()} overlays={overlays}>
    <BookDetailPresentation item={item} details={details} providerHref={details.source.canonicalUrl} providerLabel={sourceLabel} coverButtonRef={coverButtonRef} coverFeedback
      onCoverClick={() => item.coverImage && setCoverLightboxOpen(true)} synopsisExpanded={synopsisExpanded} onSynopsisExpanded={setSynopsisExpanded}
      ratingControl={<StarRating className="cmd-detail-rating" value={book.rating} onChange={value => { void onRating(value) }} size="md" showValue />}
      statusControl={<StatusPopover value={book.status} onSelect={status => { void onStatus(status) }} />}
      progressControl={<BookProgressPresentation itemId={id} page={book.page} totalPages={book.totalPages} onSave={(page, expectedPage) => port.savePage({ id: book._id, page, expectedPage })} onEditTotalPages={() => openDetails('totalPages')} />}
      countControl={countControl} notesControl={noteControl} revisitControl={revisitControl}
      historyControl={<BooksHistory id={id} />} />
  </DetailPageFrame>
}
