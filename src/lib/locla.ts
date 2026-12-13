import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Address } from 'viem'
import { arcTestnet } from 'viem/chains'
import { getUsdc } from '@/onchain-facts'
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

const MESSAGES: Record<string, string> = {
  EnvelopeNotFound: 'Không tìm thấy bao lì xì này. Kiểm tra lại mã nhé.',
  AlreadyClaimed: 'Ví này đã nhận bao này rồi.',
  EnvelopeExpired: 'Bao lì xì đã hết hạn.',
  NoSlotsRemaining: 'Bao lì xì đã được nhận hết.',
  AlreadyRefunded: 'Bao này đã được hoàn tiền.',
  InvalidSignature: 'Mã không khớp với bao lì xì này.',
  InvalidSeed: 'Mã không khớp với bao lì xì này.',
  NotCreator: 'Chỉ người tạo bao mới hoàn tiền được.',
  EnvelopeNotExpired: 'Chưa hết hạn nên chưa hoàn tiền được.',
  NothingToRefund: 'Không còn tiền để hoàn.',
  InsufficientAmount: 'Mỗi suất cần tối thiểu 0.01 USDC.',
  InvalidSlots: 'Số suất phải từ 1 đến 500.',
  InvalidExpiry: 'Hạn dùng không hợp lệ (tối đa 365 ngày).',
  BlessingTooLong: 'Lời chúc quá dài (tối đa 120 byte).',
}

export function friendlyError(err: unknown): string {
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return 'Bạn đã huỷ yêu cầu trong ví.'
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError)
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName
      if (name && MESSAGES[name]) return MESSAGES[name]
    }
    return err.shortMessage
  }
  return err instanceof Error ? err.message : 'Có lỗi xảy ra, thử lại nhé.'
}

export function shortAddress(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`
}

export function formatDate(sec: bigint): string {
  return new Date(Number(sec) * 1000).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
