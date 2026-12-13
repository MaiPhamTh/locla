import { useMemo, useState } from 'react'
import { erc20Abi, parseEventLogs } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink, Equal, PartyPopper, Shuffle } from 'lucide-react'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { Amount, parseAmount } from '@/onchain-money'
import {
  CHAIN_ID,
  LOCLA_ADDRESS,
  MODE_EQUAL,
  MODE_LUCKY,
  USDC_ADDRESS,
  USDC_DECIMALS,
  friendlyError,
  locLaAbi,
} from '@/lib/locla'
import { deriveKeys, generateSecret, saveSecret } from '@/lib/loc'
import { useUsdc } from '@/hooks/useUsdc'
import { EnvelopeArt } from './EnvelopeArt'
import { CodeCard } from './CodeCard'
import { Card, Chip, GhostButton, Label, PrimaryButton, inputClass } from './ui'

const BLESSINGS = ['Vạn sự như ý', 'An khang thịnh vượng', 'Tiền vô như nước', 'Năm mới bình an']
const MIN_PER_SLOT = 10_000n

type Stage = 'idle' | 'approving' | 'creating'

interface Created {
  id: bigint
  secret: string
  txHash: `0x${string}`
}

export function CreateEnvelope() {
  const { address, chainId, isConnected } = useAccount()
  const { setOpen } = useModal()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const { balance, allowance, refetch } = useUsdc()

  const [amount, setAmount] = useState('5')
  const [slots, setSlots] = useState('5')
  const [mode, setMode] = useState<number>(MODE_EQUAL)
  const [days, setDays] = useState(7)
  const [blessing, setBlessing] = useState(BLESSINGS[0])
  const [stage, setStage] = useState<Stage>('idle')
  const [created, setCreated] = useState<Created | null>(null)

  const total = useMemo(() => {
    try {
      const a = parseAmount(CHAIN_ID, amount)
      return a.isPositive() ? a : null
    } catch {
      return null
    }
  }, [amount])

  const slotsN = Number(slots)
  const slotsValid = Number.isInteger(slotsN) && slotsN >= 1 && slotsN <= 500
  const blessingBytes = new TextEncoder().encode(blessing).length
  const minTotal = slotsValid ? Amount.fromRaw(BigInt(slotsN) * MIN_PER_SLOT, USDC_DECIMALS) : null

  let problem: string | null = null
  if (!total) problem = 'Nhập số tiền hợp lệ.'
  else if (!slotsValid) problem = 'Số suất từ 1 đến 500.'
  else if (minTotal && total.lt(minTotal)) problem = `Cần tối thiểu ${minTotal.toFixed(2)} USDC cho ${slotsN} suất (0.01 mỗi suất).`
  else if (blessingBytes > 120) problem = 'Lời chúc quá dài (tối đa 120 byte).'
  else if (balance && total.gt(balance)) problem = 'Số dư USDC không đủ.'

  const busy = stage !== 'idle'
  const wrongChain = isConnected && chainId !== CHAIN_ID

  const submit = async () => {
    if (!isConnected || !address) return setOpen(true)
    if (!LOCLA_ADDRESS || !publicClient || !total || problem) return
    try {
      if (!allowance || allowance.lt(total)) {
        setStage('approving')
        const approveHash = await writeContractAsync({
          address: USDC_ADDRESS,
          abi: erc20Abi,
          functionName: 'approve',
          args: [LOCLA_ADDRESS, total.raw],
          chainId: CHAIN_ID,
        })
        const approveReceipt = await publicClient.waitForTransactionReceipt({ hash: approveHash })
        if (approveReceipt.status !== 'success') throw new Error('Cấp quyền USDC thất bại.')
      }

      setStage('creating')
      const secret = generateSecret()
      const { claimSigner, seedHash } = deriveKeys(secret)
      const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86_400)
      const hash = await writeContractAsync({
        address: LOCLA_ADDRESS,
        abi: locLaAbi,
        functionName: 'createEnvelope',
        args: [claimSigner, total.raw, slotsN, mode, seedHash, expiry, blessing.trim()],
        chainId: CHAIN_ID,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('Tạo bao lì xì thất bại.')

      const [event] = parseEventLogs({ abi: locLaAbi, eventName: 'EnvelopeCreated', logs: receipt.logs })
      if (!event) throw new Error('Không đọc được mã bao lì xì từ giao dịch.')
      saveSecret(address, event.args.id, secret)
      setCreated({ id: event.args.id, secret, txHash: hash })
      toast.success('Bao lì xì đã sẵn sàng!')
      void refetch()
    } catch (err) {
      toast.error(friendlyError(err))
    } finally {
      setStage('idle')
    }
  }

  if (created) {
    return (
      <Card className="space-y-5">
        <div className="relative pt-6">
          <EnvelopeArt open>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">Đã nạp</p>
            <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
              {total?.toFixed(2)} <span className="text-base">USDC</span>
            </p>
            <p className="mt-1 line-clamp-2 text-xs font-medium text-ink">{blessing}</p>
          </EnvelopeArt>
        </div>
        <div className="pt-10">
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold text-ink">
            <PartyPopper size={20} className="text-lixi-500" />
            Bao lì xì đã sẵn sàng
          </h2>
          <CodeCard id={created.id} secret={created.secret} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <GhostButton onClick={() => setCreated(null)}>Tạo bao khác</GhostButton>
          <a
            href={buildTxExplorerUrl(CHAIN_ID, created.txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-jade-600 underline-offset-4 hover:underline"
          >
            Xem giao dịch <ExternalLink size={14} />
          </a>
        </div>
      </Card>
    )
  }

  return (
    <Card className="space-y-6">
      <EnvelopeArt open={false} className="animate-bob">
        <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">Gói lộc</p>
        <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
          {total ? total.toFixed(2) : '0.00'} <span className="text-base">USDC</span>
        </p>
        <p className="mt-1 line-clamp-2 text-xs font-medium text-ink">{blessing || 'Chúc may mắn'}</p>
      </EnvelopeArt>

      <div>
        <Label hint={balance ? `Có ${balance.toFixed(2)}` : undefined}>Tổng tiền (USDC)</Label>
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(',', '.'))}
          className={`${inputClass} font-display text-2xl tabular-nums`}
          aria-label="Tổng số USDC"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {['1', '5', '10', '50'].map((v) => (
            <Chip key={v} active={amount === v} onClick={() => setAmount(v)}>
              {v}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <Label hint="Số người nhận được">Số suất</Label>
        <div className="flex flex-wrap gap-2">
          {['1', '3', '5', '10'].map((v) => (
            <Chip key={v} active={slots === v} onClick={() => setSlots(v)}>
              {v}
            </Chip>
          ))}
          <input
            inputMode="numeric"
            value={slots}
            onChange={(e) => setSlots(e.target.value.replace(/\D/g, ''))}
            className={`${inputClass} w-24 py-2 text-center tabular-nums`}
            aria-label="Số suất"
          />
        </div>
      </div>

      <div>
        <Label>Cách chia</Label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode(MODE_EQUAL)}
            className={`min-h-16 rounded-2xl p-3 text-left transition active:scale-95 ${mode === MODE_EQUAL ? 'bg-jade-500 text-white' : 'bg-cream-100 text-ink'}`}
          >
            <Equal size={18} />
            <p className="mt-1 text-sm font-bold">Chia đều</p>
            <p className="text-xs opacity-80">Ai cũng như nhau</p>
          </button>
          <button
            type="button"
            onClick={() => setMode(MODE_LUCKY)}
            className={`min-h-16 rounded-2xl p-3 text-left transition active:scale-95 ${mode === MODE_LUCKY ? 'bg-jade-500 text-white' : 'bg-cream-100 text-ink'}`}
          >
            <Shuffle size={18} />
            <p className="mt-1 text-sm font-bold">May mắn</p>
            <p className="text-xs opacity-80">Mỗi người một số khác nhau</p>
          </button>
        </div>
        {mode === MODE_LUCKY && (
          <p className="mt-2 text-xs text-ink-soft">
            Số tiền mỗi lượt được cố định từ lúc tạo bao và phụ thuộc thứ tự nhận, không phụ thuộc ví hay thời điểm.
          </p>
        )}
      </div>

      <div>
        <Label>Hạn dùng</Label>
        <div className="flex gap-2">
          {[1, 7, 30].map((d) => (
            <Chip key={d} active={days === d} onClick={() => setDays(d)}>
              {d} ngày
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <Label hint={`${blessingBytes}/120`}>Lời chúc</Label>
        <input
          value={blessing}
          onChange={(e) => setBlessing(e.target.value)}
          className={inputClass}
          aria-label="Lời chúc"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {BLESSINGS.map((b) => (
            <Chip key={b} active={blessing === b} onClick={() => setBlessing(b)} className="text-xs">
              {b}
            </Chip>
          ))}
        </div>
      </div>

      {problem && isConnected && <p className="text-sm font-medium text-lixi-600">{problem}</p>}

      <PrimaryButton
        loading={busy}
        disabled={isConnected && (!!problem || wrongChain || !LOCLA_ADDRESS)}
        onClick={() => void submit()}
      >
        {!isConnected
          ? 'Kết nối ví để gói lộc'
          : stage === 'approving'
            ? 'Đang cho phép USDC...'
            : stage === 'creating'
              ? 'Đang gói lộc...'
              : 'Gói lộc'}
      </PrimaryButton>
      {isConnected && balance?.isZero() && (
        <p className="text-xs text-ink-soft">
          Ví chưa có USDC testnet. Dùng nút "Get test USDC" ở thanh bên của Arc Studio để nhận.
        </p>
      )}
    </Card>
  )
}
