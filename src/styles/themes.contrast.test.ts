/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { THEMES } from '@/lib/themes'

// Every theme keeps its words readable: status, destructive and muted text reach WCAG AA (4.5:1) on the canvas and on cards,
// labels on status fills do too, controls have a visible edge, and muted text still recedes from the foreground. Reads the theme files as written, so a new theme or a new
// mapping can't regress it (ARCHITECTURE.md → Theme tokens).

type Rgba = [r: number, g: number, b: number, alpha: number]
type Lab = [L: number, a: number, b: number]

// CSS imports are stubbed in tests, so read the theme files themselves.
const THEME_DIR = join(import.meta.dirname, 'themes')
const css = readdirSync(THEME_DIR)
  .map((file) => readFileSync(join(THEME_DIR, file), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

/** The custom properties a theme sets, later rules winning, as the cascade does for equal specificity. */
function themeVariables(id: string) {
  const variables = new Map<string, string>()
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!selectors!.split(',').some((selector) => selector.trim() === `[data-theme='${id}']`)) continue
    for (const [, name, value] of body!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) variables.set(name!, value!.trim())
  }
  return variables
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

function toOklab([r, g, b]: Rgba): Lab {
  const [R, G, B] = [toLinear(r), toLinear(g), toLinear(b)]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function fromOklab([L, a, b]: Lab, alpha: number): Rgba {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const channel = (c: number) => Math.min(1, Math.max(0, toGamma(c)))
  return [
    channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    alpha,
  ]
}

const NAMED: Record<string, Rgba> = { transparent: [0, 0, 0, 0], black: [0, 0, 0, 1], white: [1, 1, 1, 1] }

/** Resolves the value forms the theme files use: hex, named, var() and color-mix(in oklab, …). */
function resolve(value: string, variables: Map<string, string>): Rgba {
  value = value.trim()
  const named = NAMED[value]
  if (named) return named
  if (/^#[\da-f]{6}$/i.test(value))
    return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255).concat(1) as Rgba
  const reference = /^var\((--[\w-]+)\)$/.exec(value)
  if (reference) {
    const next = variables.get(reference[1]!)
    if (!next) throw new Error(`${reference[1]} is not set`)
    return resolve(next, variables)
  }
  const mix = /^color-mix\(in oklab,\s*(.+?)(?:\s+([\d.]+)%)?,\s*(.+?)(?:\s+([\d.]+)%)?\)$/.exec(value)
  if (mix) {
    const [first, second] = [resolve(mix[1]!, variables), resolve(mix[3]!, variables)]
    const p = mix[2] ? Number(mix[2]) / 100 : mix[4] ? 1 - Number(mix[4]) / 100 : 0.5
    const alpha = first[3] * p + second[3] * (1 - p)
    const [A, B] = [toOklab(first), toOklab(second)]
    const blend = (i: 0 | 1 | 2) => (A[i] * first[3] * p + B[i] * second[3] * (1 - p)) / (alpha || 1)
    return fromOklab([blend(0), blend(1), blend(2)], alpha)
  }
  throw new Error(`Can't resolve "${value}"; teach this test the new form`)
}

const luminance = ([r, g, b]: Rgba) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
function over(top: Rgba, under: Rgba): Rgba {
  const channel = (i: 0 | 1 | 2) => top[i] * top[3] + under[i] * (1 - top[3])
  return [channel(0), channel(1), channel(2), 1]
}
function contrast(text: Rgba, surface: Rgba) {
  const [a, b] = [luminance(over(text, surface)), luminance(surface)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const STATUSES = ['queued', 'active', 'paused', 'completed', 'dropped']
const TEXT = ['foreground', 'muted-foreground', 'destructive', ...STATUSES.map((status) => `status-${status}`)]
const SURFACES = ['background', 'surface']

describe.each(THEMES.map((theme) => theme.id))('theme %s', (id) => {
  const variables = themeVariables(id)
  const color = (token: string) => resolve(`var(--${token})`, variables)

  it.each(TEXT.flatMap((text) => SURFACES.map((surface) => [text, surface])))('%s reads on %s', (text, surface) => {
    expect(contrast(color(text), color(surface))).toBeGreaterThanOrEqual(4.5)
  })

  it.each(STATUSES)('the %s fill keeps its label readable', (status) => {
    expect(contrast(color(`status-${status}-foreground`), color(`status-${status}`))).toBeGreaterThanOrEqual(4.5)
  })

  it('the destructive fill keeps its label readable', () => {
    expect(contrast(color('destructive-foreground'), color('destructive'))).toBeGreaterThanOrEqual(4.5)
  })

  it('a control shows its edge at rest', () => {
    expect(contrast(color('input'), color('background'))).toBeGreaterThanOrEqual(1.25)
  })

  it('muted text recedes from the foreground', () => {
    expect(contrast(color('foreground'), color('muted-foreground'))).toBeGreaterThanOrEqual(1.4)
  })
})
