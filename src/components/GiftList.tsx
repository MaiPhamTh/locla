import { useEffect, useMemo, useState } from 'react'
import { erc20Abi, parseEventLogs } from 'viem'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { CHAIN_ID, expiryLabel, friendlyError } from '@/lib/locla'
import { KISMET_ADDRESS, kismetAbi } from '@/lib/kismet'
import { USDC_TOKEN, formatToken, type TokenInfo } from '@/lib/tokens'
import { deriveKeys, generateSecret, saveCreatedBlock, saveGiftSecrets } from '@/lib/loc'
import { DEFAULT_OCCASION, saveOccasion, type OccasionId } from '@/lib/occasions'
import { MAX_GIFTS, parseGiftList, totalRaw, utf8Length } from '@/lib/giftList'
import { buildShareLink } from '@/lib/share'
import { nowSeconds } from '@/lib/stats'
import { useToken } from '@/hooks/useToken'
import { LOCALE, t } from '@/i18n'
import { GiftListResults, type GiftResultRow } from './GiftListResults'
import { OccasionPicker } from './OccasionPicker'
import { TokenPicker } from './CreateParts'
import { Card, Chip, FieldError, Label, PreviewRows, PrimaryButton, inputClass, inputInvalidClass } from './ui'

export function GiftList() {
  const { address, chainId, isConnected } = useAccount()
  const { setOpen } = useModal()
  const { switchChain, isPending: switching } = useSwitchChain()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()

  const [token, setToken] = useState<TokenInfo>(USDC_TOKEN)
  const { balance, refetch } = useToken(token)

  const [text, setText] = useState('')
  const [occasion, setOccasion] = useState<OccasionId>(DEFAULT_OCCASION)
  const [blessingIdx, setBlessingIdx] = useState<number | null>(0)
  const [customBlessing, setCustomBlessing] = useState('')
  const [days, setDays] = useState(7)
  const [submitted, setSubmitted] = useState(false)
  const [rows, setRows] = useState<GiftResultRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [base, setBase] = useState<string>()

  useEffect(() => {
    let alive = true
    void buildShareLink('/').then((url) => {
      if (alive) setBase(url)
    })
    return () => {
      alive = false
    }
  }, [])

  const presets = t.occasions.blessings[occasion]
  const blessing = blessingIdx !== null ? (presets[blessingIdx] ?? presets[0]) : customBlessing
  const parsed = useMemo(() => parseGiftList(text, token.decimals), [text, token.decimals])
  const total = totalRaw(parsed.rows)
  const wrongChain = isConnected && chainId !== CHAIN_ID

  const blessingTooLong = utf8Length(blessing) > 120
  const overBalance = balance !== undefined && total > balance
  const formError = submitted
    ? parsed.rows.length === 0
      ? t.gift.emptyList
      : blessingTooLong
        ? t.create.errBlessing
        : overBalance
          ? t.gift.errBalance(formatToken(balance, token), formatToken(total, token))
          : null
    : null

  /** Creates one envelope holding a separate code for every person, in a single transaction. */
  const run = async (list: GiftResultRow[]) => {
    if (!address || !publicClient || !KISMET_ADDRESS) return
    setBusy(true)
    setRows(list.map((r) => ({ ...r, state: 'active', error: undefined })))
    try {
      // The contract wants the code signers in ascending order, so sort before sending.
      const entries = list
        .map((row, index) => {
          const secret = generateSecret()
          return { index, row, secret, signer: deriveKeys(secret).claimSigner }
        })
        .sort((x, y) => (BigInt(x.signer) < BigInt(y.signer) ? -1 : 1))
      const need = entries.reduce((sum, e) => sum + e.row.amountRaw, 0n)

      const allowance = await publicClient.readContract({
        address: token.address,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [address, KISMET_ADDRESS],
      })
      if (allowance < need) {
        const approveHash = await writeContractAsync({
          address: token.address,
          abi: erc20Abi,
          functionName: 'approve',
          args: [KISMET_ADDRESS, need],
          chainId: CHAIN_ID,
        })
        const approved = await publicClient.waitForTransactionReceipt({ hash: approveHash })
        if (approved.status !== 'success') throw new Error(t.create.approveFailed)
      }

      const hash = await writeContractAsync({
        address: KISMET_ADDRESS,
        abi: kismetAbi,
        functionName: 'createPerCodeEnvelope',
        args: [
          token.address,
          BigInt(nowSeconds() + days * 86_400),
          0,
          blessing.trim(),
          entries.map((e) => e.signer),
          entries.map((e) => e.row.amountRaw),
        ],
        chainId: CHAIN_ID,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.create.createFailed)
      const [event] = parseEventLogs({ abi: kismetAbi, eventName: 'EnvelopeCreated', logs: receipt.logs })
      if (!event) throw new Error(t.create.noEvent)

      const id = event.args.id
      saveGiftSecrets(address, id, entries.map((e) => e.secret))
      saveOccasion(id, occasion, 2)
      saveCreatedBlock(id, receipt.blockNumber, 2)
      const byIndex = new Map(entries.map((e) => [e.index, e.secret]))
      setRows(list.map((row, index) => ({ ...row, state: 'done', id, secret: byIndex.get(index) })))
      void refetch()
    } catch (err) {
      const error = friendlyError(err, t.errors)
      setRows(list.map((row) => ({ ...row, state: 'error', error })))
      toast.error(error)
    } finally {
      setBusy(false)
    }
  }

  const start = () => {
    if (!isConnected || !address) return setOpen(true)
    if (wrongChain) return switchChain({ chainId: CHAIN_ID })
    setSubmitted(true)
    if (parsed.rows.length === 0 || blessingTooLong || overBalance) return
    const initial: GiftResultRow[] = parsed.rows.map((r) => ({ name: r.name, amountRaw: r.amountRaw, state: 'todo' }))
    setRows(initial)
    void run(initial)
  }

  if (rows) {
    return (
      <Card>
        <GiftListResults
          rows={rows}
          token={token}
          occasion={occasion}
          base={base}
          busy={busy}
          onContinue={() => void run(rows)}
          onStartOver={() => {
            setRows(null)
            setSubmitted(false)
          }}
        />
      </Card>
    )
  }

  const signatureCount = 2

  return (
    <Card className="space-y-6">
      <p className="text-sm text-fg-muted">{t.gift.intro}</p>

      <TokenPicker value={token} onChange={setToken} />

      <OccasionPicker
        value={occasion}
        onChange={(next) => {
          setOccasion(next)
          setBlessingIdx((idx) => (idx === null ? null : 0))
        }}
      />

      <div>
        <Label htmlFor="gift-list" hint={t.gift.listHint}>
          {t.gift.listLabel}
        </Label>
        <textarea
          id="gift-list"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.gift.listPlaceholder}
          aria-describedby="gift-list-errors"
          className={`${inputClass} resize-y font-mono text-base ${parsed.errors.length > 0 ? inputInvalidClass : ''}`}
        />
        <div id="gift-list-errors" className="mt-2 space-y-1">
          {parsed.errors.slice(0, 4).map((e) => (
            <FieldError key={`${e.line}-${e.code}`}>{t.gift.lineError(e.line, t.gift.errorText[e.code])}</FieldError>
          ))}
          {parsed.errors.length > 4 && <p className="text-xs text-fg-muted">+{parsed.errors.length - 4}</p>}
        </div>
      </div>

      <div>
        <Label htmlFor="gift-blessing">{t.create.blessingLabel}</Label>
        <input
          id="gift-blessing"
          value={blessing}
          onChange={(e) => {
            setBlessingIdx(null)
            setCustomBlessing(e.target.value)
          }}
          className={inputClass}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {presets.map((b, i) => (
            <Chip key={i} active={blessingIdx === i} onClick={() => setBlessingIdx(i)} className="text-xs">
              {b}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <Label>{t.create.expiryLabel}</Label>
        <div className="flex flex-wrap gap-2">
          {[1, 7, 30].map((d) => (
            <Chip key={d} active={days === d} onClick={() => setDays(d)}>
              {t.create.days(d)}
            </Chip>
          ))}
        </div>
      </div>

      <p className="rounded-2xl bg-surface-muted p-3 text-xs text-fg-muted">{t.gift.oneEnvelopeNote}</p>

      <PreviewRows
        rows={[
          { label: t.gift.people, value: `${parsed.rows.length} / ${MAX_GIFTS}` },
          { label: t.gift.total, value: `${formatToken(total, token)} ${token.symbol}` },
          { label: t.create.expires, value: expiryLabel(days, LOCALE) },
          { label: t.create.walletTx, value: t.create.signatures(signatureCount) },
        ]}
      />

      {formError && <FieldError>{formError}</FieldError>}

      <PrimaryButton loading={switching} onClick={start} disabled={isConnected && !wrongChain && !KISMET_ADDRESS}>
        {!isConnected ? t.gift.ctaConnect : wrongChain ? t.common.switchToArc : t.gift.ctaCreate(parsed.rows.length)}
      </PrimaryButton>
    </Card>
  )
}
