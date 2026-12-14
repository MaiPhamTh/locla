import { describe, expect, test } from 'bun:test'
import { luckiestIndex, parseExplorerLogs, type ClaimRecord } from '../src/lib/claims'

const sample = {
  blockNumber: '0x4991098',
  data: '0x00000000000000000000000000000000000000000000000000000000000f4240',
  logIndex: '0xa',
  timeStamp: '0x6b1ec207',
  topics: [
    '0xc859311bc537fef52b70fbc36471c501efbf87e5a6e8fed2edf60453ddde3d5c',
    '0x0000000000000000000000000000000000000000000000000000000000000001',
    '0x000000000000000000000000744990b463bacd54683d2544dd3fa4af22d859ef',
    null,
  ],
  transactionHash: '0xb43dc04f517d661c5ac8d03f4c3af320a0d0e5815d7d4981be2d12dcdf770a89',
}

const claim = (amount: bigint, block: bigint): ClaimRecord => ({
  recipient: '0x744990b463bacd54683d2544dd3fa4af22d859ef',
  amount,
  txHash: sample.transactionHash as `0x${string}`,
  blockNumber: block,
  logIndex: 0,
  timestamp: 0,
})

describe('parseExplorerLogs', () => {
  test('decodes recipient, amount and block from an explorer log', () => {
    const [record] = parseExplorerLogs([sample])
    expect(record.recipient).toBe('0x744990b463bacd54683d2544dd3fa4af22d859ef')
    expect(record.amount).toBe(1_000_000n)
    expect(record.blockNumber).toBe(0x4991098n)
    expect(record.logIndex).toBe(10)
    expect(record.timestamp).toBe(0x6b1ec207)
  })

  test('orders claims by block then log index', () => {
    const later = { ...sample, blockNumber: '0x4991099', logIndex: '0x1' }
    const sameBlockEarlier = { ...sample, logIndex: '0x2' }
    const out = parseExplorerLogs([later, sample, sameBlockEarlier])
    expect(out.map((r) => [r.blockNumber, r.logIndex])).toEqual([
      [0x4991098n, 2],
      [0x4991098n, 10],
      [0x4991099n, 1],
    ])
  })

  test('skips logs without a recipient topic', () => {
    expect(parseExplorerLogs([{ ...sample, topics: [sample.topics[0], sample.topics[1], null, null] }])).toEqual([])
  })
})

describe('luckiestIndex', () => {
  test('is the largest payout of a lucky draw', () => {
    expect(luckiestIndex([claim(5n, 1n), claim(9n, 2n), claim(7n, 3n)], 1)).toBe(1)
  })

  test('a tie goes to the earliest claim', () => {
    expect(luckiestIndex([claim(9n, 1n), claim(9n, 2n)], 1)).toBe(0)
  })

  test('is -1 for equal split or fewer than two claims', () => {
    expect(luckiestIndex([claim(5n, 1n), claim(9n, 2n)], 0)).toBe(-1)
    expect(luckiestIndex([claim(5n, 1n)], 1)).toBe(-1)
  })
})
