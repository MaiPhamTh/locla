import { concat, encodeAbiParameters, hexToBigInt, keccak256, type Address, type Hex } from 'viem'

/**
 * The per-person code tree used by the Kismet v2 contract. It must match the contract byte for byte:
 *  - a leaf is keccak256(keccak256(abi.encode(signer, amount)))
 *  - two nodes are combined as keccak256(smaller ++ larger)
 *  - nodes are paired from the left (0 with 1, 2 with 3, ...) and a lone last node moves up unchanged
 *  - leaves are in the order the signers were submitted (ascending addresses)
 * The shared vectors in contracts/test/vectors/merkle.json are checked by both Solidity and TypeScript.
 */

export interface CodeLeaf {
  signer: Address
  amount: bigint
}

export function leafHash({ signer, amount }: CodeLeaf): Hex {
  return keccak256(keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint128' }], [signer, amount])))
}

export function hashPair(a: Hex, b: Hex): Hex {
  return hexToBigInt(a) <= hexToBigInt(b) ? keccak256(concat([a, b])) : keccak256(concat([b, a]))
}

/** The contract requires signers in strictly ascending order, so sort before building. */
export function sortLeaves(leaves: CodeLeaf[]): CodeLeaf[] {
  const sorted = [...leaves].sort((x, y) => (hexToBigInt(x.signer) < hexToBigInt(y.signer) ? -1 : hexToBigInt(x.signer) > hexToBigInt(y.signer) ? 1 : 0))
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].signer.toLowerCase() === sorted[i - 1].signer.toLowerCase()) throw new Error('Duplicate code signer')
  }
  return sorted
}

export interface CodeTree {
  root: Hex
  /** levels[0] are the leaves, the last level is the single root. */
  levels: Hex[][]
}

export function buildTree(leaves: CodeLeaf[]): CodeTree {
  if (leaves.length === 0) throw new Error('A code tree needs at least one code')
  const levels: Hex[][] = [leaves.map(leafHash)]
  while (levels[levels.length - 1].length > 1) {
    const level = levels[levels.length - 1]
    const next: Hex[] = []
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? hashPair(level[i], level[i + 1]) : level[i])
    levels.push(next)
  }
  return { root: levels[levels.length - 1][0], levels }
}

/** The sibling hashes needed to prove the leaf at `index`. A node with no sibling contributes nothing. */
export function proofFor(tree: CodeTree, index: number): Hex[] {
  const proof: Hex[] = []
  let position = index
  for (let depth = 0; depth < tree.levels.length - 1; depth++) {
    const level = tree.levels[depth]
    const sibling = position ^ 1
    if (sibling < level.length) proof.push(level[sibling])
    position = Math.floor(position / 2)
  }
  return proof
}

/** Same check as OpenZeppelin's MerkleProof.verify, for tests and for catching bad data before sending a transaction. */
export function verifyProof(proof: Hex[], root: Hex, leaf: Hex): boolean {
  return proof.reduce((computed, sibling) => hashPair(computed, sibling), leaf) === root
}

/** Finds a code in a published list and returns everything the contract needs to pay it out. */
export function claimData(leaves: CodeLeaf[], signer: Address): { amount: bigint; proof: Hex[] } | null {
  const index = leaves.findIndex((leaf) => leaf.signer.toLowerCase() === signer.toLowerCase())
  if (index < 0) return null
  return { amount: leaves[index].amount, proof: proofFor(buildTree(leaves), index) }
}
