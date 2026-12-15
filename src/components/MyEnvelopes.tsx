import { useState } from 'react'
import { useAccount, usePublicClient, useReadContract, useReadContracts, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink, Inbox, KeyRound, Undo2, Users } from 'lucide-react'
import { buildTxExplorerUrl } from '@/onchain-facts'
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
import { loadReceived, loadSecret } from '@/lib/loc'
import { usdc, useUsdc } from '@/hooks/useUsdc'
import { LOCALE, t } from '@/i18n'
import { ClaimsList } from './ClaimsList'
import { CodeCard } from './CodeCard'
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

  if (!isConnected || !address) {
    return (
      <Card className="space-y-4 text-center">
        <p className="text-sm text-fg-muted">{t.mine.connectPrompt}</p>
        <PrimaryButton onClick={() => setOpen(true)}>{t.mine.connect}</PrimaryButton>
      </Card>
    )
  }

  const received = loadReceived(address)

  return (
    <div className="space-y-5">
      <Card className="space-y-3">
        <h2 className="font-display text-lg font-extrabold">{t.mine.createdTitle}</h2>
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

      <Card className="space-y-3">
        <h2 className="font-display text-lg font-extrabold">{t.mine.receivedTitle}</h2>
        {received.length === 0 ? (
          <EmptyState text={t.mine.emptyReceived} />
        ) : (
          <ul className="space-y-2">
            {received.map((r) => (
              <li key={r.txHash} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-muted px-4 py-3">
                <div>
                  <p className="font-display font-extrabold tabular-nums text-success">+{usdc(BigInt(r.amountRaw))} USDC</p>
                  <p className="text-xs text-fg-muted">
                    {t.mine.receivedMeta(r.id, new Date(r.at).toLocaleDateString(LOCALE))}
                  </p>
                </div>
                <a
                  href={buildTxExplorerUrl(CHAIN_ID, r.txHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t.common.viewTxNewTab}
                  className="flex min-h-11 min-w-11 items-center justify-center text-success"
                >
                  <ExternalLink size={16} aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-fg-muted">{t.mine.historyNote}</p>
      </Card>
    </div>
  )
}
