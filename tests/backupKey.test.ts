import { describe, expect, test } from 'bun:test'
import { ALPHABET, SECRET_LENGTH, deriveKeys } from '../src/lib/loc'
import { backupMessage, restoreSecrets, secretFromBackup, getBackupSignature } from '../src/lib/backupKey'

const SIG_A = `0x${'ab'.repeat(65)}` as const
const SIG_B = `0x${'cd'.repeat(65)}` as const
const WALLET = '0x1111111111111111111111111111111111111111'

describe('secretFromBackup', () => {
  test('is deterministic and shaped like a code secret', () => {
    const a = secretFromBackup(SIG_A, 4)
    expect(a).toBe(secretFromBackup(SIG_A, 4))
    expect(a).toHaveLength(SECRET_LENGTH)
    for (const ch of a) expect(ALPHABET.includes(ch)).toBe(true)
  })

  test('differs by index and by signature', () => {
    expect(secretFromBackup(SIG_A, 0)).not.toBe(secretFromBackup(SIG_A, 1))
    expect(secretFromBackup(SIG_A, 0)).not.toBe(secretFromBackup(SIG_B, 0))
  })
})

describe('restoreSecrets', () => {
  const envelopeFor = (sig: typeof SIG_A, index: number, id: bigint) => ({
    id,
    claimSigner: deriveKeys(secretFromBackup(sig, index)).claimSigner,
  })

  test('restores every envelope created with the same backup signature', () => {
    const envs = [envelopeFor(SIG_A, 0, 7n), envelopeFor(SIG_A, 1, 9n), envelopeFor(SIG_A, 2, 12n)]
    const restored = restoreSecrets(SIG_A, envs)
    expect(restored.get(7n)).toBe(secretFromBackup(SIG_A, 0))
    expect(restored.get(9n)).toBe(secretFromBackup(SIG_A, 1))
    expect(restored.get(12n)).toBe(secretFromBackup(SIG_A, 2))
  })

  test('tolerates a small position shift', () => {
    // The envelope was created as index 2 but sits at position 0 of the list.
    const restored = restoreSecrets(SIG_A, [envelopeFor(SIG_A, 2, 5n)])
    expect(restored.get(5n)).toBe(secretFromBackup(SIG_A, 2))
  })

  test('never returns a code that does not match the onchain signer', () => {
    const envs = [envelopeFor(SIG_A, 0, 1n)]
    expect(restoreSecrets(SIG_B, envs).size).toBe(0)
  })

  test('skips envelopes that used a random code', () => {
    const random = { id: 3n, claimSigner: deriveKeys('RANDOMSECRET2345').claimSigner }
    expect(restoreSecrets(SIG_A, [random]).size).toBe(0)
  })
})

describe('backup signature', () => {
  test('the message names the wallet and says it is not a transaction', () => {
    const msg = backupMessage(WALLET)
    expect(msg).toContain(WALLET)
    expect(msg).toContain('not a transaction')
  })

  test('is requested once per wallet and then cached', async () => {
    let calls = 0
    const sign = async () => {
      calls++
      return SIG_A
    }
    const wallet = '0x2222222222222222222222222222222222222222'
    await getBackupSignature(wallet, sign)
    await getBackupSignature(wallet, sign)
    expect(calls).toBe(1)
  })
})
