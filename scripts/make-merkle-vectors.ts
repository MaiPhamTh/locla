/**
 * Writes the shared Merkle vectors that both the Solidity tests and the TypeScript tests check.
 *   bun scripts/make-merkle-vectors.ts
 * The addresses and amounts are fixed, so the output is stable.
 */
import { writeFileSync } from 'node:fs'
import { getAddress, keccak256, toBytes } from 'viem'
import { buildTree, leafHash, proofFor, sortLeaves, type CodeLeaf } from '../src/lib/merkle'

const COUNTS = [1, 2, 3, 5, 8, 13, 100]

function leavesFor(count: number): CodeLeaf[] {
  const leaves: CodeLeaf[] = []
  for (let i = 0; i < count; i++) {
    const signer = getAddress(`0x${keccak256(toBytes(`kismet-vector-${count}-${i}`)).slice(26)}`)
    leaves.push({ signer, amount: BigInt(10_000 * (i + 1)) })
  }
  return sortLeaves(leaves)
}

const vectors = COUNTS.map((count) => {
  const leaves = leavesFor(count)
  const tree = buildTree(leaves)
  return {
    count,
    signers: leaves.map((l) => l.signer),
    amounts: leaves.map((l) => l.amount.toString()),
    leaves: leaves.map(leafHash),
    root: tree.root,
    proofs: leaves.map((_, i) => proofFor(tree, i)),
  }
})

const target = new URL('../contracts/test/vectors/merkle.json', import.meta.url)
writeFileSync(target, `${JSON.stringify(vectors, null, 2)}\n`)
console.log(`Wrote ${vectors.length} vectors to contracts/test/vectors/merkle.json`)
