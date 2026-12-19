/** Parsing and export helpers for the gift list (one code per person inside a single envelope). */

export const MAX_GIFTS = 200
export const MIN_GIFT_RAW = 10_000n // 0.01 USDC, the contract's minimum per spot
export const MAX_NAME_LENGTH = 40

export interface GiftRow {
  name: string
  amountRaw: bigint
}

export type GiftErrorCode = 'format' | 'amountMin' | 'amountDecimals' | 'nameLong' | 'tooMany'

export interface GiftError {
  /** 1-based line number in the pasted text. */
  line: number
  code: GiftErrorCode
}

export interface GiftParseResult {
  rows: GiftRow[]
  errors: GiftError[]
}

/** "1.5" to 1_500_000n for a 6-decimal token. Returns null when it has more decimals than the token. */
export function parseUnitsStrict(value: string, decimals: number): bigint | null {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(value)
  if (!match) return null
  const fraction = match[2] ?? ''
  if (fraction.length > decimals) return null
  return BigInt(match[1]) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0')
}

/**
 * One person per line: `name, amount` (a comma, semicolon or tab), or `name amount`.
 * Blank lines are ignored. Lines with problems are reported and skipped.
 */
export function parseGiftList(input: string, decimals = 6): GiftParseResult {
  const rows: GiftRow[] = []
  const errors: GiftError[] = []

  input.split(/\r?\n/).forEach((rawLine, index) => {
    const text = rawLine.trim()
    if (!text) return
    const line = index + 1
    const match = /^(.*?)\s*[,;\t]\s*([\d.,]+)$/.exec(text) ?? /^(.*\S)\s+(\d[\d.,]*)$/.exec(text)
    if (!match) return void errors.push({ line, code: 'format' })

    const name = match[1].trim()
    if (!name) return void errors.push({ line, code: 'format' })
    if ([...name].length > MAX_NAME_LENGTH) return void errors.push({ line, code: 'nameLong' })

    const raw = parseUnitsStrict(match[2].replace(',', '.'), decimals)
    if (raw === null) return void errors.push({ line, code: match[2].includes('.') || match[2].includes(',') ? 'amountDecimals' : 'format' })
    if (raw < MIN_GIFT_RAW) return void errors.push({ line, code: 'amountMin' })

    if (rows.length >= MAX_GIFTS) return void errors.push({ line, code: 'tooMany' })
    rows.push({ name, amountRaw: raw })
  })

  return { rows, errors }
}

export function totalRaw(rows: GiftRow[]): bigint {
  return rows.reduce((sum, row) => sum + row.amountRaw, 0n)
}

/** The blessing stored onchain for one person: their name in front of the shared message. */
export function personalBlessing(name: string, blessing: string, addName: boolean): string {
  const message = blessing.trim()
  if (!addName) return message
  return message ? `${name}: ${message}` : name
}

export function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length
}

/** Quote a CSV cell. Cells that a spreadsheet could run as a formula get a leading apostrophe. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

export interface GiftCsvRow {
  name: string
  amountText: string
  code: string
  link: string
}

export function buildCsv(rows: GiftCsvRow[]): string {
  const header = ['Name', 'Amount (USDC)', 'Code', 'Link'].map(csvCell).join(',')
  const lines = rows.map((r) => [r.name, r.amountText, r.code, r.link].map(csvCell).join(','))
  return [header, ...lines].join('\r\n')
}
