import { useState } from 'react'
import { useAccount, usePublicClient, useReadContract, useReadContracts, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink, Inbox, KeyRound, Undo2 } from 'lucide-react'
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
import { CodeCard } from './CodeCard'
import { Card, GhostButton, PrimaryButton } from './ui'

const STATUS_LABEL: Record<EnvelopeStatus, { text: string; cls: string }> = {
  active: { text: 'Đang mở', cls: 'bg-jade-100 text-jade-600' },
  full: { text: 'Đã nhận hết', cls: 'bg-gold-100 text-ink' },
  expired: { text: 'Hết hạn', cls: 'bg-peach-100 text-lixi-700' },
  refunded: { text: 'Đã hoàn tiền', cls: 'bg-cream-200 text-ink-soft' },
  empty: { text: 'Đã trống', cls: 'bg-cream-200 text-ink-soft' },
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-cream-100 px-4 py-8 text-center">
      <Inbox size={26} className="text-ink-soft" />
      <p className="max-w-xs text-sm text-ink-soft">{text}</p>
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
      if (receipt.status !== 'success') throw new Error('Hoàn tiền thất bại.')
      toast.success('Đã hoàn tiền về ví của bạn')
      await Promise.all([envsQuery.refetch(), refetchBalance()])
    } catch (err) {
      toast.error(friendlyError(err))
    } finally {
      setRefunding(null)
    }
  }

  if (!isConnected || !address) {
    return (
      <Card className="space-y-4 text-center">
        <p className="text-sm text-ink-soft">Kết nối ví để xem các bao lì xì bạn đã gói và đã nhận.</p>
        <PrimaryButton onClick={() => setOpen(true)}>Kết nối ví</PrimaryButton>
      </Card>
    )
  }

  const received = loadReceived(address)

  return (
    <div className="space-y-5">
      <Card className="space-y-3">
        <h2 className="font-display text-lg font-extrabold">Bao bạn đã gói</h2>
        {idsQuery.isLoading || (ids.length > 0 && envsQuery.isLoading) ? (
          <div className="h-24 animate-pulse rounded-2xl bg-cream-100" />
        ) : ids.length === 0 ? (
          <EmptyState text="Bạn chưa gói bao nào. Sang tab Gói lộc để tạo bao đầu tiên." />
        ) : (
          <ul className="space-y-3">
            {ids.map((id, i) => {
              const env = envsQuery.data?.[i]?.result
              if (!env) return null
              const status = envelopeStatus(env)
              const label = STATUS_LABEL[status]
              const secret = loadSecret(address, id)
              const canRefund = status === 'expired' && env.remainingAmount > 0n
              return (
                <li key={id.toString()} className="rounded-2xl bg-cream-100 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-display font-extrabold">{env.blessing || `Bao #${id}`}</p>
                      <p className="text-xs text-ink-soft tabular-nums">
                        Bao #{id.toString()} · {env.mode === MODE_LUCKY ? 'may mắn' : 'chia đều'} · hạn {formatDate(env.expiry)}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${label.cls}`}>{label.text}</span>
                  </div>
                  <p className="mt-3 text-sm tabular-nums">
                    Đã nhận <b>{env.claimedCount}/{env.slots}</b> suất · còn{' '}
                    <b>{usdc(env.remainingAmount)}</b> / {usdc(env.totalAmount)} USDC
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {secret && status === 'active' && (
                      <GhostButton onClick={() => setOpenId(openId === id ? null : id)}>
                        <KeyRound size={16} />
                        {openId === id ? 'Ẩn mã' : 'Xem mã'}
                      </GhostButton>
                    )}
                    {canRefund && (
                      <GhostButton disabled={refunding === id} onClick={() => void refund(id)}>
                        <Undo2 size={16} />
                        {refunding === id ? 'Đang hoàn...' : `Hoàn ${usdc(env.remainingAmount)} USDC`}
                      </GhostButton>
                    )}
                  </div>
                  {!secret && status === 'active' && (
                    <p className="mt-2 text-xs text-ink-soft">Mã của bao này không lưu trên thiết bị này.</p>
                  )}
                  {openId === id && secret && (
                    <div className="mt-3">
                      <CodeCard id={id} secret={secret} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Card className="space-y-3">
        <h2 className="font-display text-lg font-extrabold">Lộc bạn đã nhận</h2>
        {received.length === 0 ? (
          <EmptyState text="Chưa có lộc nào được ghi trên thiết bị này. Nhận lộc xong, bao sẽ hiện ở đây." />
        ) : (
          <ul className="space-y-2">
            {received.map((r) => (
              <li key={r.txHash} className="flex items-center justify-between gap-3 rounded-2xl bg-cream-100 px-4 py-3">
                <div>
                  <p className="font-display font-extrabold tabular-nums text-jade-600">+{usdc(BigInt(r.amountRaw))} USDC</p>
                  <p className="text-xs text-ink-soft">
                    Bao #{r.id} · {new Date(r.at).toLocaleDateString('vi-VN')}
                  </p>
                </div>
                <a
                  href={buildTxExplorerUrl(CHAIN_ID, r.txHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Xem giao dịch"
                  className="flex min-h-11 min-w-11 items-center justify-center text-jade-600"
                >
                  <ExternalLink size={16} />
                </a>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-soft">Lịch sử nhận được lưu trên thiết bị này.</p>
      </Card>
    </div>
  )
}
