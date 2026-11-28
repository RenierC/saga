import { useEffect, useRef, useState } from 'react'
import { Pencil } from 'lucide-react'

export function ReadCountControl({ itemId, count, onSave, onLogRead }: {
  itemId: string
  count: number | null
  onSave: (value: number, expectedCount: number | null) => Promise<unknown>
  onLogRead: (intentId: string) => Promise<unknown>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(count == null ? '' : String(count))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [pendingLogs, setPendingLogs] = useState(0)
  const activeId = useRef(itemId)
  const version = useRef(0)
  const pendingLogCount = useRef(0)
  const draftVersion = useRef(0)
  const mounted = useRef(true)
  const failedLogs = useRef<Array<{ id: string; message: string }>>([])
  const retryingLog = useRef(false)
  const [logError, setLogError] = useState('')
  const editingBase = useRef<number | null>(count)
  useEffect(() => {
    mounted.current = true
    if (activeId.current !== itemId) {
      activeId.current = itemId
      version.current++
      pendingLogCount.current = 0
      failedLogs.current = []
      retryingLog.current = false
      setLogError('')
      setPendingLogs(0)
      draftVersion.current++
      setEditing(false)
      setSaving(false)
      setError('')
      setDraft(count == null ? '' : String(count))
    }
    return () => { mounted.current = false; version.current++ }
  }, [itemId])
  useEffect(() => { if (!editing && !saving) setDraft(count == null ? '' : String(count)) }, [count, editing, saving])
  const label = count == null ? 'Unknown total' : count === 0 ? 'No reads logged' : `Read ${count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`}`
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    const next = Number(draft)
    if (!draft.trim() || !Number.isSafeInteger(next) || next < 0) { setError('Enter a whole number of zero or more.'); return }
    if (count === next) { setEditing(false); setError(''); return }
    const target = itemId
    const submittedVersion = version.current
    const submittedDraftVersion = draftVersion.current
    setSaving(true); setError('')
    try {
      await onSave(next, editingBase.current)
      if (!mounted.current || activeId.current !== target || version.current !== submittedVersion) return
      if (draftVersion.current === submittedDraftVersion) setEditing(false)
    } catch (cause) {
      if (mounted.current && activeId.current === target && version.current === submittedVersion && draftVersion.current === submittedDraftVersion) setError(cause instanceof Error ? cause.message : 'Could not save read count. Retry.')
    } finally { if (mounted.current && activeId.current === target && version.current === submittedVersion) setSaving(false) }
  }
  const logRead = async () => {
    if (editing || retryingLog.current) return
    const retry = failedLogs.current[0]
    if (retry) retryingLog.current = true
    const intentId = retry?.id ?? crypto.randomUUID()
    const target = itemId
    const submittedVersion = version.current
    const isCurrent = () => mounted.current && activeId.current === target && version.current === submittedVersion
    pendingLogCount.current++
    setPendingLogs(pendingLogCount.current)
    try {
      await onLogRead(intentId)
      if (isCurrent() && retry) {
        failedLogs.current = failedLogs.current.filter(log => log.id !== intentId)
        setLogError(failedLogs.current[0]?.message ?? '')
      }
    } catch (cause) {
      if (isCurrent()) {
        const message = cause instanceof Error ? cause.message : 'Could not log this read.'
        if (retry) retry.message = message
        else failedLogs.current.push({ id: intentId, message })
        setLogError(failedLogs.current[0]?.message ?? '')
      }
    } finally {
      if (isCurrent()) {
        if (retry) retryingLog.current = false
        pendingLogCount.current = Math.max(0, pendingLogCount.current - 1)
        setPendingLogs(pendingLogCount.current)
      }
    }
  }
  return <div className="cmd-detail-history" aria-label="Total times">
    <button type="button" className="cmd-detail-count-value" aria-label="Correct completion count" disabled={pendingLogs > 0} onClick={() => { version.current++; editingBase.current = count; setDraft(count == null ? '' : String(count)); draftVersion.current++; setError(''); setEditing(true) }}>{label} <Pencil size={13} aria-hidden="true" /></button>
    <button type="button" className="cmd-detail-completion-log" disabled={count == null || editing || retryingLog.current} onClick={() => void logRead()}><span>+</span> {logError ? 'Retry log read' : 'Log read'}</button>
    {editing && <form className="cmd-detail-count-editor" noValidate onSubmit={event => void save(event)}>
      <label className="sr-only" htmlFor={`book-count-${itemId}`}>Total times read</label>
      <input id={`book-count-${itemId}`} type="number" min="0" step="1" value={draft} onChange={event => { setDraft(event.target.value); draftVersion.current++; setError('') }} aria-invalid={Boolean(error)} />
      <button type="submit" disabled={saving}>{saving ? 'Saving…' : error ? 'Retry' : 'Save'}</button>
      <button type="button" disabled={saving} onClick={() => { version.current++; setDraft(count == null ? '' : String(count)); setError(''); setEditing(false) }}>Cancel</button>
      {error && <span role="alert">{error}</span>}
    </form>}
    {!editing && logError && <span role="alert">{logError}</span>}
  </div>
}
