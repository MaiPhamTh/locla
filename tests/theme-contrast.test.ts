import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

type Rgb = [number, number, number]

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')

/** Reads the "R G B" custom properties declared inside the CSS block that starts with `selector`. */
function readTokens(selector: string): Record<string, Rgb> {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`Missing ${selector} block in index.css`)
  const block = css.slice(start, css.indexOf('}', start))
  const tokens: Record<string, Rgb> = {}
  for (const match of block.matchAll(/--([a-z-]+):\s*(\d+)\s+(\d+)\s+(\d+);/g)) {
    tokens[match[1]] = [Number(match[2]), Number(match[3]), Number(match[4])]
  }
  return tokens
}

import { OCCASION_IDS, PALETTES } from '../src/lib/occasions'

const hex = (value: string): Rgb => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
]

function luminance([r, g, b]: Rgb): number {
  const channel = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const themes = { light: readTokens(':root'), dark: readTokens("[data-theme='dark']") }

// Brand colours that do not change with the theme (see tailwind.config.js).
const fixed = {
  white: hex('#FFFFFF'),
  plum: hex('#3B0F18'),
  lixi500: hex('#DE2F39'),
  lixi700: hex('#9E1822'),
  jade700: hex('#0A6B5C'),
  gold100: hex('#FFF1BF'),
  gold200: hex('#FFE17A'),
}

describe.each(['light', 'dark'] as const)('%s theme text contrast', (name) => {
  const t = themes[name]

  test('declares every token', () => {
    for (const key of ['page', 'surface', 'surface-muted', 'surface-strong', 'fg', 'fg-muted', 'accent', 'success', 'success-soft', 'warn-soft', 'danger-soft']) {
      expect(t[key], `--${key}`).toBeDefined()
    }
  })

  test('body text (fg) is readable on every surface', () => {
    for (const bg of ['page', 'surface', 'surface-muted', 'surface-strong', 'warn-soft']) {
      expect(contrast(t.fg, t[bg])).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('muted text is readable on every surface', () => {
    for (const bg of ['page', 'surface', 'surface-muted', 'surface-strong']) {
      expect(contrast(t['fg-muted'], t[bg])).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('accent text (errors, brand) is readable', () => {
    for (const bg of ['page', 'surface', 'surface-muted', 'danger-soft']) {
      expect(contrast(t.accent, t[bg])).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('success text is readable', () => {
    for (const bg of ['surface', 'surface-muted', 'success-soft']) {
      expect(contrast(t.success, t[bg])).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('inverted controls (active chip, connect button) are readable', () => {
    expect(contrast(t.page, t.fg)).toBeGreaterThanOrEqual(4.5)
  })

  test('the red call to action stands out from the surface (3:1)', () => {
    expect(contrast(fixed.lixi500, t.surface)).toBeGreaterThanOrEqual(3)
    expect(contrast(fixed.lixi500, t.page)).toBeGreaterThanOrEqual(3)
  })
})

describe('fixed brand pairs (same in both themes)', () => {
  test('every occasion seal word is readable on the gold seal', () => {
    const gold300 = hex('#FFCF3E')
    for (const id of OCCASION_IDS) {
      expect(contrast(hex(PALETTES[id].sealText), gold300), id).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('white on the red button and the selected jade option', () => {
    expect(contrast(fixed.white, fixed.lixi500)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(fixed.white, fixed.jade700)).toBeGreaterThanOrEqual(4.5)
  })

  test('text on the gold envelope paper', () => {
    expect(contrast(fixed.lixi700, fixed.gold100)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(fixed.plum, fixed.gold100)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(fixed.plum, fixed.gold200)).toBeGreaterThanOrEqual(4.5)
  })

  test('code box: gold text on plum', () => {
    expect(contrast(fixed.gold100, fixed.plum)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(fixed.gold200, fixed.plum)).toBeGreaterThanOrEqual(4.5)
  })
})
