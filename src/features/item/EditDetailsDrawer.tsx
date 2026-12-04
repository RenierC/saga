import { useState } from 'react'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@convex/_generated/api'
import { Drawer, DrawerField } from '@/components/saga/Drawer'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { categoryOf } from '@/lib/categories'

type Item = NonNullable<FunctionReturnType<typeof api.items.get>>

/** Metadata only: title, year, description, genres and the category's own fields. Tracking lives on the page. */
export function EditDetailsDrawer({
  item,
  onChangeCover,
  onRemoved,
  onClose,
}: {
  item: Item
  onChangeCover: () => void
  onRemoved: () => void
  onClose: () => void
}) {
  const editDetails = useMutation(api.items.editDetails)
  const remove = useMutation(api.items.remove)
  const fields = categoryOf(item.category).fields
  const stored = item.details as Record<string, unknown>
  const [title, setTitle] = useState(item.title)
  const [year, setYear] = useState(item.year === null ? '' : String(item.year))
  const [description, setDescription] = useState(item.description ?? '')
  const [genres, setGenres] = useState(item.genres.join(', '))
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((field) => [field.key, stored[field.key] === undefined ? '' : String(stored[field.key])]),
    ),
  )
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
        if (!Number.isFinite(value) || value < 0) {
          setError(`${field.label} must be a number of zero or more.`)
          return
        }
        details[field.key] = value
      } else details[field.key] = raw
    }
    const parsedYear = year.trim() ? Number(year) : null
    if (parsedYear !== null && !Number.isInteger(parsedYear)) {
      setError('Year must be a whole number.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await editDetails({
        id: item._id,
        title,
        year: parsedYear,
        description: description.trim() || null,
        genres: genres.split(','),
        details: details as never,
      })
      onClose()
    } catch (cause) {
      setError(
        cause instanceof Error && !cause.message.includes('[CONVEX')
          ? cause.message
          : 'Check the fields and try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  const footer = confirmRemove ? (
    <>
      <span className="mr-auto text-sm">Remove this item and its history?</span>
      <Button
        type="button"
        variant="destructive"
        disabled={busy}
        onClick={() =>
          void remove({ id: item._id }).then(onRemoved, () => setError('Could not remove this item. Try again.'))
        }
      >
        Remove
      </Button>
      <Button type="button" variant="secondary" onClick={() => setConfirmRemove(false)}>
        Keep
      </Button>
    </>
  ) : (
    <>
      <Button
        type="button"
        variant="secondary"
        className="mr-auto"
        disabled={busy}
        onClick={() => setConfirmRemove(true)}
      >
        Delete
      </Button>
      <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
        Cancel
      </Button>
      <Button type="button" disabled={busy} onClick={() => void save()}>
        Save
      </Button>
    </>
  )
  return (
    <Drawer title="Edit details" onClose={onClose} busy={busy} footer={footer}>
      <DrawerField id="edit-title" label="Title">
        <Input id="edit-title" value={title} onChange={(event) => setTitle(event.target.value)} />
      </DrawerField>
      <DrawerField id="edit-year" label="Year">
        <Input id="edit-year" inputMode="numeric" value={year} onChange={(event) => setYear(event.target.value)} />
      </DrawerField>
      {fields.map((field) => (
        <DrawerField key={field.key} id={`edit-${field.key}`} label={field.label}>
          <Input
            id={`edit-${field.key}`}
            inputMode={field.number ? 'numeric' : undefined}
            value={values[field.key] ?? ''}
            onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
          />
        </DrawerField>
      ))}
      <DrawerField id="edit-genres" label="Genres">
        <Input
          id="edit-genres"
          placeholder="Comma-separated"
          value={genres}
          onChange={(event) => setGenres(event.target.value)}
        />
      </DrawerField>
      <DrawerField id="edit-description" label="Description">
        <Textarea
          id="edit-description"
          className="min-h-24"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </DrawerField>
      <Button type="button" variant="secondary" disabled={busy} onClick={onChangeCover}>
        Change artwork
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </Drawer>
  )
}
