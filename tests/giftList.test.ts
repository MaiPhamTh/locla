import { describe, expect, test } from 'bun:test'
import {
  MAX_GIFTS,
  buildCsv,
  csvCell,
  parseGiftList,
  parseUnitsStrict,
  personalBlessing,
  totalRaw,
} from '../src/lib/giftList'

describe('parseUnitsStrict', () => {
  test('converts decimals to base units', () => {
    expect(parseUnitsStrict('1', 6)).toBe(1_000_000n)
    expect(parseUnitsStrict('0.01', 6)).toBe(10_000n)
    expect(parseUnitsStrict('2.5', 6)).toBe(2_500_000n)
    expect(parseUnitsStrict('1.', 6)).toBe(1_000_000n)
  })
  test('rejects too many decimals and junk', () => {
    expect(parseUnitsStrict('1.1234567', 6)).toBeNull()
    expect(parseUnitsStrict('abc', 6)).toBeNull()
    expect(parseUnitsStrict('-1', 6)).toBeNull()
  })
})

describe('parseGiftList', () => {
  test('reads comma, tab, semicolon and space separated lines', () => {
    const { rows, errors } = parseGiftList('Asha, 5\nRavi\t2.5\nMeera; 1\nTom Jones 10')
    expect(errors).toEqual([])
    expect(rows.map((r) => r.name)).toEqual(['Asha', 'Ravi', 'Meera', 'Tom Jones'])
    expect(totalRaw(rows)).toBe(18_500_000n)
  })

  test('ignores blank lines and reports the real line number of mistakes', () => {
    const { rows, errors } = parseGiftList('Asha, 5\n\nno amount here\nRavi, 0.001')
    expect(rows).toHaveLength(1)
    expect(errors).toEqual([
      { line: 3, code: 'format' },
      { line: 4, code: 'amountMin' },
    ])
  })

  test('enforces the 0.01 USDC minimum per envelope', () => {
    const { rows, errors } = parseGiftList('Asha, 0.00')
    expect(rows).toHaveLength(0)
    expect(errors[0].code).toBe('amountMin')
  })

  test('rejects more decimals than USDC has', () => {
    expect(parseGiftList('Asha, 1.1234567').errors[0].code).toBe('amountDecimals')
  })

  test('limits names and the number of people', () => {
    expect(parseGiftList(`${'x'.repeat(41)}, 1`).errors[0].code).toBe('nameLong')
    const many = Array.from({ length: MAX_GIFTS + 2 }, (_, i) => `P${i}, 1`).join('\n')
    const result = parseGiftList(many)
    expect(result.rows).toHaveLength(MAX_GIFTS)
    expect(result.errors.map((e) => e.code)).toEqual(['tooMany', 'tooMany'])
  })

  test('accepts a comma as the decimal mark after a semicolon', () => {
    expect(parseGiftList('Asha; 1,5').rows[0].amountRaw).toBe(1_500_000n)
  })
})

describe('personalBlessing', () => {
  test('puts the name first when asked', () => {
    expect(personalBlessing('Asha', 'Happy Diwali', true)).toBe('Asha: Happy Diwali')
    expect(personalBlessing('Asha', 'Happy Diwali', false)).toBe('Happy Diwali')
    expect(personalBlessing('Asha', '  ', true)).toBe('Asha')
  })
})

describe('CSV export', () => {
  test('quotes cells and doubles inner quotes', () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"')
  })

  test('neutralises spreadsheet formulas', () => {
    for (const bad of ['=SUM(A1)', '+1', '-2', '@cmd', '\tx']) {
      expect(csvCell(bad).startsWith(`"'`)).toBe(true)
    }
    expect(csvCell('Asha')).toBe('"Asha"')
  })

  test('builds a header and one line per person', () => {
    const csv = buildCsv([{ name: '=evil', amountText: '5.00', code: 'LUCK-1-AAAA', link: 'https://x/#LUCK-1-AAAA' }])
    const [header, line] = csv.split('\r\n')
    expect(header).toBe('"Name","Amount (USDC)","Code","Link"')
    expect(line.startsWith(`"'=evil"`)).toBe(true)
  })
})
