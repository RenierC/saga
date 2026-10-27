import { useRef } from 'react'

interface ResizeHandleProps {
  splitRatio: number
  onResize: (newRatio: number) => void
  className?: string
}

export function ResizeHandle({ splitRatio, onResize, className }: ResizeHandleProps) {
  const dragRef = useRef<{ startX: number; startRatio: number } | null>(null)

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    dragRef.current = { startX: e.clientX, startRatio: splitRatio }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const onMouseMove = (e: MouseEvent) => {
    if (!dragRef.current) return
    const dx = e.clientX - dragRef.current.startX
    const container = document.querySelector('.cmd-split-container') as HTMLElement
    if (!container) return
    const containerWidth = container.getBoundingClientRect().width
    if (containerWidth === 0) return
    const deltaPercent = (dx / containerWidth) * 100
    const newRatio = Math.min(80, Math.max(20, dragRef.current.startRatio + deltaPercent))
    onResize(newRatio)
  }

  const onMouseUp = () => {
    dragRef.current = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }

  // Attach listener to document for move/up outside the handle
  const onMouseDownAttach = (e: React.MouseEvent) => {
    onMouseDown(e)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp, { once: true })
  }

  return (
    <div
      className={`resize-handle ${className ?? ''}`}
      onMouseDown={onMouseDownAttach}
      title="Drag to resize"
    />
  )
}