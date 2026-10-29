import { afterEach, describe, expect, it, vi } from 'vitest'
import { platformModifier } from './shortcut-tooltip'

describe('platformModifier', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('uses Ctrl on Linux and ⌘ on Apple platforms', () => {
    vi.stubGlobal('navigator', { platform: 'Linux x86_64' })
    expect(platformModifier()).toBe('Ctrl')
    vi.stubGlobal('navigator', { platform: 'MacIntel' })
    expect(platformModifier()).toBe('⌘')
    vi.stubGlobal('navigator', { platform: 'iPhone' })
    expect(platformModifier()).toBe('⌘')
  })
})
