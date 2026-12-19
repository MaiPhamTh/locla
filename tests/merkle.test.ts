import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { Address, Hex } from 'viem'
import { buildTree, claimData, leafHash, proofFor, sortLeaves, verifyProof, type CodeLeaf } from '../src/lib/merkle'

interface Vector {
  count: number
  signers: Address[]
  amounts: string[]
  leaves: Hex[]
  root: Hex
  proofs: Hex[][]
}

const vectors = JSON.parse(readFileSync(new URL('../contracts/test/vectors/merkle.json', import.meta.url), 'utf8')) as Vector[]
const leavesOf = (v: Vector): CodeLeaf[] => v.signers.map((signer, i) => ({ signer, amount: BigInt(v.amounts[i]) }))

describe('shared vectors (the Solidity tests check the same file)', () => {
  for (const v of vectors) {
    test(`${v.count} codes: root, leaves and every proof match`, () => {
      const leaves = leavesOf(v)
      const tree = buildTree(leaves)
      expect(tree.root).toBe(v.root)
      expect(leaves.map(leafHash)).toEqual(v.leaves)
      leaves.forEach((_, i) => {
        expect(proofFor(tree, i)).toEqual(v.proofs[i])
        expect(verifyProof(v.proofs[i], v.root, v.leaves[i])).toBe(true)
      })
    })
  }

  test('a proof for one code does not work for another amount', () => {
    const v = vectors.find((x) => x.count === 5)!
    const wrong = leafHash({ signer: v.signers[0], amount: BigInt(v.amounts[0]) + 1n })
    expect(verifyProof(v.proofs[0], v.root, wrong)).toBe(false)
  })

  test('proofs stay within the contract limit of 10 siblings even for 1,000 codes', () => {
    const leaves = sortLeaves(
      Array.from({ length: 1000 }, (_, i) => ({ signer: `0x${(i + 1).toString(16).padStart(40, '0')}` as Address, amount: 10_000n })),
    )
    const tree = buildTree(leaves)
    const longest = Math.max(...leaves.map((_, i) => proofFor(tree, i).length))
    expect(longest).toBeLessThanOrEqual(10)
  })
})

describe('helpers', () => {
  test('sortLeaves orders ascending and rejects duplicates', () => {
    const a = `0x${'00'.repeat(19)}02` as Address
    const b = `0x${'00'.repeat(19)}01` as Address
    expect(sortLeaves([{ signer: a, amount: 1n }, { signer: b, amount: 1n }]).map((l) => l.signer)).toEqual([b, a])
    expect(() => sortLeaves([{ signer: a, amount: 1n }, { signer: a, amount: 2n }])).toThrow('Duplicate')
  })

  test('claimData returns the amount and a proof that verifies', () => {
    const v = vectors.find((x) => x.count === 13)!
    const data = claimData(leavesOf(v), v.signers[7])!
    expect(data.amount).toBe(BigInt(v.amounts[7]))
    expect(verifyProof(data.proof, v.root, v.leaves[7])).toBe(true)
    expect(claimData(leavesOf(v), `0x${'11'.repeat(20)}`)).toBeNull()
  })

  test('a single code has an empty proof and the root is its leaf', () => {
    const v = vectors.find((x) => x.count === 1)!
    expect(v.proofs[0]).toEqual([])
    expect(v.root).toBe(v.leaves[0])
  })

  test('an empty list is rejected', () => {
    expect(() => buildTree([])).toThrow()
  })
})
