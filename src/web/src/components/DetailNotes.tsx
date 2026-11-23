import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RichTextToolbar } from '@/components/RichTextToolbar'
import { useUpdateItem } from '@/lib/queryhooks'
import './DetailNotes.css'

type Props = { itemId: string; ownerKey: string; value: string | null; valueUpdatedAt?: string | null; onSaved?: (notes: string) => void; saveMode?: 'autosave' | 'explicit' }
type SendNote = (input: { id: string; notes: string; expectedNotes?: string }) => Promise<{ item?: { updatedAt?: string | null } | null }>
type RecordState = {
  itemId: string; draft: string; saved: string; pending: boolean; failed: boolean; savedAt?: number
  timer?: ReturnType<typeof setTimeout>; send: SendNote
  listeners: Set<() => void>; savedListeners: Set<(text: string) => void>
}
const records = new Map<string, RecordState>()
const time = (value?: string | null) => {
  if (!value) return undefined
  // SQLite defaults use UTC without an explicit zone; updates use ISO UTC.
  const normalized = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? `${value.replace(' ', 'T')}Z` : value
  const parsed = Date.parse(normalized)
  return Number.isFinite(parsed) ? parsed : undefined
}
const dirty = (r: RecordState) => r.pending || r.failed || r.draft !== r.saved
const notify = (r: RecordState) => r.listeners.forEach(listener => listener())
const warn = (event: BeforeUnloadEvent) => {
  if ([...records.values()].some(dirty)) { event.preventDefault(); event.returnValue = '' }
}
let warningInstalled = false
function updateWarning() {
  const needed = [...records.values()].some(dirty)
  if (needed && !warningInstalled) { window.addEventListener('beforeunload', warn); warningInstalled = true }
  if (!needed && warningInstalled) { window.removeEventListener('beforeunload', warn); warningInstalled = false }
}
function flush(r: RecordState, saveNewerDraft = true) {
  clearTimeout(r.timer); r.timer = undefined
  if (r.pending || (r.draft === r.saved && !r.failed)) { updateWarning(); return }
  const text = r.draft
  r.pending = true; r.failed = false; notify(r); updateWarning()
  void r.send({ id: r.itemId, notes: text, expectedNotes: r.saved }).then(result => {
    r.pending = false; r.saved = text; r.failed = false
    const savedAt = time(result?.item?.updatedAt)
    r.savedAt = savedAt
    r.savedListeners.forEach(listener => listener(text))
    notify(r); updateWarning()
    if (saveNewerDraft && r.draft !== r.saved) flush(r, saveNewerDraft)
  }, () => {
    r.pending = false; r.failed = true; notify(r); updateWarning()
  })
}
function edit(r: RecordState, text: string, autosave: boolean) {
  r.draft = text
  clearTimeout(r.timer)
  // A failed draft remains explicitly retryable, including subsequent edits.
  if (autosave && !r.failed && !r.pending && r.draft !== r.saved) r.timer = setTimeout(() => flush(r), 500)
  notify(r); updateWarning()
}

export function DetailNotes(props: Props) {
  const mutation = useUpdateItem()
  return <DetailNotesPresentation key={props.ownerKey} {...props} send={async input => {
    const result = await mutation.mutateAsync({ id: input.id, notes: input.notes })
    return { item: { updatedAt: result.item?.updatedAt ?? null } }
  }} />
}

export function DetailNotesPresentation({ itemId, ownerKey, value, valueUpdatedAt, onSaved, send, saveMode = 'autosave' }: Props & { send: SendNote }) {
  const initial = value ?? ''
  const recordRef = useRef<RecordState | null>(null)
  if (!recordRef.current) {
    const existing = records.get(ownerKey)
    const record: RecordState = existing ?? { itemId, draft: initial, saved: initial, pending: false, failed: false, send, listeners: new Set(), savedListeners: new Set() }
    if (!existing) records.set(ownerKey, record)
    recordRef.current = record
  }
  const r = recordRef.current!
  const [, render] = useState(0)
  const [focused, setFocused] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const callbackRef = useRef(onSaved)
  callbackRef.current = onSaved
  useEffect(() => {
    const listener = () => render(n => n + 1)
    const savedListener = (text: string) => callbackRef.current?.(text)
    r.listeners.add(listener); r.savedListeners.add(savedListener)
    return () => {
      r.listeners.delete(listener); r.savedListeners.delete(savedListener)
      if (saveMode === 'autosave' && !r.failed) flush(r)
    }
  }, [r, saveMode])
  useEffect(() => {
    const incoming = value ?? ''
    const incomingAt = time(valueUpdatedAt)
    if (dirty(r)) return
    // Equal timestamps cannot order two different values; retain the saved value.
    if (r.savedAt !== undefined && incomingAt !== undefined && incomingAt <= r.savedAt && incoming !== r.saved) return
    if (r.savedAt !== undefined && incomingAt !== undefined && incomingAt > r.savedAt) r.savedAt = incomingAt
    if (incoming !== r.saved) { r.saved = incoming; r.draft = incoming; notify(r) }
  }, [r, value, valueUpdatedAt])
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    const resize = () => {
      el.style.height = 'auto'
      const style = getComputedStyle(el)
      const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
      el.style.height = `${el.scrollHeight + (Number.isFinite(borders) ? borders : 0)}px`
    }
    resize()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(el)
    window.addEventListener('resize', resize)
    return () => { observer?.disconnect(); window.removeEventListener('resize', resize) }
  }, [r.draft])
  return <div className="detail-notes" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) { setFocused(false); if (saveMode === 'autosave' && !r.failed) flush(r) }
  }}>
    {focused && <RichTextToolbar textareaRef={textareaRef} value={r.draft} onChange={text => edit(r, text, saveMode === 'autosave')} />}
    <textarea ref={textareaRef} aria-label="Personal note" placeholder="Leave your thoughts here…" value={r.draft} onFocus={() => setFocused(true)} onChange={event => edit(r, event.target.value, saveMode === 'autosave')} rows={3} />
    {r.pending && <div className="detail-notes-status" role="status">Saving…</div>}
    {r.failed && <div className="detail-notes-status" role="alert">Could not save note. <button type="button" onClick={() => flush(r)}>Retry</button></div>}
    {saveMode === 'explicit' && (r.draft !== r.saved || r.failed) && <div className="flex gap-2 pt-2"><button type="button" disabled={r.pending} onClick={() => flush(r, false)}>{r.failed ? 'Retry save note' : 'Save note'}</button><button type="button" disabled={r.pending} onClick={() => { clearTimeout(r.timer); r.timer = undefined; r.draft = r.saved; r.failed = false; notify(r); updateWarning() }}>Cancel</button></div>}
  </div>
}
