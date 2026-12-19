import { useEffect, useMemo, useRef } from 'react'
import { useAccount, useReadContract, useReadContracts } from 'wagmi'
import { toast } from 'sonner'
import type { Address } from 'viem'
import { CHAIN_ID, LOCLA_ADDRESS, locLaAbi } from '@/lib/locla'
import { KISMET_ADDRESS, kismetAbi } from '@/lib/kismet'
import { t } from '@/i18n'

const POLL_MS = 20_000
const seenKey = (owner: Address) => `locla:seen:${owner.toLowerCase()}`

function loadSeen(owner: Address): Record<string, number> | null {
  try {
    const raw = localStorage.getItem(seenKey(owner))
    return raw ? (JSON.parse(raw) as Record<string, number>) : null
  } catch {
    return null
  }
}

function saveSeen(owner: Address, seen: Record<string, number>) {
  try {
    localStorage.setItem(seenKey(owner), JSON.stringify(seen))
  } catch {
    // notifications still work for this session
  }
}

/**
 * Watches the envelopes you sent and tells you when someone claims one.
 * `viewing` is true while the "My envelopes" tab is open, so nothing counts as unseen there.
 */
export function useClaimNotifications(viewing: boolean): { unseen: number } {
  const { address } = useAccount()
  const notified = useRef<Record<string, number> | null>(null)

  const idsQuery = useReadContract({
    address: LOCLA_ADDRESS,
    abi: locLaAbi,
    functionName: 'envelopesOf',
    args: address ? [address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address && !!LOCLA_ADDRESS, refetchInterval: POLL_MS },
  })
  const ids = useMemo(() => idsQuery.data ?? [], [idsQuery.data])

  const envsQuery = useReadContracts({
    contracts: ids.map((id) => ({
      address: LOCLA_ADDRESS!,
      abi: locLaAbi,
      functionName: 'getEnvelope' as const,
      args: [id] as const,
      chainId: CHAIN_ID,
    })),
    query: { enabled: ids.length > 0 && !!LOCLA_ADDRESS, refetchInterval: POLL_MS },
  })
  const results = envsQuery.data

  // The current contract (v2). Its envelopes are tracked under "2:<id>" so ids never collide with the first contract.
  const ids2Query = useReadContract({
    address: KISMET_ADDRESS,
    abi: kismetAbi,
    functionName: 'envelopesOf',
    args: address ? [address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address && !!KISMET_ADDRESS, refetchInterval: POLL_MS },
  })
  const ids2 = useMemo(() => ids2Query.data ?? [], [ids2Query.data])
  const envs2Query = useReadContracts({
    contracts: ids2.map((id) => ({
      address: KISMET_ADDRESS!,
      abi: kismetAbi,
      functionName: 'getEnvelope' as const,
      args: [id] as const,
      chainId: CHAIN_ID,
    })),
    query: { enabled: ids2.length > 0 && !!KISMET_ADDRESS, refetchInterval: POLL_MS },
  })
  const results2 = envs2Query.data

  const envelopes = useMemo(() => {
    const out: { id: string; label: string; claimed: number; slots: number }[] = []
    if (results && results.length === ids.length) {
      ids.forEach((id, i) => {
        const env = results[i]?.result
        if (env) out.push({ id: id.toString(), label: id.toString(), claimed: env.claimedCount, slots: env.slots })
      })
    }
    if (results2 && results2.length === ids2.length) {
      ids2.forEach((id, i) => {
        const env = results2[i]?.result
        if (env) out.push({ id: `2:${id.toString()}`, label: id.toString(), claimed: env.claimedCount, slots: env.slots })
      })
    }
    return out
  }, [ids, results, ids2, results2])

  // Side effects only: remember what you have seen, and announce new claims while the app is open.
  useEffect(() => {
    if (!address || envelopes.length === 0) return
    const counts = Object.fromEntries(envelopes.map((e) => [e.id, e.claimed]))
    const seen = loadSeen(address)

    if (viewing || !seen) {
      // On the tab, or first run on this device: everything so far counts as seen.
      saveSeen(address, counts)
    } else if (notified.current) {
      for (const env of envelopes) {
        if (env.claimed > (notified.current[env.id] ?? env.claimed)) {
          toast.success(t.notify.claimed(env.label, env.claimed, env.slots))
        }
      }
    }
    notified.current = counts
  }, [address, envelopes, viewing])

  // Derived while rendering: claims beyond what you last saw.
  let unseen = 0
  if (address && !viewing && envelopes.length > 0) {
    const seen = loadSeen(address)
    if (seen) {
      for (const env of envelopes) unseen += Math.max(0, env.claimed - (seen[env.id] ?? 0))
    }
  }
  return { unseen }
}
