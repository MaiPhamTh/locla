import { keccak256, toBytes, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

/**
 * Kismet code helpers.
 *
 * A code looks like `LUCK-<id>-XXXX-XXXX-XXXX-XXXX`. The 16-character secret
 * (80 bits) never goes onchain. It derives two independent values:
 *  - a signing key whose address (claimSigner) is stored in the envelope
 *  - a seed whose hash is stored for Lucky envelopes
 */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const SECRET_LENGTH = 16

export function generateSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SECRET_LENGTH))
  return Array.from(bytes, (b) => ALPHABET[b & 31]).join('')
}

export function formatCode(id: bigint, secret: string): string {
  const groups = secret.match(/.{4}/g) ?? []
  return `LUCK-${id.toString()}-${groups.join('-')}`
}

export interface ParsedCode {
  id: bigint
  secret: string
}

/** Accepts a bare code or a full share link (the code sits after `#`). The legacy `LOC` prefix still parses. */
export function parseCode(input: string): ParsedCode | null {
  const raw = input.includes('#') ? (input.split('#').pop() ?? '') : input
  const match = /^\s*(?:LUCK|LOC)[-\s]+(\d{1,12})[-\s]+([A-Za-z0-9\s-]+?)\s*$/i.exec(raw)
  if (!match) return null
  const secret = match[2].toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (secret.length !== SECRET_LENGTH) return null
  for (const ch of secret) if (!ALPHABET.includes(ch)) return null
  return { id: BigInt(match[1]), secret }
}

export function deriveKeys(secret: string) {
  const privateKey = keccak256(toBytes(`locla/key/v1:${secret}`))
  const seed = keccak256(toBytes(`locla/seed/v1:${secret}`))
  const account = privateKeyToAccount(privateKey)
  return {
    account,
    claimSigner: account.address,
    seed,
    seedHash: keccak256(seed),
  }
}

export async function signClaim(params: {
  secret: string
  id: bigint
  recipient: Address
  chainId: number
  verifyingContract: Address
}): Promise<{ signature: Hex; seed: Hex }> {
  const { account, seed } = deriveKeys(params.secret)
  const signature = await account.signTypedData({
    domain: {
      name: 'LocLa',
      version: '1',
      chainId: params.chainId,
      verifyingContract: params.verifyingContract,
    },
    types: {
      Claim: [
        { name: 'envelopeId', type: 'uint256' },
        { name: 'recipient', type: 'address' },
      ],
    },
    primaryType: 'Claim',
    message: { envelopeId: params.id, recipient: params.recipient },
  })
  return { signature, seed }
}

/* ---- Local storage (this device only) ---- */

export interface ReceivedRecord {
  id: string
  amountRaw: string
  txHash: Hex
  at: number
}

const secretsKey = (owner: Address) => `locla:secrets:${owner.toLowerCase()}`
const receivedKey = (owner: Address) => `locla:received:${owner.toLowerCase()}`

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function saveSecret(owner: Address, id: bigint, secret: string) {
  const map = readJson<Record<string, string>>(secretsKey(owner), {})
  map[id.toString()] = secret
  localStorage.setItem(secretsKey(owner), JSON.stringify(map))
}

export function loadSecret(owner: Address, id: bigint): string | undefined {
  return readJson<Record<string, string>>(secretsKey(owner), {})[id.toString()]
}

export function saveReceived(owner: Address, record: ReceivedRecord) {
  const list = readJson<ReceivedRecord[]>(receivedKey(owner), [])
  if (list.some((r) => r.id === record.id)) return
  localStorage.setItem(receivedKey(owner), JSON.stringify([record, ...list].slice(0, 100)))
}

export function loadReceived(owner: Address): ReceivedRecord[] {
  return readJson<ReceivedRecord[]>(receivedKey(owner), [])
}

const createdKey = (id: bigint) => `locla:created:${id.toString()}`

/** Remembers the block an envelope was created in, so claim lookups can start there. */
export function saveCreatedBlock(id: bigint, block: bigint) {
  try {
    localStorage.setItem(createdKey(id), block.toString())
  } catch {
    // optional optimisation only
  }
}

export function loadCreatedBlock(id: bigint): bigint | undefined {
  try {
    const raw = localStorage.getItem(createdKey(id))
    return raw && /^\d+$/.test(raw) ? BigInt(raw) : undefined
  } catch {
    return undefined
  }
}
