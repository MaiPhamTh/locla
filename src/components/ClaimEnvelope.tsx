import { useMemo, useState } from 'react'
import { parseEventLogs } from 'viem'
import { useAccount, usePublicClient, useReadContract, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink, Gift, Users, Clock } from 'lucide-react'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { Amount } from '@/onchain-money'
import {
  CHAIN_ID,
  LOCLA_ADDRESS,
  MODE_LUCKY,
  USDC_DECIMALS,
  envelopeStatus,
  formatDate,
  friendlyError,
  locLaAbi,
  shortAddress,
} from '@/lib/locla'
import { deriveKeys, parseCode, saveReceived, signClaim } from '@/lib/loc'
import { useUsdc } from '@/hooks/useUsdc'
import { Confetti } from './Confetti'
import { EnvelopeArt } from './EnvelopeArt'
import { Card, Label, PrimaryButton, inputClass } from './ui'

interface Won {
  amount: bigint
  txHash: `0x${string}`
}

const STATUS_COPY: Record<string, string> = {
  expired: 'Bao lì xì đã hết hạn.',
  full: 'Bao lì xì đã được nhận hết.',
  refunded: 'Người tạo đã thu hồi bao này.',
  empty: 'Bao lì xì đã trống.',
}

export function ClaimEnvelope({ initialCode }: { initialCode: string }) {
  const { address, chainId, isConnected } = useAccount()
  const { setOpen } = useModal()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const { refetch: refetchBalance } = useUsdc()

  const [input, setInput] = useState(initialCode)
  const [claiming, setClaiming] = useState(false)
  const [won, setWon] = useState<Won | null>(null)

  const parsed = useMemo(() => parseCode(input), [input])
  const enabled = !!parsed && !!LOCLA_ADDRESS

  const envQuery = useReadContract({
    address: LOCLA_ADDRESS,
    abi: locLaAbi,
    functionName: 'getEnvelope',
    args: parsed ? [parsed.id] : undefined,
    chainId: CHAIN_ID,
    query: { enabled, retry: false, refetchInterval: 10_000 },
  })
  const claimedQuery = useReadContract({
    address: LOCLA_ADDRESS,
    abi: locLaAbi,
    functionName: 'hasClaimed',
    args: parsed && address ? [parsed.id, address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: enabled && !!address },
  })

  const env = envQuery.data
  const matches = !!(env && parsed && deriveKeys(parsed.secret).claimSigner === env.claimSigner)
  const status = env ? envelopeStatus(env) : null
  const alreadyClaimed = claimedQuery.data === true
  const wrongChain = isConnected && chainId !== CHAIN_ID

  const claim = async () => {
    if (!isConnected || !address) return setOpen(true)
    if (!parsed || !LOCLA_ADDRESS || !publicClient) return
    setClaiming(true)
    try {
      const { signature, seed } = await signClaim({
        secret: parsed.secret,
        id: parsed.id,
        recipient: address,
        chainId: CHAIN_ID,
        verifyingContract: LOCLA_ADDRESS,
      })
      const hash = await writeContractAsync({
        address: LOCLA_ADDRESS,
        abi: locLaAbi,
        functionName: 'claim',
        args: [parsed.id, address, seed, signature],
        chainId: CHAIN_ID,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('Nhận lộc thất bại.')
      const [event] = parseEventLogs({ abi: locLaAbi, eventName: 'EnvelopeClaimed', logs: receipt.logs })
      const amount = event?.args.amount ?? 0n
      saveReceived(address, { id: parsed.id.toString(), amountRaw: amount.toString(), txHash: hash, at: Date.now() })
      setWon({ amount, txHash: hash })
      void Promise.all([envQuery.refetch(), claimedQuery.refetch(), refetchBalance()])
    } catch (err) {
      toast.error(friendlyError(err))
    } finally {
      setClaiming(false)
    }
  }

  const slotsLeft = env ? env.slots - env.claimedCount : 0
  const canClaim = !!env && matches && status === 'active' && !alreadyClaimed
  const note = !env
    ? null
    : !matches
      ? 'Mã không khớp với bao lì xì này.'
      : alreadyClaimed
        ? 'Ví này đã nhận bao này rồi.'
        : status && status !== 'active'
          ? STATUS_COPY[status]
          : null

  return (
    <Card className="relative space-y-5 overflow-hidden">
      {won && <Confetti />}

      <div>
        <Label>Mã lì xì hoặc link</Label>
        <input
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            setWon(null)
          }}
          placeholder="LOC-12-ABCD-EFGH-JKLM-NPQR"
          spellCheck={false}
          autoCapitalize="characters"
          className={`${inputClass} font-mono text-sm tracking-wide`}
          aria-label="Mã lì xì"
        />
        {input.trim() && !parsed && (
          <p className="mt-2 text-sm font-medium text-lixi-600">Mã chưa đúng định dạng, kiểm tra lại nhé.</p>
        )}
      </div>

      {parsed && envQuery.isError && (
        <p className="rounded-2xl bg-peach-100 px-4 py-3 text-sm font-medium text-lixi-700">
          Không tìm thấy bao lì xì này. Kiểm tra lại mã nhé.
        </p>
      )}

      {parsed && envQuery.isLoading && <div className="h-48 animate-pulse rounded-3xl bg-cream-100" />}

      {env && !won && (
        <>
          <div className="pt-4">
            <EnvelopeArt open={false}>
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">Lời chúc</p>
              <p className="line-clamp-3 px-2 font-display text-lg font-extrabold leading-snug text-lixi-700">
                {env.blessing || 'Chúc may mắn'}
              </p>
            </EnvelopeArt>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-2xl bg-cream-100 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Gift size={13} /> Từ
              </dt>
              <dd className="mt-0.5 font-semibold">{shortAddress(env.creator)}</dd>
            </div>
            <div className="rounded-2xl bg-cream-100 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Users size={13} /> Còn lại
              </dt>
              <dd className="mt-0.5 font-semibold tabular-nums">
                {slotsLeft}/{env.slots} suất · {env.mode === MODE_LUCKY ? 'may mắn' : 'chia đều'}
              </dd>
            </div>
            <div className="col-span-2 rounded-2xl bg-cream-100 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Clock size={13} /> Hạn dùng
              </dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{formatDate(env.expiry)}</dd>
            </div>
          </dl>
          {note && <p className="text-sm font-medium text-lixi-600">{note}</p>}
        </>
      )}

      {won && (
        <div className="space-y-4 pt-2 text-center">
          <EnvelopeArt open>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">Bạn nhận được</p>
            <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
              {Amount.fromRaw(won.amount, USDC_DECIMALS).toFixed(2)} <span className="text-base">USDC</span>
            </p>
          </EnvelopeArt>
          <h2 className="pt-12 font-display text-xl font-extrabold">Lộc đã về ví bạn!</h2>
          <a
            href={buildTxExplorerUrl(CHAIN_ID, won.txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-jade-600 underline-offset-4 hover:underline"
          >
            Xem giao dịch <ExternalLink size={14} />
          </a>
        </div>
      )}

      {!won && (
        <PrimaryButton
          loading={claiming}
          disabled={isConnected && (!canClaim || wrongChain)}
          onClick={() => void claim()}
        >
          {!isConnected ? 'Kết nối ví để nhận lộc' : claiming ? 'Đang mở bao...' : 'Mở bao lì xì'}
        </PrimaryButton>
      )}
      {!won && isConnected && (
        <p className="text-xs text-ink-soft">Bạn cần một ít USDC testnet trong ví để trả phí giao dịch.</p>
      )}
    </Card>
  )
}
