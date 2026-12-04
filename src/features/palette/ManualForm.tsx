import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Select } from 'radix-ui'
import type { CategoryKey } from '@/lib/categories'
import { STATUSES, statusWord, type Status } from '@/lib/status'
import { CategoryChips } from './CategoryChips'
import type { ManualDraft } from './usePaletteData'

/** Checks a draft and returns the problem to show, if any. */
function draftProblem(draft: ManualDraft): string | null {
  if (!draft.title.trim()) return 'Title is required'
  if (draft.year !== null && (!Number.isInteger(draft.year) || draft.year < 1800 || draft.year > 2100))
    return 'Enter a year between 1800 and 2100'
  if (draft.coverUrl) {
    if (draft.coverUrl.length > 2000) return 'Artwork URL is too long'
    let url: URL
    try {
      url = new URL(draft.coverUrl)
    } catch {
      return 'Enter a valid HTTPS cover URL.'
    }
    if (url.protocol !== 'https:' || url.username || url.password)
      return 'Cover URL must use HTTPS without credentials.'
  }
  return null
}

/** Manual entry: always works without a provider. Ctrl/⌘+Enter in the notes submits. */
export function ManualForm({
  categories,
  initialCategory,
  initialTitle,
  onCategoryChange,
  onSubmit,
  onCancel,
  onEscape,
}: {
  categories: CategoryKey[]
  initialCategory: CategoryKey
  initialTitle: string
  onCategoryChange: (category: CategoryKey) => void
  onSubmit: (draft: ManualDraft) => Promise<void>
  onCancel: () => void
  onEscape: () => void
}) {
  const [picked, setPicked] = useState(initialCategory)
  const category = categories.includes(picked) ? picked : categories[0]
  const [title, setTitle] = useState(initialTitle)
  const [year, setYear] = useState('')
  const [status, setStatus] = useState<Status>('queued')
  const [note, setNote] = useState('')
  const [cover, setCover] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault()
    if (busy) return
    const draft: ManualDraft = {
      category,
      title: title.trim(),
      year: year.trim() ? Number(year) : null,
      status,
      note,
      coverUrl: cover.trim() || null,
    }
    const problem = draftProblem(draft)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit(draft)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add item')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="add-form add-form-manual"
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLTextAreaElement && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          event.stopPropagation()
          void submit()
        }
      }}
    >
      <CategoryChips
        mode="manual"
        categories={categories}
        value={[category]}
        disabled={busy}
        onChange={([next]) => {
          if (next) {
            setPicked(next)
            onCategoryChange(next)
          }
        }}
      />
      <div className="manual-form-layout">
        <div className="manual-form-fields">
          <div className="add-field">
            <label htmlFor="manual-title">
              Title <span aria-hidden="true">*</span>
            </label>
            <input
              id="manual-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              autoFocus
              required
              disabled={busy}
            />
          </div>
          <div className="manual-metadata-row">
            <div className="add-field">
              <label htmlFor="manual-year">
                Year <span>(optional)</span>
              </label>
              <input
                className="manual-year-input"
                id="manual-year"
                type="number"
                min="1800"
                max="2100"
                value={year}
                onChange={(event) => setYear(event.target.value)}
                disabled={busy}
              />
            </div>
            <div className="add-field">
              <label id="manual-status-label">Status</label>
              <Select.Root value={status} onValueChange={(value) => setStatus(value as Status)} disabled={busy}>
                <Select.Trigger
                  id="manual-status"
                  className="manual-status-trigger"
                  aria-labelledby="manual-status-label"
                >
                  <Select.Value />
                  <Select.Icon aria-hidden="true">
                    <ChevronDown size={14} />
                  </Select.Icon>
                </Select.Trigger>
                <Select.Portal>
                  <Select.Content
                    className="manual-status-content"
                    position="popper"
                    sideOffset={4}
                    onKeyDown={(event) => event.stopPropagation()}
                    onEscapeKeyDown={(event) => {
                      event.preventDefault()
                      onEscape()
                    }}
                  >
                    <Select.Viewport>
                      {STATUSES.map((value) => (
                        <Select.Item className="manual-status-item" value={value} key={value}>
                          <Select.ItemText>{statusWord(value, category)}</Select.ItemText>
                        </Select.Item>
                      ))}
                    </Select.Viewport>
                  </Select.Content>
                </Select.Portal>
              </Select.Root>
            </div>
          </div>
          <div className="manual-notes-field">
            <label htmlFor="manual-notes">
              Notes <span>(optional)</span>
            </label>
            <textarea
              id="manual-notes"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Anything you'd like to remember…"
              disabled={busy}
            />
          </div>
        </div>
        <div className="add-field manual-cover-field">
          <label htmlFor="manual-cover">
            Cover URL <span>(optional)</span>
          </label>
          <input
            id="manual-cover"
            type="url"
            placeholder="https://…"
            value={cover}
            disabled={busy}
            onChange={(event) => setCover(event.target.value)}
          />
          {cover && (
            <img
              className="manual-cover-preview"
              src={cover}
              alt="Cover preview"
              onError={(event) => {
                event.currentTarget.style.display = 'none'
              }}
              onLoad={(event) => {
                event.currentTarget.style.display = ''
              }}
            />
          )}
        </div>
      </div>
      {error && (
        <p className="add-form-error" role="alert">
          {error}
        </p>
      )}
      <div className="add-footer">
        <button type="submit" className="add-submit" disabled={busy || !title.trim()}>
          {busy ? 'Adding…' : 'Add to library'}
        </button>
        <button type="button" className="add-cancel" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}
