import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function BookProgressPresentation({ itemId, page, totalPages, onSave, onEditTotalPages }: {
  itemId: string
  page: number | undefined
  totalPages: number | undefined
  onSave: (page: number, expectedPage: number | null) => Promise<unknown>
  onEditTotalPages?: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const valueRef = useRef<HTMLButtonElement>(null)
  const savingRef = useRef(false)
  const skipBlurSave = useRef(false)
  const activeItemId = useRef(itemId)
  const commitGeneration = useRef(0)
  const draftGeneration = useRef(0)
  const restoreValueFocus = useRef(false)
  const priorPage = useRef(page)
  const editingBase = useRef<number | null>(page ?? null)
  const [editing, setEditing] = useState(false)
  const [savedPage, setSavedPage] = useState<number | undefined>(page)
  const displayPage = savedPage ?? 0
  const [draft, setDraft] = useState(String(page ?? 0))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useLayoutEffect(() => {
    const itemChanged = activeItemId.current !== itemId
    const pageChanged = priorPage.current !== page
    if (itemChanged || pageChanged) {
      activeItemId.current = itemId
      priorPage.current = page
      if (itemChanged) {
        commitGeneration.current += 1
        savingRef.current = false
        setSaving(false)
        skipBlurSave.current = true
        draftGeneration.current += 1
      }
      setSavedPage(page)
      setError('')
      if (itemChanged) setEditing(false)
      if (!editing || itemChanged) setDraft(String(page ?? 0))
    }
  }, [page, itemId, editing])
  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    } else if (restoreValueFocus.current) {
      restoreValueFocus.current = false
      valueRef.current?.focus()
    }
  }, [editing])
  useLayoutEffect(() => () => { commitGeneration.current += 1 }, [])
  const cancel = () => {
    commitGeneration.current += 1
    savingRef.current = false
    setSaving(false)
    draftGeneration.current += 1
    setDraft(String(savedPage ?? 0)); setError(''); setEditing(false); skipBlurSave.current = true
    restoreValueFocus.current = true
  }
  const commit = async (source: 'explicit' | 'blur' = 'explicit') => {
    if (savingRef.current || skipBlurSave.current) { skipBlurSave.current = false; return }
    const next = Number(draft.trim())
    if (!/^\d+$/.test(draft.trim()) || !Number.isSafeInteger(next) || next < 0) {
      setError('Enter a whole page number.')
      return
    }
    if (totalPages !== undefined && next > totalPages) {
      setError(`Page must be ${totalPages} or less.`)
      return
    }
    // page ?? 0 is only a display/edit fallback. Preserve the legacy no-op for
    // an unchanged value, including an unknown saved page displayed as 0.
    if (next === displayPage) {
      setError('')
      setEditing(false)
      restoreValueFocus.current = source === 'explicit'
      return
    }
    savingRef.current = true
    const generation = ++commitGeneration.current
    const draftAtCommit = draftGeneration.current
    const targetItemId = itemId
    setSaving(true)
    setError('')
    try {
      await onSave(next, editingBase.current)
      if (activeItemId.current !== targetItemId || commitGeneration.current !== generation) return
      setSavedPage(next)
      if (draftGeneration.current === draftAtCommit) {
        setDraft(String(next))
        setEditing(false)
        restoreValueFocus.current = source === 'explicit'
      }
    } catch {
      if (activeItemId.current === targetItemId && commitGeneration.current === generation) setError('Could not save page. Draft retained; retry.')
    } finally {
      if (commitGeneration.current === generation) {
        savingRef.current = false
        setSaving(false)
      }
    }
  }
  return <div className="cmd-book-page-row">
    <span className="cmd-detail-field-label">Page</span>
    {editing ? <div className="cmd-book-page-editor">
      <label className="sr-only" htmlFor={`book-page-${itemId}`}>Current page</label>
      <input ref={inputRef} id={`book-page-${itemId}`} inputMode="numeric" value={draft}
        aria-invalid={Boolean(error)} aria-describedby={error ? `book-page-error-${itemId}` : undefined}
        onChange={event => { draftGeneration.current += 1; setDraft(event.target.value); setError('') }}
        onBlur={event => { if ((event.relatedTarget as HTMLElement | null)?.closest('.cmd-book-page-editor')) return; void commit('blur') }}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void commit('explicit') } if (event.key === 'Escape') { event.preventDefault(); cancel() } }} />
      <span>{totalPages === undefined ? 'pages' : `/ ${totalPages}`}</span>
      <button type="button" disabled={saving} onMouseDown={event => event.preventDefault()} onClick={() => void commit('explicit')}>{saving ? 'Saving…' : 'Save'}</button>
      <button type="button" disabled={saving} onMouseDown={event => event.preventDefault()} onClick={cancel}>Cancel</button>
      {error && <span id={`book-page-error-${itemId}`} role="alert">{error}</span>}
    </div> : <button ref={valueRef} className="cmd-book-page-value" type="button" onClick={() => { skipBlurSave.current = false; editingBase.current = savedPage ?? null; setEditing(true) }} aria-label={`Edit current page, ${displayPage}${totalPages === undefined ? '' : ` of ${totalPages}`}`}>
      {displayPage}{totalPages === undefined ? '' : ` / ${totalPages}`} <span aria-hidden="true">✎</span>
    </button>}
    {onEditTotalPages && <button type="button" className="cmd-book-total-pages" onClick={onEditTotalPages}>{totalPages === undefined ? 'Set total pages' : 'Edit total'}</button>}
  </div>
}
