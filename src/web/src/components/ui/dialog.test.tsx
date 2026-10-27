import { describe, expect, it } from 'vitest'
import { dialogContentVariants } from './dialog'

describe('DialogContent variants', () => {
  it('keeps centered dialog geometry separate from the right drawer geometry', () => {
    const centered = dialogContentVariants({ variant: 'default' })
    const drawer = dialogContentVariants({ variant: 'drawer' })

    expect(centered).toContain('top-1/2')
    expect(centered).toContain('-translate-x-1/2')
    expect(centered).toContain('-translate-y-1/2')
    expect(centered).toContain('grid')
    expect(centered).toContain('sm:max-w-md')
    expect(centered).toContain('zoom-in-95')
    expect(centered).not.toContain('inset-y-0')

    expect(drawer).toContain('inset-y-0')
    expect(drawer).toContain('right-0')
    expect(drawer).toContain('left-auto')
    expect(drawer).toContain('translate-x-0')
    expect(drawer).toContain('translate-y-0')
    expect(drawer).toContain('flex-col')
    expect(drawer).toContain('slide-in-from-right')
    expect(drawer).not.toContain('sm:max-w-md')
    expect(drawer).not.toContain('zoom-in-95')
    expect(drawer).not.toContain('zoom-out-95')
    expect(drawer).not.toContain(' grid ')
    expect(drawer).not.toContain('top-1/2')
    expect(drawer).not.toContain('-translate-x-1/2')
    expect(drawer).not.toContain('-translate-y-1/2')
  })
})
