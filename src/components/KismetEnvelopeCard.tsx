import { useState } from 'react'
import { toast } from 'sonner'
import { usePublicClient, useWriteContract } from 'wagmi'
import { KeyRound, Plus, Undo2, Users } from 'lucide-react'
import type { Address, Hex } from 'viem'
import { CHAIN_ID, formatDate, friendlyError } from '@/lib/locla'
import {
  KIND,
  KISMET_ADDRESS,
  SPLIT,
  effectiveExpiry,
  isCancellable,
  isRefundable,
  kismetAbi,
  kismetStatus,
  type KismetEnvelope,
  type KismetStatus,
} from '@/lib/kismet'
import { formatToken, tokenByAddress } from '@/lib/tokens'
import { loadSecret } from '@/lib/loc'
import { loadOccasion } from '@/lib/occasions'
import { nowSeconds } from '@/lib/stats'
import { LOCALE, t } from '@/i18n'
import { ClaimsList } from './ClaimsList'
import { CodeCard } from './CodeCard'
import { CodesPanel } from './CodesPanel'
import { LockedShare } from './CreateParts'
import { TopUpPanel } from './TopUpPanel'
import { GhostButton } from './ui'

const STATUS_CLS: Record<KismetStatus, string> = {
  active: 'bg-success-soft text-success',
  full: 'bg-warn-soft text-fg',
  expired: 'bg-danger-soft text-accent',
  refunded: 'bg-surface-strong text-fg-muted',
  cancelled: 'bg-surface-strong text-fg-muted',
  empty: 'bg-surface-strong text-fg-muted',
}

type Panel = 'code' | 'claims' | 'topup' | 'codes' | null

/** One envelope you sent on the v2 contract, with everything you can do to it. */
export function KismetEnvelopeCard({
  id,
  env,
  owner,
  onChanged,
}: {
  id: bigint
  env: KismetEnvelope
  owner: Address
  onChanged: () => void
}) {
  const client = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const [panel, setPanel] = useState<Panel>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const token = tokenByAddress(env.token)
  const now = nowSeconds()
  const status = kismetStatus(env, now)
  const secret = loadSecret(owner, id, 2)
  const taken = env.claimedCount + env.revokedCount
  const shared = env.kind === KIND.Shared
  const canExtend = env.state === 0 && BigInt(now) < effectiveExpiry(env) && env.expiry < BigInt(now) + 365n * 86_400n

  const kindText =
    env.kind === KIND.Locked
      ? t.manage.kind.locked
      : env.kind === KIND.PerCode
        ? t.manage.kind.perCode
        : env.split === SPLIT.Lucky
          ? t.manage.kind.lucky
          : t.manage.kind.equal

  const toggle = (next: Exclude<Panel, null>) => setPanel((current) => (current === next ? null : next))

  const run = async (key: string, send: () => Promise<Hex>, done: string) => {
    if (!KISMET_ADDRESS || !client) return
    setBusy(key)
    try {
      const hash = await send()
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.mine.refundFailed)
      toast.success(done)
      onChanged()
    } catch (err) {
      toast.error(friendlyError(err, t.errors))
    } finally {
      setBusy(null)
    }
  }

  const extend = () => {
    const capped = BigInt(now) + 365n * 86_400n
    const wanted = env.expiry + 7n * 86_400n
    return run(
      'extend',
      () =>
        writeContractAsync({
          address: KISMET_ADDRESS!,
          abi: kismetAbi,
          functionName: 'extend',
          args: [id, wanted < capped ? wanted : capped],
          chainId: CHAIN_ID,
        }),
      t.manage.extendOk,
    )
  }

  const cancel = () =>
    run(
      'cancel',
      () => writeContractAsync({ address: KISMET_ADDRESS!, abi: kismetAbi, functionName: 'cancel', args: [id], chainId: CHAIN_ID }),
      t.manage.cancelOk,
    )

  const refund = () =>
    run(
      'refund',
      () => writeContractAsync({ address: KISMET_ADDRESS!, abi: kismetAbi, functionName: 'refund', args: [id], chainId: CHAIN_ID }),
      t.mine.refundOk,
    )

  return (
    <li className="rounded-2xl bg-surface-muted p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-display font-extrabold">{env.blessing || t.mine.envelopeNo(id.toString())}</p>
          <p className="text-xs tabular-nums text-fg-muted">
            {`#${id.toString()} · ${kindText}${env.window > 0 ? ` · ${t.manage.timed(Math.round(env.window / 60))}` : ''} · ${formatDate(effectiveExpiry(env), LOCALE)}`}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_CLS[status]}`}>
          {status === 'cancelled' ? t.manage.cancelled : t.mine.status[status]}
        </span>
      </div>

      <p className="mt-2 text-sm tabular-nums text-fg-muted">
        {t.manage.leftLine(
          env.claimedCount,
          env.slots,
          formatToken(env.remainingAmount, token),
          formatToken(env.totalAmount, token),
          token.symbol,
        )}
      </p>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={env.slots}
        aria-valuenow={taken}
        aria-label={t.mine.progress}
      >
        <div className="h-full rounded-full bg-jade-700" style={{ width: `${Math.min(100, (taken / env.slots) * 100)}%` }} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {(shared || env.kind === KIND.Locked) && (
          <GhostButton onClick={() => toggle('code')} aria-expanded={panel === 'code'}>
            <KeyRound size={14} aria-hidden />
            {panel === 'code' ? t.mine.hideCode : t.mine.viewCode}
          </GhostButton>
        )}
        {env.kind === KIND.PerCode && (
          <GhostButton onClick={() => toggle('codes')} aria-expanded={panel === 'codes'}>
            <KeyRound size={14} aria-hidden />
            {panel === 'codes' ? t.manage.hideCodes : t.manage.showCodes}
          </GhostButton>
        )}
        {env.claimedCount > 0 && (
          <GhostButton onClick={() => toggle('claims')} aria-expanded={panel === 'claims'}>
            <Users size={14} aria-hidden />
            {t.claimsList.title(env.claimedCount)}
          </GhostButton>
        )}
        {shared && env.state === 0 && BigInt(now) < effectiveExpiry(env) && (
          <GhostButton onClick={() => toggle('topup')} aria-expanded={panel === 'topup'}>
            <Plus size={14} aria-hidden />
            {t.manage.topUp}
          </GhostButton>
        )}
        {canExtend && (
          <GhostButton onClick={() => void extend()} disabled={busy !== null}>
            {busy === 'extend' ? t.manage.extending : t.manage.extend}
          </GhostButton>
        )}
        {isCancellable(env) && (
          <GhostButton onClick={() => void cancel()} disabled={busy !== null}>
            <Undo2 size={14} aria-hidden />
            {busy === 'cancel' ? t.manage.cancelling : t.manage.cancel}
          </GhostButton>
        )}
        {isRefundable(env, now) && (
          <GhostButton onClick={() => void refund()} disabled={busy !== null}>
            <Undo2 size={14} aria-hidden />
            {busy === 'refund' ? t.mine.refunding : t.mine.refund(formatToken(env.remainingAmount, token))}
          </GhostButton>
        )}
      </div>

      {panel === 'code' && env.kind === KIND.Locked && (
        <div className="mt-3">
          <LockedShare id={id} lockedTo={env.lockedTo} occasion={loadOccasion(id, 2)} />
        </div>
      )}
      {panel === 'code' && shared && (
        <div className="mt-3">
          {secret ? (
            <CodeCard
              id={id}
              secret={secret}
              version={2}
              summary={{
                amountText: formatToken(env.totalAmount, token),
                symbol: token.symbol,
                blessing: env.blessing,
                slots: env.slots,
                lucky: env.split === SPLIT.Lucky,
                occasion: loadOccasion(id, 2),
              }}
            />
          ) : (
            <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-fg-muted">{t.mine.noSecret}</p>
          )}
        </div>
      )}
      {panel === 'codes' && (
        <div className="mt-3">
          <CodesPanel id={id} token={token} owner={owner} onChanged={onChanged} />
        </div>
      )}
      {panel === 'claims' && (
        <div className="mt-3">
          <ClaimsList id={id} mode={env.split} version={2} token={token} />
        </div>
      )}
      {panel === 'topup' && (
        <div className="mt-3">
          <TopUpPanel id={id} token={token} slots={env.slots} onDone={onChanged} />
        </div>
      )}
    </li>
  )
}
