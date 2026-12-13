import { useMemo, useState } from 'react'
import { parseEventLogs } from 'viem'
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ClipboardPaste, Clock, ExternalLink, Gift, Users } from 'lucide-react'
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
import { useI18n } from '@/i18n/context'
import { Confetti } from './Confetti'
import { EnvelopeArt } from './EnvelopeArt'
import { Card, FieldError, GhostButton, Label, PrimaryButton, inputClass, inputInvalidClass } from './ui'

interface Won {
  amount: bigint
  txHash: `0x${string}`
}

export function ClaimEnvelope({ initialCode }: { initialCode: string }) {
  const { t, locale } = useI18n()
  const { address, chainId, isConnected } = useAccount()
  const { setOpen } = useModal()
  const { switchChain, isPending: switching } = useSwitchChain()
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

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text.trim()) return toast.info(t.claim.pasteEmpty)
      setInput(text.trim())
      setWon(null)
    } catch {
      toast.error(t.claim.pasteDenied)
    }
  }

  const claim = async () => {
    if (!isConnected || !address) return setOpen(true)
    if (wrongChain) return switchChain({ chainId: CHAIN_ID })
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
      if (receipt.status !== 'success') throw new Error(t.claim.claimFailed)
      const [event] = parseEventLogs({ abi: locLaAbi, eventName: 'EnvelopeClaimed', logs: receipt.logs })
      const amount = event?.args.amount ?? 0n
      saveReceived(address, { id: parsed.id.toString(), amountRaw: amount.toString(), txHash: hash, at: Date.now() })
      setWon({ amount, txHash: hash })
      void Promise.all([envQuery.refetch(), claimedQuery.refetch(), refetchBalance()])
    } catch (err) {
      toast.error(friendlyError(err, t.errors))
    } finally {
      setClaiming(false)
    }
  }

  const slotsLeft = env ? env.slots - env.claimedCount : 0
  const canClaim = !!env && matches && status === 'active' && !alreadyClaimed
  const statusCopy: Record<string, string> = {
    expired: t.claim.expired,
    full: t.claim.full,
    refunded: t.claim.refunded,
    empty: t.claim.empty,
  }
  const note = !env
    ? null
    : !matches
      ? t.claim.mismatch
      : alreadyClaimed
        ? t.claim.already
        : status && status !== 'active'
          ? statusCopy[status]
          : null

  const badFormat = !!input.trim() && !parsed
  const notFound = !!parsed && envQuery.isError

  return (
    <Card className="relative space-y-5 overflow-hidden">
      {won && <Confetti />}

      {!won && (
        <div>
          <Label htmlFor="claim-code">{t.claim.label}</Label>
          <div className="flex gap-2">
            <input
              id="claim-code"
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                setWon(null)
              }}
              placeholder="LOC-12-ABCD-EFGH-JKLM-NPQR"
              spellCheck={false}
              autoCapitalize="characters"
              autoComplete="off"
              aria-invalid={badFormat || notFound}
              aria-describedby={badFormat ? 'claim-code-error' : undefined}
              className={`${inputClass} min-w-0 flex-1 font-mono tracking-wide ${badFormat || notFound ? inputInvalidClass : ''}`}
            />
            <GhostButton onClick={() => void paste()} aria-label={t.claim.pasteAria} className="shrink-0">
              <ClipboardPaste size={16} aria-hidden />
              {t.claim.paste}
            </GhostButton>
          </div>
          {badFormat && <FieldError id="claim-code-error">{t.claim.badFormat}</FieldError>}
          {notFound && <FieldError>{t.claim.notFound}</FieldError>}
        </div>
      )}

      {!input.trim() && !won && (
        <div className="space-y-3 pt-2 text-center">
          <EnvelopeArt open={false} className="animate-bob">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.claim.emptyKicker}</p>
            <p className="font-display text-xl font-extrabold text-lixi-700">{t.claim.emptyTitle}</p>
          </EnvelopeArt>
          <p className="mx-auto max-w-xs text-sm text-ink-soft">{t.claim.emptyBody}</p>
        </div>
      )}

      {parsed && envQuery.isLoading && (
        <div role="status" aria-label={t.claim.loading} className="h-48 animate-pulse rounded-3xl bg-cream-100" />
      )}

      {env && !won && (
        <>
          <div className="pt-4">
            <EnvelopeArt open={false}>
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.claim.blessing}</p>
              <p className="line-clamp-3 px-2 font-display text-lg font-extrabold leading-snug text-lixi-700">
                {env.blessing || t.common.fallbackBlessing}
              </p>
            </EnvelopeArt>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-2xl bg-cream-100 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Gift size={13} aria-hidden /> {t.claim.from}
              </dt>
              <dd className="mt-0.5 font-semibold">{shortAddress(env.creator)}</dd>
            </div>
            <div className="rounded-2xl bg-cream-100 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Users size={13} aria-hidden /> {t.claim.remaining}
              </dt>
              <dd className="mt-0.5 font-semibold tabular-nums">
                {t.claim.slotsLine(slotsLeft, env.slots, env.mode === MODE_LUCKY)}
              </dd>
            </div>
            <div className="col-span-2 rounded-2xl bg-cream-100 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Clock size={13} aria-hidden /> {t.claim.expiry}
              </dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{formatDate(env.expiry, locale)}</dd>
            </div>
          </dl>
          {note && <FieldError>{note}</FieldError>}
        </>
      )}

      {won && (
        <div className="space-y-4 pt-2 text-center" role="status">
          <EnvelopeArt open>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.claim.youGot}</p>
            <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
              {Amount.fromRaw(won.amount, USDC_DECIMALS).toFixed(2)} <span className="text-base">USDC</span>
            </p>
          </EnvelopeArt>
          <h2 className="pt-12 font-display text-xl font-extrabold">{t.claim.arrived}</h2>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <GhostButton
              onClick={() => {
                setInput('')
                setWon(null)
              }}
            >
              {t.claim.another}
            </GhostButton>
            <a
              href={buildTxExplorerUrl(CHAIN_ID, won.txHash)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-jade-700 underline-offset-4 hover:underline"
            >
              {t.common.viewTx} <ExternalLink size={14} aria-hidden />
              <span className="sr-only">{t.common.newTab}</span>
            </a>
          </div>
        </div>
      )}

      {!won && (
        <PrimaryButton
          loading={claiming || switching}
          disabled={isConnected && !wrongChain && !canClaim}
          onClick={() => void claim()}
        >
          {!isConnected
            ? t.claim.ctaConnect
            : wrongChain
              ? t.common.switchToArc
              : claiming
                ? t.claim.ctaOpening
                : t.claim.ctaOpen}
        </PrimaryButton>
      )}
      {!won && isConnected && <p className="text-sm text-ink-soft">{t.claim.gasNote}</p>}
    </Card>
  )
}
