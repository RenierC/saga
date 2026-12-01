import { useState } from 'react'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { api } from '../../../../../convex/_generated/api'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { DETAIL_FIELDS } from '@/lib/categories'

type Item = NonNullable<FunctionReturnType<typeof api.items.get>>

/** Metadata only: title, year, description, genres and the category's own fields. Tracking lives on the page. */
export function EditDetailsDrawer({ item, onChangeCover, onRemoved, onClose }: { item: Item; onChangeCover: () => void; onRemoved: () => void; onClose: () => void }) {
  const editDetails = useMutation(api.items.editDetails)
  const remove = useMutation(api.items.remove)
  const fields = DETAIL_FIELDS[item.category]
  const stored = item.details as Record<string, unknown>
  const [title, setTitle] = useState(item.title)
  const [year, setYear] = useState(item.year === null ? '' : String(item.year))
  const [description, setDescription] = useState(item.description ?? '')
  const [genres, setGenres] = useState(item.genres.join(', '))
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(field => [field.key, stored[field.key] === undefined ? '' : String(stored[field.key])])))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const save = async () => {
    const details: Record<string, string | number> = { category: item.category }
    for (const field of fields) {
      const raw = values[field.key]?.trim() ?? ''
      if (!raw) continue
      if (field.number) {
        const value = Number(raw)
        if (!Number.isFinite(value) || value < 0) { setError(`${field.label} must be a number of zero or more.`); return }
        details[field.key] = value
      } else details[field.key] = raw
    }
    const parsedYear = year.trim() ? Number(year) : null
    if (parsedYear !== null && !Number.isInteger(parsedYear)) { setError('Year must be a whole number.'); return }
    setBusy(true); setError('')
    try {
      await editDetails({ id: item._id, title, year: parsedYear, description: description.trim() || null, genres: genres.split(','), details: details as never })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error && !cause.message.includes('[CONVEX') ? cause.message : 'Check the fields and try again.')
    } finally { setBusy(false) }
  }
  const input = 'w-full rounded border border-border bg-background p-2'
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>Edit details</DialogTitle></header>
      <div className="saga-drawer-body">
        <div className="saga-drawer-field"><label htmlFor="edit-title">Title</label><input id="edit-title" className={input} value={title} onChange={event => setTitle(event.target.value)} /></div>
        <div className="saga-drawer-field"><label htmlFor="edit-year">Year</label><input id="edit-year" className={input} inputMode="numeric" value={year} onChange={event => setYear(event.target.value)} /></div>
        {fields.map(field => <div key={field.key} className="saga-drawer-field"><label htmlFor={`edit-${field.key}`}>{field.label}</label>
          <input id={`edit-${field.key}`} className={input} inputMode={field.number ? 'numeric' : undefined} value={values[field.key] ?? ''} onChange={event => setValues(current => ({ ...current, [field.key]: event.target.value }))} /></div>)}
        <div className="saga-drawer-field"><label htmlFor="edit-genres">Genres</label><input id="edit-genres" className={input} placeholder="Comma-separated" value={genres} onChange={event => setGenres(event.target.value)} /></div>
        <div className="saga-drawer-field"><label htmlFor="edit-description">Description</label><textarea id="edit-description" className={`${input} min-h-24`} value={description} onChange={event => setDescription(event.target.value)} /></div>
        <Button type="button" variant="outline" disabled={busy} onClick={onChangeCover}>Change artwork</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <footer className="saga-drawer-footer"><div className="saga-drawer-actions">
        {confirmRemove
          ? <><span className="text-sm">Remove this item and its history?</span><Button type="button" variant="destructive" disabled={busy} onClick={() => void remove({ id: item._id }).then(onRemoved)}>Remove</Button><Button type="button" variant="outline" onClick={() => setConfirmRemove(false)}>Keep</Button></>
          : <><Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmRemove(true)}>Delete</Button><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="button" disabled={busy} onClick={() => void save()}>Save</Button></>}
      </div></footer>
    </DialogContent>
  </Dialog>
}
