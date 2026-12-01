import { useState } from 'react'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { categoryOf, type CategoryKey } from '@/lib/categories'
import { timesLabel } from '@/lib/format'
import './progress.css'

/** How many times the item was finished, with "Log …" and a way to correct the total. */
export function CompletionCount({ id, category, count }: { id: Id<'items'>; category: CategoryKey; count: number }) {
  const logCompletion = useMutation(api.progress.logCompletion)
  const setCompletions = useMutation(api.progress.setCompletions)
  const copy = categoryOf(category).completion
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    const value = Number(draft)
    if (!draft.trim() || !Number.isSafeInteger(value) || value < 0) {
      setError('Enter a whole number of zero or more.')
      return
    }
    setBusy(true)
    try {
      await setCompletions({ id, count: value })
      setEditing(false)
      setError('')
    } catch {
      setError('Could not save total. Retry.')
    } finally {
      setBusy(false)
    }
  }
  const log = async () => {
    setBusy(true)
    try {
      await logCompletion({ id })
    } catch {
      toast.error('Could not log that')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="completion" aria-label="Total times">
      <button
        type="button"
        className="completion-value"
        aria-label="Correct completion count"
        disabled={editing}
        onClick={() => {
          setDraft(String(count))
          setError('')
          setEditing(true)
        }}
      >
        {count === 0 ? copy.none : timesLabel(copy.done, count)}
      </button>
      <button type="button" className="completion-log" disabled={busy} onClick={() => void log()}>
        <span aria-hidden="true">+</span> {copy.log}
      </button>
      {editing && (
        <form
          className="completion-editor"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) void submit()
          }}
        >
          <label className="sr-only" htmlFor="completion-count">
            Total
          </label>
          <input
            id="completion-count"
            type="number"
            min="0"
            step="1"
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            aria-invalid={Boolean(error)}
          />
          <button type="submit" disabled={busy}>
            Save
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setEditing(false)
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
