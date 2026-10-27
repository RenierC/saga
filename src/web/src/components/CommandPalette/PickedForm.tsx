import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { PRIMARY_CATEGORIES, getCategoryLabel } from '@/lib/categories'
import { useCreateItem } from '@/lib/queryhooks'
import type { CreateItemRequest } from '@/lib/sagaApi'
import { LocalCoverInput } from '@/components/LocalCoverInput'
import type { PickedItem, CategoryKey } from './primitives'
import { detailPath } from '@/lib/utils'

interface PickedFormProps {
  picked: PickedItem | null
  manual?: boolean
  initialManualTitle?: string
  initialManualCategory?: CategoryKey
  onSubmit: (itemId: string, category: CategoryKey) => void
  onCancel: () => void
  onCategoryChange?: (category: CategoryKey) => void
}
const newToken = () => crypto.randomUUID()
type Operation = { signature: string; location: string; payload: CreateItemRequest & { submissionToken: string } }

export function PickedForm({ picked, manual = false, initialManualTitle = '', initialManualCategory = 'movies', onSubmit, onCancel, onCategoryChange }: PickedFormProps) {
  const navigate = useNavigate(); const location = useLocation(); const createItem = useCreateItem()
  const [category, setCategory] = useState<CategoryKey>((picked?.category ?? initialManualCategory) as CategoryKey)
  const [title, setTitle] = useState(picked?.title || initialManualTitle)
  const [year, setYear] = useState(picked?.year?.toString() ?? '')
  const [status, setStatus] = useState<CreateItemRequest['status']>('watchlist')
  const [cover, setCover] = useState<string | null>(picked?.coverImage || null)
  const [localCover, setLocalCover] = useState<CreateItemRequest['localCover']>(undefined)
  const [coverProcessing, setCoverProcessing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const operationRef = useRef<Operation | null>(null); const inFlightRef = useRef(false); const retiredRef = useRef(false)
  const locationKey = `${location.pathname}${location.search}`; const initialLocationRef = useRef(locationKey); const currentLocationRef = useRef(locationKey)
  currentLocationRef.current = locationKey
  useEffect(() => { if (locationKey !== initialLocationRef.current) retiredRef.current = true }, [locationKey])
  useEffect(() => { retiredRef.current = false; return () => { retiredRef.current = true } }, [])
  const locked = Boolean(operationRef.current); const catLabel = getCategoryLabel(category)

  async function submit(event?: React.FormEvent) {
    event?.preventDefault()
    if (inFlightRef.current || retiredRef.current || coverProcessing) return
    const cleanTitle = title.trim()
    if (!cleanTitle) { setError('Title is required'); return }
    if (!PRIMARY_CATEGORIES.some(c => c.key === category)) { setError('Choose a category'); return }
    const parsedYear = year.trim() ? Number(year) : undefined
    if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1800 || parsedYear > 2100)) { setError('Enter a year between 1800 and 2100'); return }
    setError(null)
    const signature = JSON.stringify({ category, title: cleanTitle, year: parsedYear, status, cover, localCover, picked })
    if (operationRef.current?.signature !== signature) {
      const payload: CreateItemRequest & { submissionToken: string } = {
        category: category as CreateItemRequest['category'], title: cleanTitle, status, notes: '',
        ...(localCover !== undefined ? { localCover } : { coverImage: manual ? cover : cover?.trim() || null }),
        ...(parsedYear != null ? { year: parsedYear } : {}),
        ...(picked?.source && picked.externalId ? { providerIdentity: {
          source: picked.source as NonNullable<CreateItemRequest['providerIdentity']>['source'], externalId: picked.externalId,
          ...(picked.canonicalUrl ? { canonicalUrl: picked.canonicalUrl } : {}),
        } } : {}),
        submissionToken: newToken(),
      }
      operationRef.current = { signature, location: locationKey, payload }
    }
    inFlightRef.current = true; setSubmitting(true)
    try {
      const { payload } = operationRef.current!
      const data = await createItem.mutateAsync(payload)
      if (retiredRef.current || currentLocationRef.current !== operationRef.current?.location) return
      retiredRef.current = true; toast.success(`Added ${payload.title}`)
      onSubmit(data.item.id, payload.category as CategoryKey); navigate(detailPath(payload.category as CategoryKey, data.item.id, location.search))
    } catch (cause) {
      if (retiredRef.current || currentLocationRef.current !== operationRef.current?.location) return
      const msg = cause instanceof Error ? cause.message : 'Could not add item'; setError(msg); toast.error(msg)
    } finally { inFlightRef.current = false; if (!retiredRef.current) setSubmitting(false) }
  }

  return <form className="add-form" onSubmit={submit}>
    {picked && <div className="add-form-picked"><div className="picked-info"><div className="add-form-picked-label">Selected · {catLabel}</div><div className="add-form-picked-title">{picked.title}</div>{picked.source && <div className="add-form-picked-sub">{picked.source}</div>}</div></div>}
    {manual && <fieldset className="manual-category-picker" disabled={submitting || locked}><legend>Category</legend><div className="manual-category-grid">
      {PRIMARY_CATEGORIES.map(item => <button key={item.key} type="button" className={category === item.key ? 'selected' : ''} aria-pressed={category === item.key} onClick={() => { if (!operationRef.current) { const nextCategory = item.key as CategoryKey; setCategory(nextCategory); onCategoryChange?.(nextCategory) } }}><span>{item.emoji}</span>{item.label}</button>)}
    </div></fieldset>}
    <div className="add-field"><label htmlFor="picked-title">Title <span aria-hidden="true">*</span></label><input id="picked-title" value={title} onChange={event => { if (!operationRef.current) setTitle(event.target.value) }} autoFocus required disabled={submitting || locked} /></div>
    {manual && <div className="manual-metadata-row"><div className="add-field"><label htmlFor="manual-year">Year <span>(optional)</span></label><input id="manual-year" type="number" min="1800" max="2100" value={year} onChange={event => { if (!operationRef.current) setYear(event.target.value) }} disabled={submitting || locked} /></div><div className="add-field"><label htmlFor="manual-status">Status</label><select id="manual-status" value={status} onChange={event => { if (!operationRef.current) setStatus(event.target.value as CreateItemRequest['status']) }} disabled={submitting || locked}><option value="watchlist">Watchlist</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="paused">Paused</option><option value="dropped">Dropped</option></select></div></div>}
    {(manual || picked) && <LocalCoverInput value={cover} disabled={submitting || locked} onProcessing={setCoverProcessing} onChange={(remoteUrl, bytes) => { if (!operationRef.current) { setCover(remoteUrl); setLocalCover(bytes) } }} />}
    {error && <p className="add-form-error" role="alert">{error}</p>}
    <div className="add-footer"><button type="submit" className="add-submit" disabled={submitting || retiredRef.current || coverProcessing || !title.trim()}>{submitting ? 'Adding…' : error && operationRef.current ? 'Retry' : `Add ${picked ? `to ${catLabel}` : 'to library'}`}</button><button type="button" className="add-cancel" onClick={onCancel} disabled={submitting}>Cancel</button></div>
  </form>
}
