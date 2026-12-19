import { describe, expect, test } from 'bun:test'
import { hashTypedData, type Address } from 'viem'
import {
  KIND,
  STATE,
  effectiveExpiry,
  isCancellable,
  isRefundable,
  kismetStatus,
  type KismetEnvelope,
} from '../src/lib/kismet'
import { CODE_PREFIX, formatCode, parseCode } from '../src/lib/loc'

const ZERO = '0x0000000000000000000000000000000000000000' as Address
const ZERO32 = `0x${'00'.repeat(32)}` as const

function env(patch: Partial<KismetEnvelope> = {}): KismetEnvelope {
  return {
    creator: ZERO,
    kind: KIND.Shared,
    split: 0,
    state: STATE.Active,
    slots: 3,
    claimedCount: 0,
    revokedCount: 0,
    token: ZERO,
    window: 0,
    expiry: 1_000n,
    firstClaimAt: 0n,
    totalAmount: 30_000n,
    remainingAmount: 30_000n,
    claimSigner: ZERO,
    lockedTo: ZERO,
    seedHash: ZERO32,
    codesRoot: ZERO32,
    blessing: '',
    ...patch,
  }
}

describe('effectiveExpiry (mirrors the contract)', () => {
  test('without a window it is the expiry', () => {
    expect(effectiveExpiry(env())).toBe(1_000n)
  })
  test('a window that has not started yet does not shorten it', () => {
    expect(effectiveExpiry(env({ window: 300, firstClaimAt: 0n }))).toBe(1_000n)
  })
  test('after the first claim the window can end it sooner', () => {
    expect(effectiveExpiry(env({ window: 300, firstClaimAt: 500n }))).toBe(800n)
  })
  test('the absolute expiry still caps a long window', () => {
    expect(effectiveExpiry(env({ window: 3_600, firstClaimAt: 500n }))).toBe(1_000n)
  })
})

describe('status helpers', () => {
  test('active, expired, full, cancelled, refunded', () => {
    expect(kismetStatus(env(), 999)).toBe('active')
    expect(kismetStatus(env(), 1_000)).toBe('expired')
    expect(kismetStatus(env({ remainingAmount: 0n }), 1_000)).toBe('empty')
    expect(kismetStatus(env({ claimedCount: 3 }), 10)).toBe('full')
    expect(kismetStatus(env({ claimedCount: 1, revokedCount: 2 }), 10)).toBe('full')
    expect(kismetStatus(env({ state: STATE.Cancelled }), 10)).toBe('cancelled')
    expect(kismetStatus(env({ state: STATE.Refunded }), 10)).toBe('refunded')
  })
  test('refundable only when expired, active and holding money', () => {
    expect(isRefundable(env(), 999)).toBe(false)
    expect(isRefundable(env(), 1_000)).toBe(true)
    expect(isRefundable(env({ remainingAmount: 0n }), 2_000)).toBe(false)
    expect(isRefundable(env({ state: STATE.Refunded }), 2_000)).toBe(false)
    expect(isRefundable(env({ window: 60, firstClaimAt: 100n }), 160)).toBe(true)
  })
  test('cancellable only while nobody has claimed', () => {
    expect(isCancellable(env())).toBe(true)
    expect(isCancellable(env({ claimedCount: 1 }))).toBe(false)
    expect(isCancellable(env({ state: STATE.Cancelled }))).toBe(false)
  })
})

describe('codes', () => {
  const secret = 'ABCDEFGHJKLMNPQR'
  test('v2 codes use the KSM prefix and v1 codes keep LUCK', () => {
    expect(CODE_PREFIX).toEqual({ 1: 'LUCK', 2: 'KSM' })
    expect(formatCode(12n, secret, 2)).toBe('KSM-12-ABCD-EFGH-JKLM-NPQR')
    expect(formatCode(12n, secret)).toBe('LUCK-12-ABCD-EFGH-JKLM-NPQR')
  })
  test('parseCode tells the contracts apart, including old LOC codes', () => {
    expect(parseCode('KSM-12-ABCD-EFGH-JKLM-NPQR')).toMatchObject({ version: 2, id: 12n, secret })
    expect(parseCode('LUCK-12-ABCD-EFGH-JKLM-NPQR')).toMatchObject({ version: 1, id: 12n })
    expect(parseCode('LOC-7-ABCD-EFGH-JKLM-NPQR')).toMatchObject({ version: 1, id: 7n })
    expect(parseCode('https://x.app/#KSM-12-ABCD-EFGH-JKLM-NPQR&t=diwali')).toMatchObject({ version: 2, occasion: 'diwali' })
  })
  test('a bare KSM-<id> is a wallet-reserved envelope with no secret', () => {
    expect(parseCode('KSM-42')).toMatchObject({ version: 2, id: 42n, secret: '' })
    expect(parseCode('LUCK-42')).toBeNull()
  })
  test('bad secrets are rejected', () => {
    expect(parseCode('KSM-12-ABCD-EFGH-JKLM')).toBeNull()
    expect(parseCode('KSM-12-0000-1111-IIII-OOOO')).toBeNull()
  })
})

describe('claim typed data', () => {
  test('the v2 domain differs from v1, so a v1 signature cannot be replayed', () => {
    const base = {
      types: { Claim: [{ name: 'envelopeId', type: 'uint256' }, { name: 'recipient', type: 'address' }] },
      primaryType: 'Claim' as const,
      message: { envelopeId: 1n, recipient: '0x1111111111111111111111111111111111111111' as Address },
    }
    const verifyingContract = '0x2222222222222222222222222222222222222222' as Address
    const v1 = hashTypedData({ ...base, domain: { name: 'LocLa', version: '1', chainId: 5042002, verifyingContract } })
    const v2 = hashTypedData({ ...base, domain: { name: 'Kismet', version: '2', chainId: 5042002, verifyingContract } })
    expect(v1).not.toBe(v2)
  })
})
