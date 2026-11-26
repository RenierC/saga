import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom'
import { toast } from 'sonner'
import { PRIMARY_CATEGORIES, getCategoryLabel } from '@/lib/categories'
import { useCreateItem } from '@/lib/queryhooks'
import type { CreateItemRequest } from '@/lib/sagaApi'
import { LocalCoverInput } from '@/components/LocalCoverInput'
import type { PickedItem, CategoryKey } from './primitives'
import { detailPath } from '@/lib/utils'
import { CategoryChips } from './CategoryChips'
import { Select } from 'radix-ui'

export interface PickedFormProps {
  picked: PickedItem | null
  manual?: boolean
  initialManualTitle?: string
  initialManualCategory?: CategoryKey
  onSubmit: (itemId: string, category: CategoryKey) => void
  onCancel: () => void
  onEscape?: () => void
  onCategoryChange?: (category: CategoryKey) => void
  allowedCategories?: CategoryKey[]
  idPrefix?: string
}
const newToken = () => crypto.randomUUID()
type Operation = { location: string; payload: CreateItemRequest & { submissionToken: string } }

export function PickedForm(props: PickedFormProps) {
  const createItem = useCreateItem()
  return <PickedFormView {...props} create={createItem.mutateAsync} />
}

export function PickedFormView({ picked, manual = false, initialManualTitle = '', initialManualCategory = 'movies', onSubmit, onCancel, onEscape, onCategoryChange, allowedCategories, idPrefix = manual ? 'manual' : 'picked', create, preflight, navigateOwned, isCurrent = () => true }: PickedFormProps & { create: (payload: CreateItemRequest & { submissionToken: string }) => Promise<{ item: { id: string } }>; preflight?: (payload: CreateItemRequest) => void; navigateOwned?: NavigateFunction; isCurrent?: () => boolean }) {
  const titleId = `${idPrefix}-title`; const yearId = `${idPrefix}-year`
  const defaultNavigate = useNavigate(); const navigate = navigateOwned ?? defaultNavigate; const location = useLocation()
  const manualCategory = (picked?.category ?? initialManualCategory) as CategoryKey
  const [category, setCategory] = useState<CategoryKey>(manualCategory)
  const [title, setTitle] = useState(picked?.title || initialManualTitle)
  const manualTitleEditedRef = useRef(false)
  const operationRef = useRef<Operation | null>(null)
  useEffect(() => {
    if (manual && !picked && !operationRef.current) setCategory(initialManualCategory)
  }, [manual, picked, initialManualCategory])
  useEffect(() => {
    if (manual && !picked && allowedCategories?.length && !allowedCategories.includes(category) && !operationRef.current) {
      const next = allowedCategories.includes(initialManualCategory) ? initialManualCategory : allowedCategories[0]
      setCategory(next)
      onCategoryChange?.(next)
    }
  }, [manual, picked, allowedCategories, category, initialManualCategory, onCategoryChange])
  useEffect(() => {
    if (manual && !picked && !manualTitleEditedRef.current && !operationRef.current) setTitle(initialManualTitle)
  }, [manual, picked, initialManualTitle])
  const [year, setYear] = useState(picked?.year?.toString() ?? '')
  const [status, setStatus] = useState<CreateItemRequest['status']>('watchlist')
  const [notes, setNotes] = useState('')
  const [cover, setCover] = useState<string | null>(picked?.coverImage || null)
  const [localCover, setLocalCover] = useState<CreateItemRequest['localCover']>(undefined)
  const [coverProcessing, setCoverProcessing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlightRef = useRef(false); const retiredRef = useRef(false)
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
    if (!operationRef.current && allowedCategories && !allowedCategories.includes(category)) { setError('That category is hidden. Choose a visible category.'); return }
    const parsedYear = year.trim() ? Number(year) : undefined
    if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1800 || parsedYear > 2100)) { setError('Enter a year between 1800 and 2100'); return }
    setError(null)
    if (!operationRef.current) {
      const payload: CreateItemRequest & { submissionToken: string } = {
        category: category as CreateItemRequest['category'], title: cleanTitle, status, notes,
        ...(localCover !== undefined ? { localCover } : { coverImage: manual ? cover : cover?.trim() || null }),
        ...(parsedYear != null ? { year: parsedYear } : {}),
        ...(picked?.source && picked.externalId ? { providerIdentity: {
          source: picked.source as NonNullable<CreateItemRequest['providerIdentity']>['source'], externalId: picked.externalId,
          ...(picked.canonicalUrl ? { canonicalUrl: picked.canonicalUrl } : {}),
        } } : {}),
        submissionToken: newToken(),
      }
      try { preflight?.(payload) } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Invalid entry")
        return
      }
      operationRef.current = { location: locationKey, payload }
    }
    inFlightRef.current = true; setSubmitting(true)
    try {
      const { payload } = operationRef.current!
      const data = await create(payload)
      if (retiredRef.current || !isCurrent() || currentLocationRef.current !== operationRef.current?.location) return
      retiredRef.current = true; toast.success(`Added ${payload.title}`)
      onSubmit(data.item.id, payload.category as CategoryKey); navigate(detailPath(payload.category as CategoryKey, data.item.id, location.search))
    } catch (cause) {
      if (retiredRef.current || !isCurrent() || currentLocationRef.current !== operationRef.current?.location) return
      const msg = cause instanceof Error ? cause.message : 'Could not add item'; setError(msg); toast.error(msg)
    } finally { inFlightRef.current = false; if (!retiredRef.current) setSubmitting(false) }
  }

  return <form className={`add-form${manual ? ' add-form-manual' : ''}`} onSubmit={submit} onKeyDown={event => {
    if (manual && event.target instanceof HTMLTextAreaElement && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault(); event.stopPropagation(); void submit()
    }
  }}>
    {picked && <div className="add-form-picked"><div className="picked-info"><div className="add-form-picked-label">Selected · {catLabel}</div><div className="add-form-picked-title">{picked.title}</div>{picked.source && <div className="add-form-picked-sub">{picked.source}</div>}</div></div>}
    {manual && <CategoryChips mode="manual" categories={allowedCategories} value={[category]} disabled={locked || submitting} onChange={categories => {
      const nextCategory = categories[0]
      if (nextCategory && !operationRef.current) { setCategory(nextCategory); onCategoryChange?.(nextCategory) }
    }} />}
    <div className={manual ? 'manual-form-layout' : 'manual-form-fields'}>
      <div className="manual-form-fields">
        <div className="add-field"><label htmlFor={titleId}>Title <span aria-hidden="true">*</span></label><input id={titleId} value={title} onChange={event => { if (!operationRef.current) { manualTitleEditedRef.current = true; setTitle(event.target.value) } }} autoFocus required disabled={submitting || locked} /></div>
        {manual && <div className="manual-metadata-row"><div className="add-field"><label htmlFor={yearId}>Year <span>(optional)</span></label><input className="manual-year-input" id={yearId} type="number" min="1800" max="2100" value={year} onChange={event => { if (!operationRef.current) setYear(event.target.value) }} disabled={submitting || locked} /></div><div className="add-field"><label id="manual-status-label">Status</label><Select.Root value={status} onValueChange={value => { if (!operationRef.current) setStatus(value as CreateItemRequest['status']) }} disabled={submitting || locked}>
          <Select.Trigger id="manual-status" className="manual-status-trigger" aria-labelledby="manual-status-label"><Select.Value /><Select.Icon aria-hidden="true"><ChevronDown size={14} /></Select.Icon></Select.Trigger>
          <Select.Portal><Select.Content className="manual-status-content" position="popper" sideOffset={4} onKeyDown={event => event.stopPropagation()} onEscapeKeyDown={event => { if (!onEscape) return; event.preventDefault(); onEscape() }}><Select.Viewport>{[['watchlist', 'Watchlist'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['paused', 'Paused'], ['dropped', 'Dropped']].map(([value, label]) => <Select.Item className="manual-status-item" value={value} key={value}><Select.ItemText>{label}</Select.ItemText></Select.Item>)}</Select.Viewport></Select.Content></Select.Portal>
        </Select.Root></div></div>}
        {manual && <div className="manual-notes-field"><label htmlFor={`${idPrefix}-notes`}>Notes <span>(optional)</span></label><textarea id={`${idPrefix}-notes`} value={notes} onChange={event => { if (!operationRef.current) setNotes(event.target.value) }} placeholder="Anything you'd like to remember…" disabled={submitting || locked} /></div>}
      </div>
      {(manual || picked) && <LocalCoverInput value={cover} disabled={submitting || locked} presentation={manual ? 'prominent' : 'compact'} onProcessing={setCoverProcessing} onChange={(remoteUrl, bytes) => { if (!operationRef.current) { setCover(remoteUrl); setLocalCover(bytes) } }} />}
    </div>
    {error && <p className="add-form-error" role="alert">{error}</p>}
    <div className="add-footer"><button type="submit" className="add-submit" disabled={submitting || retiredRef.current || coverProcessing || !title.trim()}>{submitting ? 'Adding…' : error && operationRef.current ? 'Retry' : `Add ${picked ? `to ${catLabel}` : 'to library'}`}</button><button type="button" className="add-cancel" onClick={onCancel} disabled={submitting}>Cancel</button></div>
  </form>
}
