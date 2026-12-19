import { describe, expect, test } from 'bun:test'
import { formatCode, parseCode } from '../src/lib/loc'
import {
  DEFAULT_OCCASION,
  OCCASION_IDS,
  PALETTES,
  isOccasionId,
  linkFragment,
  occasionFromParams,
} from '../src/lib/occasions'
import { t } from '../src/i18n'

const SECRET = 'ABCDEFGHJKLMNPQR'

describe('occasions', () => {
  test('every occasion has a palette, a seal word, a heading and blessings under 120 bytes', () => {
    for (const id of OCCASION_IDS) {
      expect(PALETTES[id]).toBeDefined()
      expect(t.occasions.seal[id].length).toBeLessThanOrEqual(6)
      expect(t.occasions.names[id]).toBeTruthy()
      expect(t.occasions.cardHeading[id]).toBeTruthy()
      expect(t.occasions.blessings[id].length).toBeGreaterThanOrEqual(3)
      for (const b of t.occasions.blessings[id]) {
        expect(new TextEncoder().encode(b).length).toBeLessThanOrEqual(120)
      }
    }
  })

  test('isOccasionId only accepts known templates', () => {
    expect(isOccasionId('diwali')).toBe(true)
    expect(isOccasionId('nope')).toBe(false)
    expect(isOccasionId(undefined)).toBe(false)
  })

  test('the classic envelope keeps the plain link; others add the template', () => {
    const code = formatCode(12n, SECRET)
    expect(linkFragment(code, DEFAULT_OCCASION)).toBe(code)
    expect(linkFragment(code, 'diwali')).toBe(`${code}&t=diwali`)
  })

  test('parseCode reads the template from a full link and ignores unknown ones', () => {
    const code = formatCode(12n, SECRET)
    const withTheme = parseCode(`https://kismetlax.netlify.app/#${code}&t=eid`)
    expect(withTheme?.occasion).toBe('eid')
    expect(withTheme?.id).toBe(12n)
    expect(withTheme?.secret).toBe(SECRET)
    expect(parseCode(`${code}&t=unknown`)?.occasion).toBeUndefined()
    expect(parseCode(code)?.occasion).toBeUndefined()
  })

  test('occasionFromParams skips unrelated parameters', () => {
    expect(occasionFromParams(['x=1', 't=birthday'])).toBe('birthday')
    expect(occasionFromParams(['t=bogus'])).toBeUndefined()
  })
})
