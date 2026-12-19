import { useState } from 'react'
import { zeroAddress, type Address } from 'viem'
import { useAccount, usePublicClient, useReadContract, useReadContracts, useSignMessage, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { Inbox, Undo2 } from 'lucide-react'
import { CHAIN_ID, LOCLA_ADDRESS, friendlyError, locLaAbi } from '@/lib/locla'
import { KIND, KISMET_ADDRESS, STATE, effectiveExpiry, isRefundable, kismetAbi } from '@/lib/kismet'
import { USDC_TOKEN } from '@/lib/tokens'
import { getBackupSignature, restoreSecrets } from '@/lib/backupKey'
import { loadSecret, saveSecret } from '@/lib/loc'
import { computeStats, nowSeconds } from '@/lib/stats'
import { t } from '@/i18n'
import { KismetEnvelopeCard } from './KismetEnvelopeCard'
import { MyEnvelopes } from './MyEnvelopes'
import { ReceivedList } from './ReceivedList'
import { SenderStats } from './SenderStats'
import { Card, GhostButton, PrimaryButton } from './ui'

/** The contract allows at most 50 envelopes in one refund. */
const REFUND_BATCH = 50

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-surface-muted px-4 py-8 text-center">
      <Inbox size={26} aria-hidden className="text-fg-muted" />
      <p className="max-w-xs text-sm text-fg-muted">{text}</p>
    </div>
  )
}

/** Envelopes you sent on the current contract, plus a one-tap refund for everything that expired. */
function KismetEnvelopes({ address }: { address: Address }) {
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const { signMessageAsync } = useSignMessage()
  const [refunding, setRefunding] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [, setTick] = useState(0)

  const idsQuery = useReadContract({
    address: KISMET_ADDRESS,
    abi: kismetAbi,
    functionName: 'envelopesOf',
    args: [address],
    chainId: CHAIN_ID,
    query: { enabled: !!KISMET_ADDRESS },
  })
  const creationOrder = idsQuery.data ?? []
  const ids = [...creationOrder].reverse()

  const envsQuery = useReadContracts({
    contracts: ids.map((id) => ({
      address: KISMET_ADDRESS!,
      abi: kismetAbi,
      functionName: 'getEnvelope' as const,
      args: [id] as const,
      chainId: CHAIN_ID,
    })),
    query: { enabled: ids.length > 0 && !!KISMET_ADDRESS, refetchInterval: 12_000 },
  })

  const envelopes = ids.flatMap((id, i) => {
    const env = envsQuery.data?.[i]?.result
    return env ? [{ id, env }] : []
  })
  const now = nowSeconds()
  const refundable = envelopes.filter(({ env }) => isRefundable(env, now))
  // Totals are shown for USDC only, so they never add dollars to euros.
  const usdcEnvelopes = envelopes
    .filter(({ env }) => env.token.toLowerCase() === USDC_TOKEN.address.toLowerCase())
    .map(({ env }) => ({
      totalAmount: env.totalAmount,
      remainingAmount: env.remainingAmount,
      slots: env.slots,
      claimedCount: env.claimedCount,
      expiry: effectiveExpiry(env),
      refunded: env.state !== STATE.Active,
    }))
  const stats = usdcEnvelopes.length > 0 ? computeStats(usdcEnvelopes, now) : null
  const missingSecret = envelopes.some(({ id, env }) => env.kind === KIND.Shared && !loadSecret(address, id, 2))

  const refresh = () => {
    void idsQuery.refetch()
    void envsQuery.refetch()
  }

  const refundAll = async () => {
    if (!KISMET_ADDRESS || !publicClient) return
    const batch = refundable.slice(0, REFUND_BATCH).map(({ id }) => id)
    setRefunding(true)
    try {
      const hash = await writeContractAsync({
        address: KISMET_ADDRESS,
        abi: kismetAbi,
        functionName: 'refundMany',
        args: [batch],
        chainId: CHAIN_ID,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.mine.refundFailed)
      toast.success(t.manage.refundAllOk(batch.length))
      refresh()
    } catch (err) {
      toast.error(friendlyError(err, t.errors))
    } finally {
      setRefunding(false)
    }
  }

  const restore = async () => {
    setRestoring(true)
    try {
      const signature = await getBackupSignature(address, (message) => signMessageAsync({ message }))
      // Position in the list is what the backup key counts, so envelopes without a shared code keep their place.
      const byId = new Map(envelopes.map(({ id, env }) => [id, env]))
      const ordered = creationOrder.map((id) => {
        const env = byId.get(id)
        return { id, claimSigner: (env && env.kind === KIND.Shared ? env.claimSigner : zeroAddress) }
      })
      const restored = restoreSecrets(signature, ordered)
      for (const [id, secret] of restored) saveSecret(address, id, secret, 2)
      setTick((n) => n + 1)
      if (restored.size > 0) toast.success(t.mine.restoredOk(restored.size))
      else toast.info(t.mine.restoredNone)
    } catch (err) {
      toast.error(friendlyError(err, t.errors) || t.mine.restoreFailed)
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div className="space-y-4">
      {stats && <SenderStats stats={stats} />}
      {refundable.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gold-100 p-4 text-plum"
        >
          <p className="text-sm font-semibold">{t.manage.refundBanner(refundable.length)}</p>
          <PrimaryButton loading={refunding} onClick={() => void refundAll()} className="w-auto px-4">
            <Undo2 size={16} aria-hidden />
            {refunding ? t.manage.refundingAll : t.manage.refundAll}
          </PrimaryButton>
        </div>
      )}

      {missingSecret && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface-muted p-4">
          <p className="text-sm text-fg">{t.mine.restoreHint}</p>
          <GhostButton onClick={() => void restore()} disabled={restoring} className="shrink-0">
            {restoring ? t.mine.restoring : t.mine.restore}
          </GhostButton>
        </div>
      )}

      {idsQuery.isLoading || (ids.length > 0 && envsQuery.isLoading) ? (
        <div role="status" aria-label={t.claim.loading} className="h-24 animate-pulse rounded-2xl bg-surface-muted" />
      ) : envelopes.length === 0 ? (
        <EmptyState text={t.mine.emptyCreated} />
      ) : (
        <ul className="space-y-3">
          {envelopes.map(({ id, env }) => (
            <KismetEnvelopeCard key={id.toString()} id={id} env={env} owner={address} onChanged={refresh} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** Earlier envelopes (sent on the first contract) stay available, below the current ones. */
function EarlierEnvelopes() {
  const { address } = useAccount()
  const earlier = useReadContract({
    address: LOCLA_ADDRESS,
    abi: locLaAbi,
    functionName: 'envelopesOf',
    args: address ? [address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address && !!LOCLA_ADDRESS },
  })
  if (!earlier.data || earlier.data.length === 0) return null
  return (
    <section aria-labelledby="earlier-heading" className="space-y-3">
      <div>
        <h2 id="earlier-heading" className="font-display text-lg font-extrabold text-fg">
          {t.manage.legacyTitle}
        </h2>
        <p className="text-sm text-fg-muted">{t.manage.legacyNote}</p>
      </div>
      <MyEnvelopes />
    </section>
  )
}

export function MineTab() {
  const { address, isConnected } = useAccount()
  const { setOpen } = useModal()

  if (!isConnected || !address) {
    return (
      <Card className="space-y-4 text-center">
        <p className="text-sm text-fg-muted">{t.mine.connectPrompt}</p>
        <PrimaryButton onClick={() => setOpen(true)}>{t.mine.connect}</PrimaryButton>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <h2 className="font-display text-lg font-extrabold">{t.mine.createdTitle}</h2>
        <KismetEnvelopes address={address} />
      </Card>
      <ReceivedList address={address} />
      <EarlierEnvelopes />
    </div>
  )
}
