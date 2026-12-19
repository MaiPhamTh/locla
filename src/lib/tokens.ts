import type { Address } from 'viem'
import { getUsdc } from '@/onchain-facts'
import { CHAIN_ID } from './locla'

/**
 * Tokens Kismet v2 accepts. The contract's allowlist is fixed when it is deployed, so this list must
 * match the constructor arguments (USDC and EURC on Arc Testnet).
 */
export interface TokenInfo {
  symbol: 'USDC' | 'EURC'
  address: Address
  decimals: number
}

const usdcFact = getUsdc(CHAIN_ID)
if (!usdcFact) throw new Error('USDC is not registered for Arc Testnet')

export const USDC_TOKEN: TokenInfo = { symbol: 'USDC', address: usdcFact.address as Address, decimals: usdcFact.decimals }

// EURC on Arc Testnet, from Circle's EURC contract address list. It has 6 decimals.
export const EURC_TOKEN: TokenInfo = {
  symbol: 'EURC',
  address: '0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a',
  decimals: 6,
}

export const TOKENS: TokenInfo[] = [USDC_TOKEN, EURC_TOKEN]

export function tokenByAddress(address: string | undefined): TokenInfo {
  return TOKENS.find((t) => t.address.toLowerCase() === address?.toLowerCase()) ?? USDC_TOKEN
}

export function tokenBySymbol(symbol: string | undefined): TokenInfo {
  return TOKENS.find((t) => t.symbol === symbol) ?? USDC_TOKEN
}

/** Raw base units to a plain decimal string, for example 1_500_000n to "1.50". */
export function formatToken(raw: bigint, token: TokenInfo, places = 2): string {
  const base = 10n ** BigInt(token.decimals)
  const scale = 10n ** BigInt(Math.max(0, token.decimals - places))
  const rounded = (raw + scale / 2n) / scale
  const whole = rounded / 10n ** BigInt(places)
  const fraction = (rounded % 10n ** BigInt(places)).toString().padStart(places, '0')
  void base
  return places === 0 ? whole.toString() : `${whole.toString()}.${fraction}`
}

/** A user-typed decimal string to base units. Returns null for anything that is not a positive amount the token can hold. */
export function parseTokenAmount(value: string, token: TokenInfo): bigint | null {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(value.trim())
  if (!match) return null
  const fraction = match[2] ?? ''
  if (fraction.length > token.decimals) return null
  const raw = BigInt(match[1]) * 10n ** BigInt(token.decimals) + BigInt(fraction.padEnd(token.decimals, '0') || '0')
  return raw > 0n ? raw : null
}
