import { useState } from 'react'
import { useAccount, usePublicClient, useReadContract, useReadContracts, useSignMessage, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { Inbox, KeyRound, Undo2, Users } from 'lucide-react'
import {
  CHAIN_ID,
  LOCLA_ADDRESS,
  MODE_LUCKY,
  envelopeStatus,
  formatDate,
  friendlyError,
  locLaAbi,
  type EnvelopeStatus,
} from '@/lib/locla'
import { getBackupSignature, restoreSecrets } from '@/lib/backupKey'
import { loadSecret, saveSecret } from '@/lib/loc'
import { loadOccasion } from '@/lib/occasions'
import { usdc, useUsdc } from '@/hooks/useUsdc'
import { computeStats, nowSeconds } from '@/lib/stats'
import { LOCALE, t } from '@/i18n'
import { ClaimsList } from './ClaimsList'
import { CodeCard } from './CodeCard'
import { SenderStats } from './SenderStats'
import { Card, GhostButton, PrimaryButton } from './ui'

const STATUS_CLS: Record<EnvelopeStatus, string> = {
  active: 'bg-success-soft text-success',
  full: 'bg-warn-soft text-fg',
  expired: 'bg-danger-soft text-accent',
  refunded: 'bg-surface-strong text-fg-muted',
  empty: 'bg-surface-strong text-fg-muted',
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-surface-muted px-4 py-8 text-center">
      <Inbox size={26} aria-hidden className="text-fg-muted" />
      <p className="max-w-xs text-sm text-fg-muted">{text}</p>
    </div>
  )
}

export function MyEnvelopes() {
  const { address, isConnected } = useAccount()
  const { setOpen } = useModal()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const { signMessageAsync } = useSignMessage()
  const [restoring, setRestoring] = useState(false)
  const [, setRestoredTick] = useState(0)
  const { refetch: refetchBalance } = useUsdc()
  const [openId, setOpenId] = useState<bigint | null>(null)
  const [claimsId, setClaimsId] = useState<bigint | null>(null)
  const [refunding, setRefunding] = useState<bigint | null>(null)

  const idsQuery = useReadContract({
    address: LOCLA_ADDRESS,
    abi: locLaAbi,
    functionName: 'envelopesOf',
    args: address ? [address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address && !!LOCLA_ADDRESS },
  })
  const ids = idsQuery.data ? [...idsQuery.data].reverse() : []

  const envsQuery = useReadContracts({
    contracts: ids.map((id) => ({
      address: LOCLA_ADDRESS!,
      abi: locLaAbi,
      functionName: 'getEnvelope' as const,
      args: [id] as const,
      chainId: CHAIN_ID,
    })),
    query: { enabled: ids.length > 0 && !!LOCLA_ADDRESS, refetchInterval: 12_000 },
  })

  const refund = async (id: bigint) => {
    if (!LOCLA_ADDRESS || !publicClient) return
    setRefunding(id)
    try {
      const hash = await writeContractAsync({
        address: LOCLA_ADDRESS,
        abi: locLaAbi,
        functionName: 'refund',
        args: [id],
        chainId: CHAIN_ID,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.mine.refundFailed)
      toast.success(t.mine.refundOk)
      await Promise.all([envsQuery.refetch(), refetchBalance()])
    } catch (err) {
      toast.error(friendlyError(err, t.errors))
    } finally {
      setRefunding(null)
    }
  }

  const restore = async () => {
    if (!address) return
    setRestoring(true)
    try {
      const signature = await getBackupSignature(address, (message) => signMessageAsync({ message }))
      const byId = new Map<bigint, `0x${string}`>()
      ids.forEach((id, i) => {
        const env = envsQuery.data?.[i]?.result
        if (env) byId.set(id, env.claimSigner)
      })
      // Creation order is the order the contract returned them in.
      const ordered = (idsQuery.data ?? []).flatMap((id) => {
        const claimSigner = byId.get(id)
        return claimSigner ? [{ id, claimSigner }] : []
      })
      const restored = restoreSecrets(signature, ordered)
      for (const [id, secret] of restored) saveSecret(address, id, secret)
      setRestoredTick((n) => n + 1)
      if (restored.size > 0) toast.success(t.mine.restoredOk(restored.size))
      else toast.info(t.mine.restoredNone)
    } catch (err) {
      toast.error(friendlyError(err, t.errors) || t.mine.restoreFailed)
    } finally {
      setRestoring(false)
    }
  }

  if (!isConnected || !address) {
    return (
      <Card className="space-y-4 text-center">
        <p className="text-sm text-fg-muted">{t.mine.connectPrompt}</p>
        <PrimaryButton onClick={() => setOpen(true)}>{t.mine.connect}</PrimaryButton>
      </Card>
    )
  }

  const missingCodes = ids.length > 0 && !!envsQuery.data && ids.some((id) => !loadSecret(address, id))
  const loadedEnvs = (envsQuery.data ?? []).flatMap((r) => (r.result ? [r.result] : []))
  const stats = loadedEnvs.length > 0 ? computeStats(loadedEnvs, nowSeconds()) : null

  return (
    <div className="space-y-5">
      {stats && <SenderStats stats={stats} />}
      <Card className="space-y-3">
        <h2 className="font-display text-lg font-extrabold">{t.mine.createdTitle}</h2>
        {missingCodes && (
          <div className="flex flex-col gap-3 rounded-2xl bg-warn-soft p-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-fg">{t.mine.restoreHint}</p>
            <GhostButton onClick={() => void restore()} disabled={restoring} className="shrink-0">
              {restoring ? t.mine.restoring : t.mine.restore}
            </GhostButton>
          </div>
        )}
        {idsQuery.isLoading || (ids.length > 0 && envsQuery.isLoading) ? (
          <div className="h-24 animate-pulse rounded-2xl bg-surface-muted" />
        ) : ids.length === 0 ? (
          <EmptyState text={t.mine.emptyCreated} />
        ) : (
          <ul className="space-y-3">
            {ids.map((id, i) => {
              const env = envsQuery.data?.[i]?.result
              if (!env) return null
              const status = envelopeStatus(env)
              const secret = loadSecret(address, id)
              const canRefund = status === 'expired' && env.remainingAmount > 0n
              return (
                <li key={id.toString()} className="rounded-2xl bg-surface-muted p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-display font-extrabold">{env.blessing || t.mine.envelopeNo(id.toString())}</p>
                      <p className="text-xs text-fg-muted tabular-nums">
                        {t.mine.meta(id.toString(), env.mode === MODE_LUCKY, formatDate(env.expiry, LOCALE))}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${STATUS_CLS[status]}`}>
                      {t.mine.status[status]}
                    </span>
                  </div>
                  <p className="mt-3 text-sm tabular-nums">
                    {t.mine.claimedLine(env.claimedCount, env.slots, usdc(env.remainingAmount), usdc(env.totalAmount))}
                  </p>
                  <div
                    role="progressbar"
                    aria-label={t.mine.progress}
                    aria-valuemin={0}
                    aria-valuemax={env.slots}
                    aria-valuenow={env.claimedCount}
                    className="mt-2 h-2 overflow-hidden rounded-full bg-surface"
                  >
                    <div
                      className="h-full rounded-full bg-jade-700"
                      style={{ width: `${(env.claimedCount / env.slots) * 100}%` }}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {secret && status === 'active' && (
                      <GhostButton onClick={() => setOpenId(openId === id ? null : id)}>
                        <KeyRound size={16} aria-hidden />
                        {openId === id ? t.mine.hideCode : t.mine.viewCode}
                      </GhostButton>
                    )}
                    {env.claimedCount > 0 && (
                      <GhostButton
                        aria-expanded={claimsId === id}
                        onClick={() => setClaimsId(claimsId === id ? null : id)}
                      >
                        <Users size={16} aria-hidden />
                        {t.claimsList.title(env.claimedCount)}
                      </GhostButton>
                    )}
                    {canRefund && (
                      <GhostButton disabled={refunding === id} onClick={() => void refund(id)}>
                        <Undo2 size={16} aria-hidden />
                        {refunding === id ? t.mine.refunding : t.mine.refund(usdc(env.remainingAmount))}
                      </GhostButton>
                    )}
                  </div>
                  {!secret && status === 'active' && (
                    <p className="mt-2 text-xs text-fg-muted">{t.mine.noSecret}</p>
                  )}
                  {claimsId === id && env.claimedCount > 0 && (
                    <div className="mt-3">
                      <ClaimsList id={id} mode={env.mode} />
                    </div>
                  )}
                  {openId === id && secret && (
                    <div className="mt-3">
                      <CodeCard
                        id={id}
                        secret={secret}
                        summary={{
                          amountText: usdc(env.totalAmount),
                          blessing: env.blessing,
                          slots: env.slots,
                          lucky: env.mode === MODE_LUCKY,
                          occasion: loadOccasion(id),
                        }}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
