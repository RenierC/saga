import { useState, useEffect, useRef } from 'react'
import { Badge } from '@/components/ui/badge'
import { useTags } from '@/lib/queryhooks'

interface TagEditorProps {
  tags: string[]
  onChange: (tags: string[]) => void
  disabled?: boolean
}

export function TagEditor({ tags, onChange, disabled }: TagEditorProps) {
  const [input, setInput] = useState('')
  const [_suggestions, _setSuggestions] = useState<string[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const { data: allTags = [] } = useTags()
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)

  // Close suggestions on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowSuggestions(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const filtered = input.length > 0
    ? allTags.filter(t =>
        t.toLowerCase().includes(input.toLowerCase()) &&
        !tags.includes(t)
      ).slice(0, 8)
    : []

  const addTag = (tag: string) => {
    const clean = tag.trim().toLowerCase().replace(/,/g, '')
    if (!clean || tags.includes(clean)) return
    onChange([...tags, clean])
    setInput('')
    setShowSuggestions(false)
    inputRef.current?.focus()
  }

  const removeTag = (tag: string) => {
    onChange(tags.filter(t => t !== tag))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addTag(input)
    } else if (e.key === 'Backspace' && input === '' && tags.length > 0) {
      removeTag(tags[tags.length - 1])
    }
  }

  return (
    <div ref={wrapperRef} className="relative">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-background/80 px-3 py-2 shadow-sm transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/40">
        {tags.map(tag => (
          <Badge key={tag} variant="outline" className="pl-2 pr-1.5 py-1 gap-1 text-xs font-medium bg-background/60">
            {tag}
            {!disabled && (
              <button
                onClick={() => removeTag(tag)}
                className="ml-0.5 rounded-full hover:bg-secondary w-4 h-4 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors px-0.5"
                type="button"
              >
                ×
              </button>
            )}
          </Badge>
        ))}

        {!disabled && (
          <input
            ref={inputRef}
            value={input}
            onChange={e => { setInput(e.target.value); setShowSuggestions(true) }}
            onKeyDown={handleKeyDown}
            onFocus={() => setShowSuggestions(true)}
            placeholder={tags.length === 0 ? 'Add tags...' : 'Add another tag...'}
            className="min-w-[120px] flex-1 bg-transparent border-none outline-none text-sm placeholder:text-muted-foreground py-0.5 px-1"
          />
        )}
      </div>

      {/* Autocomplete dropdown */}
      {showSuggestions && filtered.length > 0 && (
        <div className="absolute top-full left-0 z-50 mt-2 w-full min-w-[160px] overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
          {filtered.map(tag => (
            <button
              key={tag}
              type="button"
              onMouseDown={e => { e.preventDefault(); addTag(tag) }}
              className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors"
            >
              {tag}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
