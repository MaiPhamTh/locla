import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Address } from 'viem'
import { arcTestnet } from 'viem/chains'
import { getUsdc } from '@/onchain-facts'
import type { Dict } from '@/i18n/dicts'
import { locLaAbi } from './locla-abi'

export { locLaAbi }

export const CHAIN_ID = arcTestnet.id

const rawAddress = import.meta.env.VITE_LOCLA_ADDRESS as string | undefined
export const LOCLA_ADDRESS = (rawAddress && /^0x[0-9a-fA-F]{40}$/.test(rawAddress) ? rawAddress : undefined) as
  | Address
  | undefined

const usdcFact = getUsdc(CHAIN_ID)
if (!usdcFact) throw new Error('USDC is not registered for Arc Testnet')
export const USDC_ADDRESS = usdcFact.address as Address
export const USDC_DECIMALS = usdcFact.decimals

export const MODE_EQUAL = 0
export const MODE_LUCKY = 1

export interface Envelope {
  creator: Address
  claimSigner: Address
  seedHash: `0x${string}`
  mode: number
  slots: number
  claimedCount: number
  expiry: bigint
  totalAmount: bigint
  remainingAmount: bigint
  refunded: boolean
  blessing: string
}

export type EnvelopeStatus = 'active' | 'expired' | 'full' | 'refunded' | 'empty'

export function envelopeStatus(env: Envelope, nowSec = Math.floor(Date.now() / 1000)): EnvelopeStatus {
  if (env.refunded) return 'refunded'
  if (env.claimedCount >= env.slots) return 'full'
  if (BigInt(nowSec) >= env.expiry) return env.remainingAmount > 0n ? 'expired' : 'empty'
  return 'active'
}

export function friendlyError(err: unknown, errors: Dict['errors']): string {
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return errors.rejected
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError)
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName
      if (name && name in errors && name !== 'rejected' && name !== 'generic') {
        return errors[name as keyof Dict['errors']]
      }
    }
    return err.shortMessage
  }
  return err instanceof Error ? err.message : errors.generic
}

/** Human-readable expiry for an envelope created now with the given lifetime. */
export function expiryLabel(days: number, locale: string): string {
  return formatDate(BigInt(Math.floor(Date.now() / 1000) + days * 86_400), locale)
}

export function shortAddress(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`
}

export function formatDate(sec: bigint, locale: string): string {
  return new Date(Number(sec) * 1000).toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
