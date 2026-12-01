import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RichTextToolbar } from './RichTextToolbar'

/** The personal note: autosaves half a second after typing stops, on blur and on leaving the page.
 * A failed save keeps the draft and offers Retry; closing the tab with unsaved text asks first. */
export function Notes({ value, save }: { value: string; save: (text: string) => Promise<void> }) {
  const [draft, setDraft] = useState(value)
  const [saved, setSaved] = useState(value)
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle')
  const [focused, setFocused] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef({ draft, saved, save, saving: false })
  latest.current = { ...latest.current, draft, saved, save }

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const current = latest.current
    if (current.saving || current.draft === current.saved) return
    const text = current.draft
    current.saving = true
    setStatus('saving')
    try {
      await current.save(text)
      latest.current.saved = text
      setSaved(text)
      setStatus('idle')
      latest.current.saving = false
      if (latest.current.draft !== text) void flush()
    } catch {
      latest.current.saving = false
      setStatus('failed')
    }
  }, [])

  const edit = (text: string) => {
    setDraft(text)
    clearTimeout(timer.current)
    if (status !== 'failed') timer.current = setTimeout(() => void flush(), 500)
  }

  // Take the stored note when it changes elsewhere, unless there is unsaved text here.
  useEffect(() => {
    if (latest.current.draft === latest.current.saved) {
      setDraft(value)
      setSaved(value)
    }
  }, [value])
  useEffect(
    () => () => {
      void flush()
    },
    [flush],
  )
  const dirty = draft !== saved || status !== 'idle'
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useLayoutEffect(() => {
    const element = textareaRef.current
    if (!element) return
    element.style.height = 'auto'
    const style = getComputedStyle(element)
    const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
    element.style.height = `${element.scrollHeight + (Number.isFinite(borders) ? borders : 0)}px`
  }, [draft])

  return (
    <div
      className="min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocused(false)
          if (status !== 'failed') void flush()
        }
      }}
    >
      {focused && <RichTextToolbar textareaRef={textareaRef} value={draft} onChange={edit} />}
      <textarea
        ref={textareaRef}
        aria-label="Personal note"
        placeholder="Leave your thoughts here…"
        value={draft}
        rows={3}
        onFocus={() => setFocused(true)}
        onChange={(event) => edit(event.target.value)}
        className="block min-h-22 w-full resize-none overflow-hidden rounded-lg border border-border bg-surface/55 p-3 leading-normal text-foreground placeholder:text-sm placeholder:font-light placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
      {status === 'saving' && (
        <p role="status" className="mt-1.5 text-xs text-muted-foreground">
          Saving…
        </p>
      )}
      {status === 'failed' && (
        <p role="alert" className="mt-1.5 text-xs text-muted-foreground">
          Could not save note.{' '}
          <button type="button" className="text-foreground underline" onClick={() => void flush()}>
            Retry
          </button>
        </p>
      )}
    </div>
  )
}
