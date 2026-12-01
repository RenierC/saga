import { useCallback } from 'react'
import { Bold, Italic, Link, List, ListOrdered } from 'lucide-react'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import type { RefObject } from 'react'

interface RichTextToolbarProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (value: string) => void
}

const toolbarButtonVariants = cva(
  'p-1.5 rounded hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground',
)

export function RichTextToolbar({ textareaRef, value, onChange }: RichTextToolbarProps) {
  const insert = useCallback(
    (before: string, after: string = '') => {
      const ta = textareaRef.current
      if (!ta) return
      const start = ta.selectionStart
      const end = ta.selectionEnd
      const selected = value.slice(start, end)
      const replacement = before + (selected || 'text') + after
      const newValue = value.slice(0, start) + replacement + value.slice(end)
      onChange(newValue)
      // Move cursor inside after React re-renders
      requestAnimationFrame(() => {
        ta.focus()
        ta.setSelectionRange(start + before.length, start + before.length + (selected || 'text').length)
      })
    },
    [textareaRef, value, onChange],
  )

  return (
    <div className="flex items-center gap-0.5 border-b border-border/50 pb-2 mb-2">
      <button
        type="button"
        title="Bold (wrap selection in **)"
        className={cn(toolbarButtonVariants())}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => insert('**', '**')}
      >
        <Bold size={13} />
      </button>
      <button
        type="button"
        title="Italic (wrap selection in _)"
        className={cn(toolbarButtonVariants())}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => insert('_', '_')}
      >
        <Italic size={13} />
      </button>
      <button
        type="button"
        title="Link [text](url)"
        className={cn(toolbarButtonVariants())}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const url = window.prompt('URL:')
          if (url) insert('[', `](${url})`)
        }}
      >
        <Link size={13} />
      </button>
      <button
        type="button"
        title="Bullet list (− prefix)"
        className={cn(toolbarButtonVariants())}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => insert('\n- ', '')}
      >
        <List size={13} />
      </button>
      <button
        type="button"
        title="Numbered list (1. prefix)"
        className={cn(toolbarButtonVariants())}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => insert('\n1. ', '')}
      >
        <ListOrdered size={13} />
      </button>
    </div>
  )
}
