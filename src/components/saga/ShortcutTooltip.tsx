import type { ReactNode } from 'react'
import { Tooltip } from 'radix-ui'

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-5 items-center justify-center rounded-[0.3rem] border border-input bg-hover px-1.5 py-px font-mono text-[0.65rem] leading-tight font-semibold whitespace-nowrap text-foreground">
      {children}
    </kbd>
  )
}

/** A hover-only tooltip naming a control and its keyboard shortcut. */
export function ShortcutTooltip({
  label,
  shortcut,
  children,
}: {
  label: string
  shortcut: ReactNode
  children: ReactNode
}) {
  return (
    <Tooltip.Provider delayDuration={350} skipDelayDuration={150}>
      <Tooltip.Root>
        {/* Hover only: focus restored by the palette closing must not pop the tooltip. */}
        <Tooltip.Trigger asChild onFocus={(event) => event.preventDefault()}>
          {children}
        </Tooltip.Trigger>
        <Tooltip.Content
          side="top"
          sideOffset={8}
          className="z-[1000] flex items-center gap-3 rounded-lg border border-border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-lg"
        >
          <span>{label}</span>
          <span className="inline-flex items-center gap-1 text-muted-foreground">{shortcut}</span>
        </Tooltip.Content>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}

export function platformModifier(): 'Ctrl' | '⌘' {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '⌘' : 'Ctrl'
}
