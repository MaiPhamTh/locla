import { keccak256, toBytes, type Address, type Hex } from 'viem'
import { ALPHABET, SECRET_LENGTH, deriveKeys } from './loc'

/**
 * Recoverable codes.
 *
 * Instead of a random secret, an envelope code can be derived from a signature of a fixed
 * message by your wallet. Sign the same message on another device and you get the same
 * signature (standard wallets sign deterministically), so you can rebuild your codes.
 * Every rebuilt code is checked against the `claimSigner` stored onchain, so a wrong
 * guess is never shown as a match.
 *
 * The signature is the master secret: it stays in memory and is never stored or sent anywhere.
 */

/** How many positions around an envelope's place in your list are tried when restoring. */
export const RESTORE_WINDOW = 3

export function backupMessage(address: Address): string {
  return [
    'Kismet backup key v1',
    '',
    'Signing this lets Kismet recreate your envelope codes on any device.',
    'It is not a transaction and costs nothing.',
    'Never share the signature with anyone.',
    '',
    `Wallet: ${address.toLowerCase()}`,
  ].join('\n')
}

/** The n-th code secret for a wallet, from its backup signature. */
export function secretFromBackup(signature: Hex, index: number): string {
  const hash = keccak256(toBytes(`kismet/code/v1:${signature}:${index}`))
  const bytes = toBytes(hash)
  let secret = ''
  for (let i = 0; i < SECRET_LENGTH; i++) secret += ALPHABET[bytes[i] & 31]
  return secret
}

export interface RestorableEnvelope {
  id: bigint
  claimSigner: Address
}

/**
 * Finds the secrets for envelopes whose code is not saved on this device.
 * `envelopes` is in creation order (position 0 is the first envelope you ever created).
 */
export function restoreSecrets(signature: Hex, envelopes: RestorableEnvelope[]): Map<bigint, string> {
  const restored = new Map<bigint, string>()
  envelopes.forEach((env, position) => {
    const from = Math.max(0, position - RESTORE_WINDOW)
    for (let index = from; index <= position + RESTORE_WINDOW; index++) {
      const secret = secretFromBackup(signature, index)
      if (deriveKeys(secret).claimSigner.toLowerCase() === env.claimSigner.toLowerCase()) {
        restored.set(env.id, secret)
        return
      }
    }
  })
  return restored
}

/* ---- In-memory cache of the backup signature (one prompt per page load) ---- */

const cache = new Map<string, Hex>()

export async function getBackupSignature(
  address: Address,
  sign: (message: string) => Promise<Hex>,
): Promise<Hex> {
  const key = address.toLowerCase()
  const cached = cache.get(key)
  if (cached) return cached
  const signature = await sign(backupMessage(address))
  cache.set(key, signature)
  return signature
}

export function hasBackupCached(address: Address | undefined): boolean {
  return !!address && cache.has(address.toLowerCase())
}
