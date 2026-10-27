import * as React from "react"
import { ImageIcon, X, Trash2 } from "lucide-react"
import { toast } from 'sonner'
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { TagEditor } from "@/components/TagEditor"
import { getCategoryLabel } from "@/lib/categories"
import { useConfirm } from "@/components/ConfirmDialog"
import {
  AnimeDetailsSchema,
  BookDetailsSchema,
  GameDetailsSchema,
  MovieDetailsSchema,
  SeriesDetailsSchema,
  type Category,
} from "@saga/shared/types"
import { useSaveDetails, useUpdateItem } from "@/lib/queryhooks"

const MOVIE_FIELDS = [
  { key: "year", label: "Year", placeholder: "1999", type: "number" },
  { key: "director", label: "Director", placeholder: "The Wachowskis" },
  { key: "runtime", label: "Runtime (min)", placeholder: "136", type: "number" },
  { key: "plot", label: "Plot", placeholder: "A brief synopsis..." },
  { key: "genres", label: "Genres", placeholder: "sci-fi, action, thriller (comma-separated)" },
] as const

const BOOK_FIELDS = [
  { key: "author", label: "Author", placeholder: "Andy Weir" },
  { key: "totalPages", label: "Total Pages", placeholder: "500", type: "number" },
  { key: "totalChapters", label: "Total Chapters", placeholder: "—", type: "number" },
  { key: "publisher", label: "Publisher", placeholder: "Random House" },
  { key: "publishedYear", label: "Published Year", placeholder: "2021", type: "number" },
  { key: "isbn", label: "ISBN", placeholder: "978-0593135204" },
  { key: "description", label: "Description", placeholder: "A brief description of the book..." },
] as const

const SERIES_FIELDS = [
  { key: "totalSeasons", label: "Total Seasons", placeholder: "1", type: "number" },
  { key: "totalEpisodes", label: "Total Episodes", placeholder: "10", type: "number" },
  { key: "network", label: "Network / Platform", placeholder: "Apple TV+" },
  { key: "showStatus", label: "Status", placeholder: "Ongoing / Ended" },
  { key: "officialSite", label: "Official Site", placeholder: "https://..." },
  { key: "description", label: "Description", placeholder: "A brief description of the series..." },
] as const

const ANIME_FIELDS = [
  { key: "studio", label: "Studio", placeholder: "MAPPA" },
  { key: "animeType", label: "Type", placeholder: "TV, Movie, OVA..." },
  { key: "totalEpisodes", label: "Total Episodes", placeholder: "12", type: "number" },
  { key: "sourceMaterial", label: "Source Material", placeholder: "Manga / Light Novel / Original..." },
  { key: "airingStatus", label: "Airing Status", placeholder: "Airing / Finished / Upcoming" },
  { key: "description", label: "Description", placeholder: "A brief description of the anime..." },
] as const

const GAME_FIELDS = [
  { key: "platform", label: "Platform", placeholder: "Steam, PC emulator, Steam Deck..." },
  { key: "playtime", label: "Playtime (hours)", placeholder: "42", type: "number" },
] as const

interface DetailField {
  key: string
  label: string
  placeholder: string
  type?: string
}

const FIELD_MAP: Record<Category, readonly DetailField[]> = {
  movies: MOVIE_FIELDS,
  books: BOOK_FIELDS,
  series: SERIES_FIELDS,
  anime: ANIME_FIELDS,
  games: GAME_FIELDS,
}

interface AddDetailsModalProps {
  itemId: string
  itemTitle: string
  category: Category
  existingDetails?: Record<string, unknown>
  itemTags: string[]
  coverImage: string | null
  onChangeCover: () => void
  onClose: () => void
  onSave: (details: Record<string, unknown>) => void
  onItemSave: (item: { title: string; tags: string[] }) => void
  onDelete: () => Promise<void>
}

export function AddDetailsModal({ itemId, itemTitle, category, existingDetails = {}, itemTags, coverImage, onChangeCover, onClose, onSave, onItemSave, onDelete }: AddDetailsModalProps) {
  const { confirm } = useConfirm()
  const saveDetails = useSaveDetails()
  const updateItem = useUpdateItem()
  const fields = FIELD_MAP[category] || []
  const [values, setValues] = React.useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    fields.forEach(f => { init[f.key] = existingDetails[f.key] != null ? String(existingDetails[f.key]) : "" })
    return init
  })
  const [saving, setSaving] = React.useState(false)
  const [title, setTitle] = React.useState(itemTitle)
  const [tags, setTags] = React.useState(itemTags)
  const [error, setError] = React.useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [deleting, setDeleting] = React.useState(false)

  function validateField(key: string, value: string): string | null {
    if (!value.trim()) return null
    const year = new Date().getFullYear()
    switch (key) {
      case 'year':
      case 'publishedYear': {
        const n = parseInt(value)
        if (isNaN(n) || String(n).length !== 4) return 'Must be a 4-digit year'
        if (n < 1800 || n > year) return `Must be 1800–${year}`
        return null
      }
      case 'runtime':
      case 'totalPages':
      case 'totalEpisodes':
      case 'totalSeasons': {
        const n = parseInt(value)
        if (isNaN(n) || n < 0) return 'Must be a positive number'
        return null
      }
      case 'playtime': {
        const n = Number(value)
        if (!Number.isInteger(n) || n < 0) return 'Must be a non-negative whole number'
        return null
      }
      case 'isbn': {
        const cleaned = value.replace(/[-\s]/g, '')
        if (!/^(978|979)\d{10}$/.test(cleaned) && !/^\d{9}[\dX]$/.test(cleaned)) return 'Invalid ISBN format'
        return null
      }
      case 'officialSite': {
        try { new URL(value); return null } catch { return 'Must be a valid URL' }
      }
      default: return null
    }
  }

  const handleFieldChange = (key: string, value: string) => {
    setValues(v => ({ ...v, [key]: value }))
    const err = validateField(key, value)
    setFieldErrors(prev => err ? { ...prev, [key]: err } : { ...prev, [key]: '' })
  }

  const handleFieldBlur = (key: string, value: string) => {
    const err = validateField(key, value)
    setFieldErrors(prev => err ? { ...prev, [key]: err } : { ...prev, [key]: '' })
  }

  const handleSave = async () => {
    if (!title.trim()) {
      setError('Title is required')
      return
    }
    // Validate all fields first
    const allErrors: Record<string, string> = {}
    let hasErrors = false
    fields.forEach(f => {
      const err = validateField(f.key, values[f.key] || '')
      if (err) { allErrors[f.key] = err; hasErrors = true }
    })
    if (hasErrors) { setFieldErrors(allErrors); return }

    setSaving(true)
    setError(null)
    const body: Record<string, unknown> = {}
    fields.forEach(f => {
      const raw = values[f.key]
      if (!raw.trim()) return
      body[f.key] = f.type === "number" ? parseInt(raw) || 0 : raw
    })
    try {
      await updateItem.mutateAsync({ id: itemId, title: title.trim(), tags })

      let savedDetails: Record<string, unknown>
      switch (category) {
        case 'movies': {
          const details = MovieDetailsSchema.parse({
            ...body,
            genres: typeof body.genres === 'string'
              ? body.genres.split(',').map(genre => genre.trim()).filter(Boolean)
              : [],
          })
          await saveDetails.mutateAsync({ itemId, category, details })
          savedDetails = details
          break
        }
        case 'books': {
          const details = BookDetailsSchema.parse(body)
          await saveDetails.mutateAsync({ itemId, category, details })
          savedDetails = details
          break
        }
        case 'series': {
          const details = SeriesDetailsSchema.parse(body)
          await saveDetails.mutateAsync({ itemId, category, details })
          savedDetails = details
          break
        }
        case 'anime': {
          const details = AnimeDetailsSchema.parse(body)
          await saveDetails.mutateAsync({ itemId, category, details })
          savedDetails = details
          break
        }
        case 'games': {
          const details = GameDetailsSchema.parse(body)
          await saveDetails.mutateAsync({ itemId, category, details })
          savedDetails = details
          break
        }
      }
      onSave(savedDetails)
      onItemSave({ title: title.trim(), tags })
      onClose()
      toast.success('Details saved')
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Could not save details'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent
        variant="drawer"
        aria-labelledby="edit-details-title"
        aria-describedby="edit-details-description"
        onPointerDownOutside={event => {
          if (deleting) event.preventDefault()
        }}
        className="cmd-edit-details-drawer gap-0 overflow-hidden bg-sidebar p-0 text-foreground"
        showCloseButton={false}
      >
        <div className="cmd-edit-details-head">
          <div>
            <h2 id="edit-details-title" className="m-0 text-base font-semibold">Edit details <span className="font-normal text-muted-foreground">· {itemTitle}</span></h2>
            <p id="edit-details-description" className="m-0 mt-0.5 text-xs text-muted-foreground">{getCategoryLabel(category)} metadata only</p>
          </div>
          <button aria-label="Close edit details" onClick={onClose} className="border-none bg-transparent text-muted-foreground cursor-pointer p-1 hover:text-foreground transition-colors">
            <X size={18} />
          </button>
        </div>
        <div className="cmd-edit-details-body">
          <div className="grid gap-2 sm:grid-cols-[120px_1fr] sm:gap-3 items-center">
            <label htmlFor="edit-item-title" className="text-xs font-medium text-muted-foreground">Title</label>
            <Input
              id="edit-item-title"
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder="Title"
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-[120px_1fr] sm:gap-3 items-center">
            <span className="text-xs font-medium text-muted-foreground">Cover art</span>
            <button
              type="button"
              onClick={onChangeCover}
              className="flex items-center gap-3 rounded-lg border border-border bg-background p-2 text-left transition-colors hover:bg-secondary"
            >
              {coverImage ? (
                <img src={coverImage} alt="" className="h-16 w-11 rounded object-cover" />
              ) : (
                <span className="flex h-16 w-11 items-center justify-center rounded bg-secondary text-muted-foreground">
                  <ImageIcon size={18} />
                </span>
              )}
              <span className="text-xs font-medium text-foreground">Change cover</span>
            </button>
          </div>

          {fields.map(f => (
            <div key={f.key} className="grid gap-2 sm:grid-cols-[120px_1fr] sm:gap-3 items-start">
              <label className="text-xs font-medium text-muted-foreground pt-2">{f.label}</label>
              <div>
                {f.key === "plot" || f.key === "description" ? (
                  <textarea
                    value={values[f.key] || ""}
                    onChange={e => handleFieldChange(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    rows={3}
                    className="flex w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y min-h-[72px] placeholder:text-foreground/45 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                ) : (
                  <Input
                    type={f.type || "text"}
                    value={values[f.key] || ""}
                    onChange={e => handleFieldChange(f.key, e.target.value)}
                    onBlur={e => handleFieldBlur(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    className={fieldErrors[f.key] ? 'border-destructive focus-visible:ring-destructive placeholder:text-foreground/45' : 'placeholder:text-foreground/45'}
                  />
                )}
                {fieldErrors[f.key] && (
                  <p className="text-destructive text-xs mt-1">{fieldErrors[f.key]}</p>
                )}
              </div>
            </div>
          ))}

          <div className="grid gap-2 sm:grid-cols-[120px_1fr] sm:gap-3 items-start">
            <span className="pt-2 text-xs font-medium text-muted-foreground">Tags</span>
            <TagEditor tags={tags} onChange={setTags} />
          </div>
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>
        <div className="cmd-edit-details-footer">
          <span className="mr-auto hidden text-[11px] text-muted-foreground md:inline">Personal tracking and notes stay inline.</span>
          <button
            type="button"
            disabled={deleting}
            onClick={async () => {
              if (deleting) return
              setDeleting(true)
              const ok = await confirm({ title: 'Delete item', description: `Delete "${itemTitle}"? This cannot be undone.`, confirmationLabel: 'Delete item' })
              if (!ok) {
                setDeleting(false)
                return
              }
              try {
                await onDelete()
                onClose()
              } catch {
                // The parent surfaces the mutation error; keep this drawer actionable.
              } finally {
                setDeleting(false)
              }
            }}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-destructive transition-colors hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-50"
          >
            <Trash2 size={14} />{deleting ? "Deleting..." : "Delete"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-md border border-primary bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
