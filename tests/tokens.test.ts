import { describe, expect, test } from 'bun:test'
import { EURC_TOKEN, TOKENS, USDC_TOKEN, formatToken, parseTokenAmount, tokenByAddress, tokenBySymbol } from '../src/lib/tokens'

describe('tokens', () => {
  test('USDC and EURC are listed with 6 decimals', () => {
    expect(TOKENS.map((t) => t.symbol)).toEqual(['USDC', 'EURC'])
    expect(USDC_TOKEN.decimals).toBe(6)
    expect(EURC_TOKEN.decimals).toBe(6)
    expect(USDC_TOKEN.address).toBe('0x3600000000000000000000000000000000000000')
    expect(EURC_TOKEN.address).toBe('0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a')
  })

  test('lookups ignore address case and fall back to USDC', () => {
    expect(tokenByAddress(EURC_TOKEN.address.toLowerCase())).toBe(EURC_TOKEN)
    expect(tokenByAddress(undefined)).toBe(USDC_TOKEN)
    expect(tokenBySymbol('EURC')).toBe(EURC_TOKEN)
    expect(tokenBySymbol('nope')).toBe(USDC_TOKEN)
  })

  test('formatToken rounds to two places', () => {
    expect(formatToken(1_500_000n, USDC_TOKEN)).toBe('1.50')
    expect(formatToken(10_000n, USDC_TOKEN)).toBe('0.01')
    expect(formatToken(0n, USDC_TOKEN)).toBe('0.00')
    expect(formatToken(1_234_567n, USDC_TOKEN)).toBe('1.23')
    expect(formatToken(999_999n, USDC_TOKEN)).toBe('1.00')
    expect(formatToken(123_456_789n, USDC_TOKEN, 6)).toBe('123.456789')
  })

  test('parseTokenAmount accepts positive decimals the token can hold', () => {
    expect(parseTokenAmount('5', USDC_TOKEN)).toBe(5_000_000n)
    expect(parseTokenAmount('0.01', USDC_TOKEN)).toBe(10_000n)
    expect(parseTokenAmount('1.', USDC_TOKEN)).toBe(1_000_000n)
    expect(parseTokenAmount(' 2.5 ', USDC_TOKEN)).toBe(2_500_000n)
  })

  test('parseTokenAmount rejects zero, negatives, junk and too many decimals', () => {
    for (const bad of ['', '0', '0.0', '-1', 'abc', '1.2.3', '1e3', '0.0000001', '1,5']) {
      expect(parseTokenAmount(bad, USDC_TOKEN)).toBeNull()
    }
  })
})
