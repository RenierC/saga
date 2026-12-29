import './item.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { cn } from '@/lib/utils'

const ENTITIES: Record<string, string> = { '&gt;': '>', '&lt;': '<', '&amp;': '&' }

/** The note as Markdown. The serializer writes `>`, `<` and `&` as HTML entities; a note is plain text, so put them back. */
export const noteMarkdown = (editor: Pick<Editor, 'getMarkdown'>) =>
  editor.getMarkdown().replace(/&(?:gt|lt|amp);/g, (entity) => ENTITIES[entity] ?? entity)

/** The personal note, formatted as you type and stored as Markdown. Autosaves half a second after typing stops, on
 * blur and on leaving the page. A failed save keeps the draft and offers Retry; closing the tab with unsaved text
 * asks first. Filled so it reads as yours, outlined while you write. */
export function NotesEditor({ value, save }: { value: string; save: (text: string) => Promise<void> }) {
  const [draft, setDraft] = useState(value)
  const [saved, setSaved] = useState(value)
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef({ draft, saved, save, saving: false, failed: false })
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
      latest.current.failed = false
      setSaved(text)
      setStatus('idle')
      latest.current.saving = false
      if (latest.current.draft !== text) void flush()
    } catch {
      latest.current.saving = false
      latest.current.failed = true
      setStatus('failed')
    }
  }, [])

  const edit = (text: string) => {
    setDraft(text)
    latest.current.draft = text
    clearTimeout(timer.current)
    if (!latest.current.failed) timer.current = setTimeout(() => void flush(), 500)
  }

  const editor = useEditor({
    extensions: [StarterKit, Markdown, Placeholder.configure({ placeholder: 'No notes yet.' })],
    content: value,
    contentType: 'markdown',
    editorProps: { attributes: { 'aria-label': 'Personal note', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor }) => edit(noteMarkdown(editor)),
    onBlur: () => {
      if (latest.current.draft !== latest.current.saved) void flush()
    },
  })

  // Take the stored note when it changes elsewhere, unless there is unsaved text here.
  useEffect(() => {
    if (latest.current.draft !== latest.current.saved || !editor) return
    setDraft(value)
    setSaved(value)
    if (noteMarkdown(editor) !== value)
      editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
  }, [value, editor])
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

  return (
    <div className="min-w-0">
      <div
        className={cn(
          'note t-note rounded-md border border-transparent bg-surface px-3 py-2 transition-colors duration-fast ease-out',
          'focus-within:border-selected-border',
        )}
      >
        <EditorContent editor={editor} />
      </div>
      {status === 'saving' && (
        <p role="status" className="t-label mt-1.5">
          Saving…
        </p>
      )}
      {status === 'failed' && (
        <p role="alert" className="t-label mt-1.5">
          Couldn’t save the note.{' '}
          <button type="button" className="text-foreground underline" onClick={() => void flush()}>
            Retry
          </button>
        </p>
      )}
    </div>
  )
}
