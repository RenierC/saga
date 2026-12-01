import { useState } from 'react'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import './progress.css'

/** Books: the current page, edited in place. */
export function PageProgress({ id, page, totalPages }: { id: Id<'items'>; page: number; totalPages?: number }) {
  const setPage = useMutation(api.progress.setPage)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const save = async () => {
    const next = Number(draft?.trim())
    if (!draft?.trim() || !Number.isSafeInteger(next) || next < 0) {
      setError('Enter a whole page number.')
      return
    }
    if (totalPages !== undefined && next > totalPages) {
      setError(`Page must be ${totalPages} or less.`)
      return
    }
    try {
      await setPage({ id, page: next })
      setDraft(null)
      setError('')
    } catch {
      toast.error('Could not save the page')
    }
  }
  return (
    <div className="page-progress-row">
      <span className="field-label">Page</span>
      {draft === null ? (
        <button
          className="page-progress-value"
          type="button"
          aria-label={`Edit current page, ${page}`}
          onClick={() => setDraft(String(page))}
        >
          {page}
          {totalPages === undefined ? '' : ` / ${totalPages}`} <span aria-hidden="true">✎</span>
        </button>
      ) : (
        <form
          className="page-progress-editor"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <label className="sr-only" htmlFor="book-page">
            Current page
          </label>
          <input
            id="book-page"
            autoFocus
            inputMode="numeric"
            value={draft}
            aria-invalid={Boolean(error)}
            onChange={(event) => {
              setDraft(event.target.value)
              setError('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setDraft(null)
                setError('')
              }
            }}
          />
          <span>{totalPages === undefined ? 'pages' : `/ ${totalPages}`}</span>
          <button type="submit">Save</button>
          <button
            type="button"
            onClick={() => {
              setDraft(null)
              setError('')
            }}
          >
            Cancel
          </button>
          {error && <span role="alert">{error}</span>}
        </form>
      )}
    </div>
  )
}
