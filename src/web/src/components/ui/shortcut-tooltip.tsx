import type { ReactNode } from 'react'
import { Tooltip } from 'radix-ui'

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="cmd-kbd">{children}</kbd>
}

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
        <Tooltip.Trigger asChild onFocus={event => event.preventDefault()}>{children}</Tooltip.Trigger>
        <Tooltip.Content className="cmd-shortcut-tooltip" side="top" sideOffset={8}>
          <span>{label}</span>
          <span className="cmd-shortcut-tooltip-keys">{shortcut}</span>
        </Tooltip.Content>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}

export function platformModifier(): 'Ctrl' | '⌘' {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '⌘' : 'Ctrl'
}
