import { describe, expect, test } from 'bun:test'
import { computeStats, type EnvelopeLike } from '../src/lib/stats'

const NOW = 1_000_000
const env = (over: Partial<EnvelopeLike>): EnvelopeLike => ({
  totalAmount: 5_000_000n,
  remainingAmount: 5_000_000n,
  slots: 5,
  claimedCount: 0,
  expiry: BigInt(NOW + 3600),
  refunded: false,
  ...over,
})

describe('computeStats', () => {
  test('empty list is all zeros', () => {
    expect(computeStats([], NOW)).toEqual({
      envelopes: 0,
      open: 0,
      totalSent: 0n,
      unclaimed: 0n,
      claims: 0,
      slots: 0,
      claimRate: 0,
    })
  })

  test('adds up sent, unclaimed, and claim rate', () => {
    const stats = computeStats(
      [
        env({ claimedCount: 2, remainingAmount: 3_000_000n }),
        env({ claimedCount: 5, remainingAmount: 0n }),
      ],
      NOW,
    )
    expect(stats.totalSent).toBe(10_000_000n)
    expect(stats.unclaimed).toBe(3_000_000n)
    expect(stats.claims).toBe(7)
    expect(stats.slots).toBe(10)
    expect(stats.claimRate).toBe(70)
  })

  test('open means not refunded, not expired and not full', () => {
    const stats = computeStats(
      [
        env({}),
        env({ expiry: BigInt(NOW - 1) }),
        env({ claimedCount: 5 }),
        env({ refunded: true, remainingAmount: 0n }),
      ],
      NOW,
    )
    expect(stats.open).toBe(1)
    expect(stats.envelopes).toBe(4)
  })

  test('refunded envelopes no longer count as unclaimed money', () => {
    const stats = computeStats([env({ refunded: true, remainingAmount: 4_000_000n })], NOW)
    expect(stats.unclaimed).toBe(0n)
  })
})
