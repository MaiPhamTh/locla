import { useMemo, useState } from 'react'
import { erc20Abi, isAddress, parseEventLogs, zeroAddress, zeroHash, type Address, type Hex } from 'viem'
import { useAccount, usePublicClient, useSignMessage, useSwitchChain, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink, Equal, PartyPopper, Shuffle } from 'lucide-react'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { CHAIN_ID, expiryLabel, friendlyError } from '@/lib/locla'
import { KIND, KISMET_ADDRESS, MAX_SLOTS, SPLIT, kismetAbi } from '@/lib/kismet'
import { USDC_TOKEN, formatToken, parseTokenAmount, type TokenInfo } from '@/lib/tokens'
import { deriveKeys, generateSecret, saveCreatedBlock, saveSecret } from '@/lib/loc'
import { DEFAULT_OCCASION, saveOccasion, type OccasionId } from '@/lib/occasions'
import { getBackupSignature, hasBackupCached, secretFromBackup } from '@/lib/backupKey'
import { useToken } from '@/hooks/useToken'
import { LOCALE, t } from '@/i18n'
import { EnvelopeArt } from './EnvelopeArt'
import { OccasionPicker } from './OccasionPicker'
import { CodeCard } from './CodeCard'
import { DeliveryPicker, LockedShare, TokenPicker, WindowPicker, type Delivery } from './CreateParts'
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

type Stage = 'idle' | 'signing' | 'approving' | 'creating'
type Field = 'amount' | 'slots' | 'blessing' | 'address'

interface Created {
  id: bigint
  secret: string
  delivery: Delivery
  lockedTo: string
  txHash: Hex
  blessing: string
  amountText: string
  symbol: string
  slots: number
  lucky: boolean
  occasion: OccasionId
}

export function CreateEnvelope() {
  const { address, chainId, isConnected } = useAccount()
  const { setOpen } = useModal()
  const { switchChain, isPending: switching } = useSwitchChain()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const { signMessageAsync } = useSignMessage()

  const [token, setToken] = useState<TokenInfo>(USDC_TOKEN)
  const { balance, allowance, refetch } = useToken(token)

  const [amount, setAmount] = useState('5')
  const [slots, setSlots] = useState('5')
  const [mode, setMode] = useState<number>(SPLIT.Equal)
  const [delivery, setDelivery] = useState<Delivery>('code')
  const [lockedTo, setLockedTo] = useState('')
  const [windowMin, setWindowMin] = useState(0)
  const [days, setDays] = useState(7)
  const [occasion, setOccasion] = useState<OccasionId>(DEFAULT_OCCASION)
  const [blessingIdx, setBlessingIdx] = useState<number | null>(0)
  const [customBlessing, setCustomBlessing] = useState('')
  const [stage, setStage] = useState<Stage>('idle')
  const [needsApproval, setNeedsApproval] = useState(false)
  const [recoverable, setRecoverable] = useState(true)
  const [needsBackup, setNeedsBackup] = useState(false)
  const [created, setCreated] = useState<Created | null>(null)
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const [submitted, setSubmitted] = useState(false)

  const presets = t.occasions.blessings[occasion]
  const blessing = blessingIdx !== null ? (presets[blessingIdx] ?? presets[0]) : customBlessing
  const toWallet = delivery === 'address'

  const pickOccasion = (next: OccasionId) => {
    setOccasion(next)
    // A preset blessing follows the occasion; custom text stays as typed.
    setBlessingIdx((idx) => (idx === null ? null : 0))
  }

  const totalRaw = useMemo(() => parseTokenAmount(amount, token), [amount, token])
  const minPerSlot = 10n ** BigInt(token.decimals - 2)
  const slotsN = toWallet ? 1 : Number(slots)
  const slotsValid = toWallet || (slots !== '' && Number.isInteger(slotsN) && slotsN >= 1 && slotsN <= MAX_SLOTS)
  const blessingBytes = new TextEncoder().encode(blessing).length
  const minTotal = slotsValid ? BigInt(slotsN) * minPerSlot : null

  const errors: Record<Field, string | null> = {
    amount: !totalRaw
      ? t.create.errAmount
      : minTotal !== null && totalRaw < minTotal
        ? t.create.errMin(formatToken(minTotal, token), slotsN, token.symbol)
        : balance !== undefined && totalRaw > balance
          ? t.create.errBalance(formatToken(balance, token), token.symbol)
          : null,
    slots: slotsValid ? null : t.create.errSlots,
    blessing: blessingBytes > 120 ? t.create.errBlessing : null,
    address: toWallet && !isAddress(lockedTo.trim()) ? t.create.errAddress : null,
  }
  const shown = (f: Field) => (touched[f] || submitted ? errors[f] : null)
  const touch = (f: Field) => () => setTouched((prev) => ({ ...prev, [f]: true }))
  const firstError = (['amount', 'slots', 'address', 'blessing'] as const).find((f) => errors[f])

  const busy = stage !== 'idle'
  const wrongChain = isConnected && chainId !== CHAIN_ID
  const useBackup = recoverable && !toWallet

  const submit = async () => {
    if (!isConnected || !address) return setOpen(true)
    if (wrongChain) return switchChain({ chainId: CHAIN_ID })
    if (!KISMET_ADDRESS || !publicClient) return
    setSubmitted(true)
    if (firstError || !totalRaw) {
      document.getElementById(firstError === 'address' ? 'locked-to' : (firstError ?? 'amount'))?.focus()
      return
    }
    try {
      const approve = allowance === undefined || allowance < totalRaw
      setNeedsApproval(approve)
      setNeedsBackup(useBackup)

      // A recoverable code comes from your wallet's backup signature, so ask for it first.
      let backup: Hex | undefined
      let codeIndex = 0
      if (useBackup) {
        setStage('signing')
        try {
          backup = await getBackupSignature(address, (message) => signMessageAsync({ message }))
          codeIndex = (
            await publicClient.readContract({
              address: KISMET_ADDRESS,
              abi: kismetAbi,
              functionName: 'envelopesOf',
              args: [address],
            })
          ).length
        } catch (err) {
          const text = friendlyError(err, t.errors)
          throw new Error(text === t.errors.rejected ? text : t.create.backupFailed)
        }
      }

      if (approve) {
        setStage('approving')
        const approveHash = await writeContractAsync({
          address: token.address,
          abi: erc20Abi,
          functionName: 'approve',
          args: [KISMET_ADDRESS, totalRaw],
          chainId: CHAIN_ID,
        })
        const approveReceipt = await publicClient.waitForTransactionReceipt({ hash: approveHash })
        if (approveReceipt.status !== 'success') throw new Error(t.create.approveFailed)
      }

      setStage('creating')
      const secret = toWallet ? '' : backup ? secretFromBackup(backup, codeIndex) : generateSecret()
      const keys = toWallet ? null : deriveKeys(secret)
      const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86_400)
      const hash = await writeContractAsync({
        address: KISMET_ADDRESS,
        abi: kismetAbi,
        functionName: 'createEnvelope',
        args: [
          {
            token: token.address,
            kind: toWallet ? KIND.Locked : KIND.Shared,
            split: toWallet ? SPLIT.Equal : mode,
            totalAmount: totalRaw,
            slots: slotsN,
            expiry,
            window: toWallet ? 0 : windowMin * 60,
            claimSigner: keys?.claimSigner ?? zeroAddress,
            seedHash: keys && mode === SPLIT.Lucky ? keys.seedHash : zeroHash,
            lockedTo: toWallet ? (lockedTo.trim() as Address) : zeroAddress,
            blessing: blessing.trim(),
          },
        ],
        chainId: CHAIN_ID,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.create.createFailed)

      const [event] = parseEventLogs({ abi: kismetAbi, eventName: 'EnvelopeCreated', logs: receipt.logs })
      if (!event) throw new Error(t.create.noEvent)
      if (!toWallet) saveSecret(address, event.args.id, secret, 2)
      saveOccasion(event.args.id, occasion, 2)
      saveCreatedBlock(event.args.id, receipt.blockNumber, 2)
      setCreated({
        id: event.args.id,
        secret,
        delivery,
        lockedTo: lockedTo.trim(),
        txHash: hash,
        blessing: blessing.trim(),
        amountText: formatToken(totalRaw, token),
        symbol: token.symbol,
        slots: slotsN,
        lucky: !toWallet && mode === SPLIT.Lucky,
        occasion,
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
          <EnvelopeArt open occasion={created.occasion}>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.create.deposited}</p>
            <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
              {created.amountText} <span className="text-base">{created.symbol}</span>
            </p>
            <p className="mt-1 line-clamp-2 text-xs font-medium text-plum">{created.blessing}</p>
          </EnvelopeArt>
        </div>
        <div className="pt-10" role="status">
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold text-fg">
            <PartyPopper size={20} aria-hidden className="text-lixi-500" />
            {t.create.ready}
          </h2>
          {created.delivery === 'address' ? (
            <LockedShare id={created.id} lockedTo={created.lockedTo} occasion={created.occasion} />
          ) : (
            <CodeCard
              id={created.id}
              secret={created.secret}
              version={2}
              summary={{
                amountText: created.amountText,
                symbol: created.symbol,
                blessing: created.blessing,
                slots: created.slots,
                lucky: created.lucky,
                occasion: created.occasion,
              }}
            />
          )}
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
    ...(needsBackup ? [{ label: t.create.stepBackup, state: stage === 'signing' ? 'active' : 'done' } as StepItem] : []),
    ...(needsApproval ? [{ label: t.create.stepApprove, state: stage === 'approving' ? 'active' : 'done' } as StepItem] : []),
    { label: t.create.stepCreate, state: stage === 'creating' ? 'active' : 'todo' },
  ]

  const perSlot =
    totalRaw && slotsValid && minTotal !== null && totalRaw >= minTotal
      ? mode === SPLIT.Equal || toWallet
        ? `${formatToken(totalRaw / BigInt(slotsN), token)} ${token.symbol}`
        : t.create.perSlotLucky
      : '-'
  const willApprove = allowance === undefined || !totalRaw || allowance < totalRaw
  const signatureCount = 1 + (isConnected && !willApprove ? 0 : 1) + (useBackup && !hasBackupCached(address) ? 1 : 0)

  return (
    <Card className="space-y-6">
      <EnvelopeArt open={false} occasion={occasion} className="animate-bob">
        <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.create.pack}</p>
        <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
          {totalRaw ? formatToken(totalRaw, token) : '0.00'} <span className="text-base">{token.symbol}</span>
        </p>
        <p className="mt-1 line-clamp-2 text-xs font-medium text-plum">{blessing || t.common.fallbackBlessing}</p>
      </EnvelopeArt>

      <OccasionPicker value={occasion} onChange={pickOccasion} />
      <TokenPicker value={token} onChange={setToken} />
      <DeliveryPicker value={delivery} onChange={setDelivery} />

      {toWallet && (
        <div>
          <Label htmlFor="locked-to">{t.create.addressLabel}</Label>
          <input
            id="locked-to"
            value={lockedTo}
            onChange={(e) => setLockedTo(e.target.value)}
            onBlur={touch('address')}
            placeholder="0x..."
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!!shown('address')}
            aria-describedby={shown('address') ? 'locked-to-error' : undefined}
            className={`${inputClass} font-mono ${shown('address') ? inputInvalidClass : ''}`}
          />
          {shown('address') && <FieldError id="locked-to-error">{shown('address')}</FieldError>}
        </div>
      )}

      <div>
        <Label htmlFor="amount" hint={balance !== undefined ? t.create.youHave(`${formatToken(balance, token)} ${token.symbol}`) : undefined}>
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

      {!toWallet && (
        <>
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
                { id: SPLIT.Equal, icon: Equal, title: t.create.equalTitle, sub: t.create.equalSub },
                { id: SPLIT.Lucky, icon: Shuffle, title: t.create.luckyTitle, sub: t.create.luckySub },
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
            {mode === SPLIT.Lucky && <p className="mt-2 text-xs text-fg-muted">{t.create.luckyNote}</p>}
          </div>

          <WindowPicker value={windowMin} onChange={setWindowMin} />
        </>
      )}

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
          {presets.map((b, i) => (
            <Chip key={i} active={blessingIdx === i} onClick={() => setBlessingIdx(i)} className="text-xs">
              {b}
            </Chip>
          ))}
        </div>
        {shown('blessing') && <FieldError id="blessing-error">{shown('blessing')}</FieldError>}
      </div>

      {!toWallet && (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl bg-surface-muted p-3">
          <input
            type="checkbox"
            checked={recoverable}
            onChange={(e) => setRecoverable(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-success"
          />
          <span>
            <span className="block text-sm font-bold text-fg">{t.create.recoverable}</span>
            <span className="block text-xs text-fg-muted">{t.create.recoverableHint}</span>
          </span>
        </label>
      )}

      <PreviewRows
        rows={[
          { label: t.create.perSlot, value: perSlot },
          { label: t.create.expires, value: expiryLabel(days, LOCALE) },
          { label: t.create.walletTx, value: t.create.signatures(signatureCount) },
        ]}
      />

      {busy && <Steps steps={steps} />}

      <PrimaryButton
        loading={busy || switching}
        disabled={isConnected && !wrongChain && !KISMET_ADDRESS}
        onClick={() => void submit()}
      >
        {!isConnected
          ? t.create.ctaConnect
          : wrongChain
            ? t.common.switchToArc
            : stage === 'signing'
              ? t.create.ctaSigning
              : stage === 'approving'
                ? t.create.ctaApproving
                : stage === 'creating'
                  ? t.create.ctaCreating
                  : t.create.pack}
      </PrimaryButton>
      {isConnected && balance === 0n && <p className="text-sm text-fg-muted">{t.create.noToken(token.symbol)}</p>}
    </Card>
  )
}
