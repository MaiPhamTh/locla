import type { Address } from 'viem'
import { kismetAbi } from './kismet-abi'

export { kismetAbi }

const rawAddress = import.meta.env.VITE_KISMET_ADDRESS as string | undefined
/** The Kismet v2 contract. Missing means v2 is not configured and only the first contract is used. */
export const KISMET_ADDRESS = (rawAddress && /^0x[0-9a-fA-F]{40}$/.test(rawAddress) ? rawAddress : undefined) as
  | Address
  | undefined

export const KIND = { Shared: 0, Locked: 1, PerCode: 2 } as const
export const SPLIT = { Equal: 0, Lucky: 1 } as const
export const STATE = { Active: 0, Cancelled: 1, Refunded: 2 } as const

/** Limits from the contract. Keep in sync with Kismet.sol. */
export const MAX_SLOTS = 500
export const MAX_CODES = 1000
export const MIN_WINDOW = 60
export const MAX_WINDOW = 86_400
export const MAX_BLESSING = 120

export interface KismetEnvelope {
  creator: Address
  kind: number
  split: number
  state: number
  slots: number
  claimedCount: number
  revokedCount: number
  token: Address
  window: number
  expiry: bigint
  firstClaimAt: bigint
  totalAmount: bigint
  remainingAmount: bigint
  claimSigner: Address
  lockedTo: Address
  seedHash: `0x${string}`
  codesRoot: `0x${string}`
  blessing: string
}

/** Mirrors the contract: after the first claim a Timed envelope also ends when its window runs out. */
export function effectiveExpiry(env: Pick<KismetEnvelope, 'expiry' | 'window' | 'firstClaimAt'>): bigint {
  if (env.window > 0 && env.firstClaimAt > 0n) {
    const windowEnd = env.firstClaimAt + BigInt(env.window)
    return windowEnd < env.expiry ? windowEnd : env.expiry
  }
  return env.expiry
}

export type KismetStatus = 'active' | 'expired' | 'full' | 'cancelled' | 'refunded' | 'empty'

export function kismetStatus(env: KismetEnvelope, nowSec: number): KismetStatus {
  if (env.state === STATE.Cancelled) return 'cancelled'
  if (env.state === STATE.Refunded) return 'refunded'
  const taken = env.claimedCount + env.revokedCount
  if (taken >= env.slots) return 'full'
  if (BigInt(nowSec) >= effectiveExpiry(env)) return env.remainingAmount > 0n ? 'expired' : 'empty'
  return 'active'
}

/** Expired and still holding money: anyone may send it back to the creator. */
export function isRefundable(env: KismetEnvelope, nowSec: number): boolean {
  return env.state === STATE.Active && env.remainingAmount > 0n && BigInt(nowSec) >= effectiveExpiry(env)
}

/** Creator can cancel while nobody has claimed. */
export function isCancellable(env: KismetEnvelope): boolean {
  return env.state === STATE.Active && env.claimedCount === 0
}
