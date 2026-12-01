import * as React from 'react'
import { ImageIcon, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { AnimeDetailsSchema, BookDetailsSchema, GameDetailsSchema, MovieDetailsSchema, SeriesDetailsSchema } from '@/lib/domain'
import type { CategoryKey as Category } from '@/lib/categories'
import './AddDetailsModal.css'

type Field = { key: string; label: string; type?: 'number'; placeholder?: string }
const fieldsByCategory: Record<Category, Field[]> = {
  movies: [{ key: 'year', label: 'Release year (metadata)', type: 'number' }, { key: 'director', label: 'Director' }, { key: 'runtime', label: 'Runtime (min)', type: 'number' }, { key: 'genres', label: 'Genres', placeholder: 'Comma-separated' }],
  books: [{ key: 'publishedYear', label: 'Published year (metadata)', type: 'number' }, { key: 'author', label: 'Author' }, { key: 'totalPages', label: 'Total pages', type: 'number' }, { key: 'publisher', label: 'Publisher' }, { key: 'isbn', label: 'ISBN' }, { key: 'edition', label: 'Edition' }, { key: 'language', label: 'Language' }, { key: 'genres', label: 'Genres', placeholder: 'Comma-separated' }],
  series: [{ key: 'totalSeasons', label: 'Total seasons', type: 'number' }, { key: 'totalEpisodes', label: 'Total episodes', type: 'number' }, { key: 'network', label: 'Network / platform' }, { key: 'showStatus', label: 'Release status' }, { key: 'officialSite', label: 'Official site' }],
  anime: [{ key: 'studio', label: 'Studio' }, { key: 'animeType', label: 'Type' }, { key: 'totalEpisodes', label: 'Total episodes', type: 'number' }, { key: 'sourceMaterial', label: 'Source material' }, { key: 'airingStatus', label: 'Airing status' }],
  games: [{ key: 'platform', label: 'Platform availability' }, { key: 'genres', label: 'Genres', placeholder: 'Comma-separated' }],
}
const schemas = { movies: MovieDetailsSchema, books: BookDetailsSchema, series: SeriesDetailsSchema, anime: AnimeDetailsSchema, games: GameDetailsSchema }
const convexGameDetailsSchema = GameDetailsSchema.extend({ platform: GameDetailsSchema.shape.platform.nullable() })
// Only metadata accepted by replacement routes; joined progress and personal game fields stay out.
function initialValue(key: string, value: unknown): string {
  if (key === 'genres' && typeof value === 'string') {
    try { const parsed: unknown = JSON.parse(value); if (Array.isArray(parsed)) return parsed.join(', ') } catch { /* Preserve non-JSON values for correction. */ }
  }
  return Array.isArray(value) ? value.join(', ') : value == null ? '' : String(value)
}
const extraKeys: Record<Category, string[]> = { movies: ['imdbRating'], books: [], series: ['tvmazeRating'], anime: [], games: [] }
export interface AddDetailsModalProps {
  itemId: string
  itemTitle: string
  itemYear?: number | null
  category: Category
  focusField?: 'totalPages'
  existingDetails?: Record<string, unknown>
  itemTags: string[]
  coverImage: string | null
  onChangeCover: () => void
  onClose: () => void
  onSave: (details: Record<string, unknown>) => void
  onItemSave: (item: { title: string; tags: string[]; year?: number | null }) => void
  onDelete: () => Promise<void>
}

type ReferenceSaveInput = { itemId: string; category: Category; details: Record<string, unknown> }
type ItemSaveInput = { id: string; title: string; tags: string[]; year?: number | null }

type SaveOperations =
  | { saveReferences: (input: ReferenceSaveInput) => Promise<unknown>; updateItem: (input: ItemSaveInput) => Promise<unknown>; saveTogether?: never }
  | { saveTogether: (input: ItemSaveInput & { details: Record<string, unknown> }) => Promise<unknown>; saveReferences?: never; updateItem?: never }

export function AddDetailsModal({ itemId, itemTitle, itemYear, category, focusField, existingDetails = {}, itemTags, coverImage, onChangeCover, onClose, onSave, onItemSave, onDelete, saveReferences, updateItem, saveTogether }: AddDetailsModalProps & SaveOperations) {
  const descriptionKey = category === 'movies' ? 'plot' : 'description'
  const fields = category === 'movies' && saveTogether ? fieldsByCategory.movies.filter(field => field.key !== 'year') : fieldsByCategory[category]
  const [title, setTitle] = React.useState(itemTitle)
  const [year, setYear] = React.useState(itemYear == null ? '' : String(itemYear))
  const [values, setValues] = React.useState<Record<string, string>>(() => Object.fromEntries([...fields.map(f => f.key), descriptionKey].map(key => [key, initialValue(key, existingDetails[key])])))
  const initialValues = React.useRef(values)
  const [baseline, setBaseline] = React.useState(() => ({ title: itemTitle, year: itemYear == null ? '' : String(itemYear), values: JSON.stringify(values) }))
  const [saving, setSaving] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [decision, setDecision] = React.useState<'remove' | 'discard' | null>(null)
  const [destination, setDestination] = React.useState<'close' | 'artwork'>('close')
  const [error, setError] = React.useState<string | null>(null)
  const [expanded, setExpanded] = React.useState(false)
  const dirty = title !== baseline.title || year !== baseline.year || JSON.stringify(values) !== baseline.values
  const busy = saving || deleting
  const decisionCancelRef = React.useRef<HTMLButtonElement>(null)
  const removeRef = React.useRef<HTMLButtonElement>(null)
  const focusFieldRef = React.useRef<HTMLInputElement>(null)
  const opener = React.useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  React.useEffect(() => { if (decision) decisionCancelRef.current?.focus() }, [decision])
  React.useEffect(() => { if (focusField) setExpanded(true) }, [focusField])
  React.useEffect(() => { if (expanded && focusField) focusFieldRef.current?.focus() }, [expanded, focusField])

  function requestExit(target: 'close' | 'artwork') {
    if (busy) return
    if (decision === 'remove') { setDecision(null); setError(null); requestAnimationFrame(() => removeRef.current?.focus()); return }
    if (decision === 'discard') { setDecision(null); return }
    if (dirty) { setDestination(target); setDecision('discard'); return }
    target === 'artwork' ? onChangeCover() : onClose()
  }
  async function handleSave() {
    if (!title.trim() || title.trim().length > 500) { setError('Title is required and must be 500 characters or fewer.'); return }
    if (itemYear !== undefined && year && (!/^\d{4}$/.test(year) || Number(year) < 1800 || Number(year) > 2100)) { setError('Year must be between 1800 and 2100.'); return }
    const detailsChanged = JSON.stringify(values) !== baseline.values
    const gamePatch = category === 'games' && !!saveTogether
    const body: Record<string, unknown> = {}
    for (const key of extraKeys[category]) if (existingDetails[key] != null) body[key] = existingDetails[key]
    for (const field of fields) {
      const raw = values[field.key]
      if (gamePatch && raw === initialValues.current[field.key]) continue
      if ((field.key === 'year' || field.key === 'publishedYear') && raw && (!/^\d{4}$/.test(raw) || Number(raw) < (field.key === 'year' ? 1800 : 1000) || Number(raw) > 2100)) { setExpanded(true); setError(`${field.label} is outside the supported range.`); return }
      if (field.type === 'number' && raw && (!/^\d+$/.test(raw) || Number(raw) <= 0)) { setExpanded(true); setError(`${field.label} must be a positive whole number.`); return }
      if (field.key === 'officialSite' && raw) { try { new URL(raw) } catch { setExpanded(true); setError('Official site must be a valid URL.'); return } }
      if (category === 'books' && field.type === 'number' && !raw && existingDetails[field.key] != null) { setExpanded(true); setError(`${field.label} cannot be cleared by this editor.`); return }
      if (raw !== '') body[field.key] = field.type === 'number' ? Number(raw) : field.key === 'genres' ? raw.split(',').map(v => v.trim()).filter(Boolean) : raw
      else if (field.key === 'genres' && initialValue(field.key, existingDetails[field.key]) !== '') body[field.key] = []
      else if (field.key !== 'genres' && (category === 'movies' || category === 'anime') && existingDetails[field.key] != null) body[field.key] = null
      else if ((category === 'games' || category === 'books') && field.type !== 'number' && existingDetails[field.key] != null) body[field.key] = category === 'games' ? null : ''
    }
    if (gamePatch) {
      if (values.description !== initialValues.current.description) body.description = values.description || null
    } else if (values[descriptionKey] !== '') body[descriptionKey] = values[descriptionKey]
    else if ((category === 'movies' || category === 'anime') && existingDetails[descriptionKey] != null) body[descriptionKey] = null
    else if (category === 'games' && existingDetails.description != null) body.description = null
    else if (category === 'books' && existingDetails.description != null) body.description = ''
    const parsed = (gamePatch ? convexGameDetailsSchema : schemas[category]).safeParse(body)
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Check the details and try again.'); return }
    const details = parsed.data as Record<string, unknown>
    setSaving(true); setError(null)
    let itemCommitted = false
    try {
      const itemChange = title.trim() !== baseline.title || (itemYear !== undefined && year !== baseline.year)
      const item = { title: title.trim(), tags: itemTags, ...(itemYear !== undefined && year !== baseline.year ? { year: year ? Number(year) : null } : {}) }
      if (saveTogether) {
        if (itemChange || detailsChanged) await saveTogether({ id: itemId, ...item, details })
        onClose()
        return
      }
      if (itemChange) {
        await updateItem({ id: itemId, ...item })
        itemCommitted = true
        onItemSave(item)
        setBaseline(prev => ({ ...prev, title: item.title, year }))
      }
      if (category !== 'anime' || detailsChanged) {
        await saveReferences({ itemId, category, details })
        onSave(details)
      }
      onClose()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Please try again.'
      setError(itemCommitted ? `Title and year changes were saved, but other details were not saved: ${message} Retry to save the remaining details.` : `Could not save details: ${message} Retry to try again.`)
    } finally { setSaving(false) }
  }
  async function handleDelete() {
    setDeleting(true); setError(null)
    try { await onDelete(); onClose() } catch (cause) { setError(`Could not remove item: ${cause instanceof Error ? cause.message : 'Please try again.'}`) } finally { setDeleting(false) }
  }
  function fieldControl(field: Field) {
    return <div className="saga-drawer-field" key={field.key}>
      <label htmlFor={`edit-details-${field.key}`}>{field.label}</label>
      <Input ref={field.key === focusField ? focusFieldRef : undefined} id={`edit-details-${field.key}`} type={field.type || 'text'} value={values[field.key]} placeholder={field.placeholder} onChange={e => setValues(v => ({ ...v, [field.key]: e.target.value }))} />
    </div>
  }
  return <Dialog open onOpenChange={open => { if (!open) requestExit('close') }}>
    <DialogContent variant="drawer" aria-labelledby="edit-details-title" aria-describedby={undefined} showCloseButton={false} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground"
      onCloseAutoFocus={e => { if (opener.current?.isConnected) { e.preventDefault(); opener.current.focus() } }} onEscapeKeyDown={e => { e.preventDefault(); requestExit('close') }} onPointerDownOutside={e => { e.preventDefault(); requestExit('close') }}>
      <header className="saga-drawer-head"><h2 id="edit-details-title">Edit details</h2><button type="button" aria-label="Close edit details" disabled={busy} onClick={() => requestExit('close')}><X size={18} /></button></header>
      <fieldset className="saga-drawer-body" disabled={busy}>
        <div className="saga-drawer-art">{coverImage ? <img src={coverImage} alt="" /> : <span><ImageIcon size={24} /></span>}<button type="button" disabled={busy} onClick={() => requestExit('artwork')}>Change artwork</button></div>
        <div className="saga-drawer-field"><label htmlFor="edit-item-title">Title</label><Input id="edit-item-title" value={title} onChange={e => setTitle(e.target.value)} /></div>
        <div className="saga-drawer-field"><label htmlFor="edit-item-year">Year</label><Input id="edit-item-year" type="number" value={year} disabled={itemYear === undefined} onChange={e => setYear(e.target.value)} />{itemYear === undefined && <small>Year is unavailable in this editor.</small>}</div>
        <div className="saga-drawer-field"><label htmlFor="edit-item-description">Description</label><textarea id="edit-item-description" rows={4} value={values[descriptionKey]} onChange={e => setValues(v => ({ ...v, [descriptionKey]: e.target.value }))} /></div>
        {fields.length > 0 && <div className="saga-drawer-other"><button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Other details <span aria-hidden="true">{expanded ? '−' : '+'}</span></button>{expanded && <div>{fields.map(fieldControl)}</div>}</div>}
      </fieldset>
      <footer className="saga-drawer-footer">
        {decision === 'remove' ? <><p>Remove “{itemTitle}” permanently? Its notes, tracking and history will also be deleted. This cannot be undone.</p>{error && <p role="alert">{error}</p>}<div className="saga-drawer-actions"><button ref={decisionCancelRef} type="button" disabled={busy} onClick={() => { setDecision(null); setError(null); requestAnimationFrame(() => removeRef.current?.focus()) }}>Cancel</button><button className="saga-drawer-danger" type="button" disabled={busy} onClick={handleDelete}>{deleting ? 'Removing…' : error ? 'Retry remove' : 'Remove'}</button></div></> : decision === 'discard' ? <><p>Discard unsaved metadata changes? Artwork and changes already saved will remain.</p><div className="saga-drawer-actions"><button ref={decisionCancelRef} type="button" onClick={() => setDecision(null)}>Keep editing</button><button type="button" onClick={() => destination === 'artwork' ? onChangeCover() : onClose()}>Discard changes</button></div></> : <>{error && <p role="alert">{error}</p>}<div className="saga-drawer-actions"><button ref={removeRef} className="saga-drawer-remove" type="button" disabled={busy} onClick={() => { setError(null); setDecision('remove') }}>Remove</button><button type="button" disabled={busy} onClick={() => requestExit('close')}>Cancel</button><button className="saga-drawer-save" type="button" disabled={busy} onClick={handleSave}>{saving ? 'Saving…' : error ? 'Retry save' : 'Save changes'}</button></div></>}
      </footer>
    </DialogContent>
  </Dialog>
}
