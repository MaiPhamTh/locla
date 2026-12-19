import { keccak256, toBytes, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { occasionFromParams, type OccasionId } from './occasions'

/**
 * Kismet code helpers.
 *
 * A code looks like `LUCK-<id>-XXXX-XXXX-XXXX-XXXX`. The 16-character secret
 * (80 bits) never goes onchain. It derives two independent values:
 *  - a signing key whose address (claimSigner) is stored in the envelope
 *  - a seed whose hash is stored for Lucky envelopes
 */

export const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const SECRET_LENGTH = 16

export function generateSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SECRET_LENGTH))
  return Array.from(bytes, (b) => ALPHABET[b & 31]).join('')
}

/** Which contract an envelope lives on. Envelope ids restart at 1 on each contract, so the code says which one. */
export type ContractVersion = 1 | 2

export const CODE_PREFIX: Record<ContractVersion, string> = { 1: 'LUCK', 2: 'KSM' }

export function formatCode(id: bigint, secret: string, version: ContractVersion = 1): string {
  const groups = secret.match(/.{4}/g) ?? []
  return `${CODE_PREFIX[version]}-${id.toString()}-${groups.join('-')}`
}

export interface ParsedCode {
  version: ContractVersion
  id: bigint
  secret: string
  /** Template carried by the share link (`&t=diwali`). Missing means the classic envelope. */
  occasion?: OccasionId
}

/** Accepts a bare code or a full share link (the code sits after `#`). The legacy `LOC` prefix still parses. */
export function parseCode(input: string): ParsedCode | null {
  const fragment = input.includes('#') ? (input.split('#').pop() ?? '') : input
  const [raw, ...params] = fragment.split('&')
  const occasion = occasionFromParams(params)

  // A Kismet v2 envelope reserved for one wallet needs no secret: its code is just `KSM-<id>`.
  const bare = /^\s*KSM[-\s]+(\d{1,12})\s*$/i.exec(raw)
  if (bare) return { version: 2, id: BigInt(bare[1]), secret: '', occasion }

  const match = /^\s*(KSM|LUCK|LOC)[-\s]+(\d{1,12})[-\s]+([A-Za-z0-9\s-]+?)\s*$/i.exec(raw)
  if (!match) return null
  const secret = match[3].toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (secret.length !== SECRET_LENGTH) return null
  for (const ch of secret) if (!ALPHABET.includes(ch)) return null
  return {
    version: match[1].toUpperCase() === 'KSM' ? 2 : 1,
    id: BigInt(match[2]),
    secret,
    occasion,
  }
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
  version?: ContractVersion
  secret: string
  id: bigint
  recipient: Address
  chainId: number
  verifyingContract: Address
}): Promise<{ signature: Hex; seed: Hex }> {
  const { account, seed } = deriveKeys(params.secret)
  const signature = await account.signTypedData({
    domain: {
      name: params.version === 2 ? 'Kismet' : 'LocLa',
      version: params.version === 2 ? '2' : '1',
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
  /** Which contract it came from. Missing means the first contract. */
  v?: ContractVersion
  /** Token symbol, so amounts show in the right currency. Missing means USDC. */
  symbol?: string
  amountRaw: string
  txHash: Hex
  at: number
}

const secretsKey = (owner: Address, version: ContractVersion = 1) =>
  `${version === 2 ? 'kismet' : 'locla'}:secrets:${owner.toLowerCase()}`
const receivedKey = (owner: Address) => `locla:received:${owner.toLowerCase()}`

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function saveSecret(owner: Address, id: bigint, secret: string, version: ContractVersion = 1) {
  const map = readJson<Record<string, string>>(secretsKey(owner, version), {})
  map[id.toString()] = secret
  localStorage.setItem(secretsKey(owner, version), JSON.stringify(map))
}

export function loadSecret(owner: Address, id: bigint, version: ContractVersion = 1): string | undefined {
  return readJson<Record<string, string>>(secretsKey(owner, version), {})[id.toString()]
}

export function saveReceived(owner: Address, record: ReceivedRecord) {
  const list = readJson<ReceivedRecord[]>(receivedKey(owner), [])
  if (list.some((r) => r.id === record.id && (r.v ?? 1) === (record.v ?? 1))) return
  localStorage.setItem(receivedKey(owner), JSON.stringify([record, ...list].slice(0, 100)))
}

export function loadReceived(owner: Address): ReceivedRecord[] {
  return readJson<ReceivedRecord[]>(receivedKey(owner), [])
}

const createdKey = (id: bigint, version: ContractVersion = 1) =>
  `${version === 2 ? 'kismet' : 'locla'}:created:${id.toString()}`

/** Remembers the block an envelope was created in, so claim lookups can start there. */
export function saveCreatedBlock(id: bigint, block: bigint, version: ContractVersion = 1) {
  try {
    localStorage.setItem(createdKey(id, version), block.toString())
  } catch {
    // optional optimisation only
  }
}

export function loadCreatedBlock(id: bigint, version: ContractVersion = 1): bigint | undefined {
  try {
    const raw = localStorage.getItem(createdKey(id, version))
    return raw && /^\d+$/.test(raw) ? BigInt(raw) : undefined
  } catch {
    return undefined
  }
}

/** Secrets of a one-code-per-person envelope, kept on this device so you can copy links again later. */
export function saveGiftSecrets(owner: Address, id: bigint, secrets: string[]) {
  try {
    localStorage.setItem(`kismet:gift:${owner.toLowerCase()}:${id.toString()}`, JSON.stringify(secrets))
  } catch {
    // The links are also shown right away and in the CSV, so losing this is not fatal.
  }
}

export function loadGiftSecrets(owner: Address, id: bigint): string[] {
  return readJson<string[]>(`kismet:gift:${owner.toLowerCase()}:${id.toString()}`, [])
}
