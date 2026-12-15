import { useMemo, useState } from 'react'
import { erc20Abi, parseEventLogs } from 'viem'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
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
  expiryLabel,
  friendlyError,
  locLaAbi,
} from '@/lib/locla'
import { deriveKeys, generateSecret, saveCreatedBlock, saveSecret } from '@/lib/loc'
import { useUsdc } from '@/hooks/useUsdc'
import { LOCALE, t } from '@/i18n'
import { EnvelopeArt } from './EnvelopeArt'
import { CodeCard } from './CodeCard'
import {
  Card,
  Chip,
  FieldError,
  GhostButton,
  Label,
  PreviewRows,
  PrimaryButton,
  Steps,
  inputClass,
  inputInvalidClass,
  type StepItem,
} from './ui'

const MIN_PER_SLOT = 10_000n

type Stage = 'idle' | 'approving' | 'creating'
type Field = 'amount' | 'slots' | 'blessing'

interface Created {
  id: bigint
  secret: string
  txHash: `0x${string}`
  blessing: string
  amountText: string
  slots: number
  lucky: boolean
}

export function CreateEnvelope() {
  const { address, chainId, isConnected } = useAccount()
  const { setOpen } = useModal()
  const { switchChain, isPending: switching } = useSwitchChain()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const { balance, allowance, refetch } = useUsdc()

  const [amount, setAmount] = useState('5')
  const [slots, setSlots] = useState('5')
  const [mode, setMode] = useState<number>(MODE_EQUAL)
  const [days, setDays] = useState(7)
  // A preset blessing follows the active language; typing switches to custom text.
  const [blessingIdx, setBlessingIdx] = useState<number | null>(0)
  const [customBlessing, setCustomBlessing] = useState('')
  const [stage, setStage] = useState<Stage>('idle')
  const [needsApproval, setNeedsApproval] = useState(false)
  const [created, setCreated] = useState<Created | null>(null)
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const [submitted, setSubmitted] = useState(false)

  const blessing = blessingIdx !== null ? t.create.blessings[blessingIdx] : customBlessing

  const total = useMemo(() => {
    try {
      const a = parseAmount(CHAIN_ID, amount)
      return a.isPositive() ? a : null
    } catch {
      return null
    }
  }, [amount])

  const slotsN = Number(slots)
  const slotsValid = slots !== '' && Number.isInteger(slotsN) && slotsN >= 1 && slotsN <= 500
  const blessingBytes = new TextEncoder().encode(blessing).length
  const minTotal = slotsValid ? Amount.fromRaw(BigInt(slotsN) * MIN_PER_SLOT, USDC_DECIMALS) : null

  const errors: Record<Field, string | null> = {
    amount: !total
      ? t.create.errAmount
      : minTotal && total.lt(minTotal)
        ? t.create.errMin(minTotal.toFixed(2), slotsN)
        : balance && total.gt(balance)
          ? t.create.errBalance(balance.toFixed(2))
          : null,
    slots: slotsValid ? null : t.create.errSlots,
    blessing: blessingBytes > 120 ? t.create.errBlessing : null,
  }
  const shown = (f: Field) => (touched[f] || submitted ? errors[f] : null)
  const touch = (f: Field) => () => setTouched((prev) => ({ ...prev, [f]: true }))
  const firstError = (['amount', 'slots', 'blessing'] as const).find((f) => errors[f])

  const busy = stage !== 'idle'
  const wrongChain = isConnected && chainId !== CHAIN_ID

  const submit = async () => {
    if (!isConnected || !address) return setOpen(true)
    if (wrongChain) return switchChain({ chainId: CHAIN_ID })
    if (!LOCLA_ADDRESS || !publicClient) return
    setSubmitted(true)
    if (firstError || !total) {
      document.getElementById(firstError ?? 'amount')?.focus()
      return
    }
    try {
      const approve = !allowance || allowance.lt(total)
      setNeedsApproval(approve)
      if (approve) {
        setStage('approving')
        const approveHash = await writeContractAsync({
          address: USDC_ADDRESS,
          abi: erc20Abi,
          functionName: 'approve',
          args: [LOCLA_ADDRESS, total.raw],
          chainId: CHAIN_ID,
        })
        const approveReceipt = await publicClient.waitForTransactionReceipt({ hash: approveHash })
        if (approveReceipt.status !== 'success') throw new Error(t.create.approveFailed)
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
      if (receipt.status !== 'success') throw new Error(t.create.createFailed)

      const [event] = parseEventLogs({ abi: locLaAbi, eventName: 'EnvelopeCreated', logs: receipt.logs })
      if (!event) throw new Error(t.create.noEvent)
      saveSecret(address, event.args.id, secret)
      saveCreatedBlock(event.args.id, receipt.blockNumber)
      setCreated({
        id: event.args.id,
        secret,
        txHash: hash,
        blessing: blessing.trim(),
        amountText: total.toFixed(2),
        slots: slotsN,
        lucky: mode === MODE_LUCKY,
      })
      toast.success(t.create.readyToast)
      void refetch()
    } catch (err) {
      toast.error(friendlyError(err, t.errors))
    } finally {
      setStage('idle')
    }
  }

  const reset = () => {
    setCreated(null)
    setSubmitted(false)
    setTouched({})
  }

  if (created) {
    return (
      <Card className="space-y-5">
        <div className="relative pt-6">
          <EnvelopeArt open>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.create.deposited}</p>
            <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
              {total?.toFixed(2)} <span className="text-base">USDC</span>
            </p>
            <p className="mt-1 line-clamp-2 text-xs font-medium text-plum">{created.blessing}</p>
          </EnvelopeArt>
        </div>
        <div className="pt-10" role="status">
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold text-fg">
            <PartyPopper size={20} aria-hidden className="text-lixi-500" />
            {t.create.ready}
          </h2>
          <CodeCard
            id={created.id}
            secret={created.secret}
            summary={{
              amountText: created.amountText,
              blessing: created.blessing,
              slots: created.slots,
              lucky: created.lucky,
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <GhostButton onClick={reset}>{t.create.packAnother}</GhostButton>
          <a
            href={buildTxExplorerUrl(CHAIN_ID, created.txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-success underline-offset-4 hover:underline"
          >
            {t.common.viewTx} <ExternalLink size={14} aria-hidden />
            <span className="sr-only">{t.common.newTab}</span>
          </a>
        </div>
      </Card>
    )
  }

  const steps: StepItem[] = [
    ...(needsApproval
      ? [{ label: t.create.stepApprove, state: stage === 'approving' ? 'active' : 'done' } as StepItem]
      : []),
    { label: t.create.stepCreate, state: stage === 'creating' ? 'active' : 'todo' },
  ]

  const perSlot =
    total && slotsValid && minTotal && total.gte(minTotal)
      ? mode === MODE_EQUAL
        ? `${total.div(BigInt(slotsN)).toFixed(2)} USDC`
        : t.create.perSlotLucky
      : '-'
  const willApprove = !allowance || !total || allowance.lt(total)

  return (
    <Card className="space-y-6">
      <EnvelopeArt open={false} className="animate-bob">
        <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.create.pack}</p>
        <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
          {total ? total.toFixed(2) : '0.00'} <span className="text-base">USDC</span>
        </p>
        <p className="mt-1 line-clamp-2 text-xs font-medium text-plum">{blessing || t.common.fallbackBlessing}</p>
      </EnvelopeArt>

      <div>
        <Label htmlFor="amount" hint={balance ? t.create.youHave(balance.toFixed(2)) : undefined}>
          {t.create.totalLabel}
        </Label>
        <input
          id="amount"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(',', '.'))}
          onBlur={touch('amount')}
          aria-invalid={!!shown('amount')}
          aria-describedby={shown('amount') ? 'amount-error' : undefined}
          className={`${inputClass} font-display text-2xl tabular-nums ${shown('amount') ? inputInvalidClass : ''}`}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {['1', '5', '10', '50'].map((v) => (
            <Chip key={v} active={amount === v} onClick={() => setAmount(v)}>
              {v}
            </Chip>
          ))}
        </div>
        {shown('amount') && <FieldError id="amount-error">{shown('amount')}</FieldError>}
      </div>

      <div>
        <Label htmlFor="slots" hint={t.create.slotsHint}>
          {t.create.slotsLabel}
        </Label>
        <div className="flex flex-wrap gap-2">
          {['1', '3', '5', '10'].map((v) => (
            <Chip key={v} active={slots === v} onClick={() => setSlots(v)}>
              {v}
            </Chip>
          ))}
          <input
            id="slots"
            inputMode="numeric"
            autoComplete="off"
            value={slots}
            onChange={(e) => setSlots(e.target.value.replace(/\D/g, ''))}
            onBlur={touch('slots')}
            aria-invalid={!!shown('slots')}
            aria-describedby={shown('slots') ? 'slots-error' : undefined}
            className={`${inputClass} w-24 py-2 text-center tabular-nums ${shown('slots') ? inputInvalidClass : ''}`}
          />
        </div>
        {shown('slots') && <FieldError id="slots-error">{shown('slots')}</FieldError>}
      </div>

      <div>
        <Label>{t.create.splitLabel}</Label>
        <div role="radiogroup" aria-label={t.create.splitLabel} className="grid grid-cols-2 gap-2">
          {[
            { id: MODE_EQUAL, icon: Equal, title: t.create.equalTitle, sub: t.create.equalSub },
            { id: MODE_LUCKY, icon: Shuffle, title: t.create.luckyTitle, sub: t.create.luckySub },
          ].map(({ id, icon: Icon, title, sub }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              onClick={() => setMode(id)}
              className={`min-h-16 rounded-2xl p-3 text-left transition active:scale-95 ${mode === id ? 'bg-jade-700 text-white' : 'bg-surface-muted text-fg hover:bg-surface-strong'}`}
            >
              <Icon size={18} aria-hidden />
              <p className="mt-1 text-sm font-bold">{title}</p>
              <p className={`text-xs ${mode === id ? 'text-white' : 'text-fg-muted'}`}>{sub}</p>
            </button>
          ))}
        </div>
        {mode === MODE_LUCKY && <p className="mt-2 text-xs text-fg-muted">{t.create.luckyNote}</p>}
      </div>

      <div>
        <Label>{t.create.expiryLabel}</Label>
        <div className="flex gap-2" role="group" aria-label={t.create.expiryLabel}>
          {[1, 7, 30].map((d) => (
            <Chip key={d} active={days === d} onClick={() => setDays(d)}>
              {t.create.days(d)}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <Label htmlFor="blessing" hint={`${blessingBytes}/120`}>
          {t.create.blessingLabel}
        </Label>
        <input
          id="blessing"
          value={blessing}
          onChange={(e) => {
            setBlessingIdx(null)
            setCustomBlessing(e.target.value)
          }}
          onBlur={touch('blessing')}
          aria-invalid={!!shown('blessing')}
          aria-describedby={shown('blessing') ? 'blessing-error' : undefined}
          className={`${inputClass} ${shown('blessing') ? inputInvalidClass : ''}`}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {t.create.blessings.map((b, i) => (
            <Chip key={i} active={blessingIdx === i} onClick={() => setBlessingIdx(i)} className="text-xs">
              {b}
            </Chip>
          ))}
        </div>
        {shown('blessing') && <FieldError id="blessing-error">{shown('blessing')}</FieldError>}
      </div>

      <PreviewRows
        rows={[
          { label: t.create.perSlot, value: perSlot },
          { label: t.create.expires, value: expiryLabel(days, LOCALE) },
          { label: t.create.walletTx, value: isConnected && !willApprove ? t.create.oneSign : t.create.twoSigns },
        ]}
      />

      {busy && <Steps steps={steps} />}

      <PrimaryButton
        loading={busy || switching}
        disabled={isConnected && !wrongChain && !LOCLA_ADDRESS}
        onClick={() => void submit()}
      >
        {!isConnected
          ? t.create.ctaConnect
          : wrongChain
            ? t.common.switchToArc
            : stage === 'approving'
              ? t.create.ctaApproving
              : stage === 'creating'
                ? t.create.ctaCreating
                : t.create.pack}
      </PrimaryButton>
      {isConnected && balance?.isZero() && <p className="text-sm text-fg-muted">{t.create.noUsdc}</p>}
    </Card>
  )
}
