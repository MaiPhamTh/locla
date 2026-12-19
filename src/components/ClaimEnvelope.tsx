import { Suspense, lazy, useCallback, useMemo, useState } from 'react'
import { parseEventLogs, type Address, type Hex } from 'viem'
import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ClipboardPaste, Clock, ExternalLink, Gift, ScanLine, Users } from 'lucide-react'
import { buildTxExplorerUrl } from '@/onchain-facts'
import {
  CHAIN_ID,
  LOCLA_ADDRESS,
  MODE_LUCKY,
  envelopeStatus,
  formatDate,
  friendlyError,
  locLaAbi,
  shortAddress,
} from '@/lib/locla'
import { KIND, KISMET_ADDRESS, SPLIT, effectiveExpiry, kismetAbi, kismetStatus } from '@/lib/kismet'
import { fetchPublishedCodes } from '@/lib/kismetLogs'
import { claimData } from '@/lib/merkle'
import { USDC_TOKEN, formatToken, tokenByAddress, type TokenInfo } from '@/lib/tokens'
import { deriveKeys, parseCode, saveReceived, signClaim } from '@/lib/loc'
import { nowSeconds } from '@/lib/stats'
import { useUsdc } from '@/hooks/useUsdc'
import { LOCALE, t } from '@/i18n'
import { Confetti } from './Confetti'
import { EnvelopeArt } from './EnvelopeArt'
import { Card, FieldError, GhostButton, Label, PrimaryButton, inputClass, inputInvalidClass } from './ui'

interface Won {
  amount: bigint
  txHash: Hex
  token: TokenInfo
}

/** What the screen needs to know about an envelope, whichever contract it lives on. */
interface View {
  creator: Address
  blessing: string
  slots: number
  slotsLeft: number
  lucky: boolean
  expiry: bigint
  token: TokenInfo
  status: 'active' | 'expired' | 'full' | 'cancelled' | 'refunded' | 'empty'
  matches: boolean
  alreadyClaimed: boolean
  lockedTo?: Address
  windowMinutes: number
}

// The camera scanner and its fallback decoder load only when someone taps "Scan QR".
const QrScanner = lazy(() => import('./QrScanner').then((m) => ({ default: m.QrScanner })))

export function ClaimEnvelope({ initialCode }: { initialCode: string }) {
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
  const version = parsed?.version ?? 1
  const keys = useMemo(() => (parsed?.secret ? deriveKeys(parsed.secret) : null), [parsed])

  const v1 = useReadContract({
    address: LOCLA_ADDRESS,
    abi: locLaAbi,
    functionName: 'getEnvelope',
    args: parsed ? [parsed.id] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!parsed && version === 1 && !!LOCLA_ADDRESS, retry: false, refetchInterval: 10_000 },
  })
  const v1Claimed = useReadContract({
    address: LOCLA_ADDRESS,
    abi: locLaAbi,
    functionName: 'hasClaimed',
    args: parsed && address ? [parsed.id, address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!parsed && version === 1 && !!address && !!LOCLA_ADDRESS },
  })
  const v2 = useReadContract({
    address: KISMET_ADDRESS,
    abi: kismetAbi,
    functionName: 'getEnvelope',
    args: parsed ? [parsed.id] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!parsed && version === 2 && !!KISMET_ADDRESS, retry: false, refetchInterval: 10_000 },
  })
  const v2Claimed = useReadContract({
    address: KISMET_ADDRESS,
    abi: kismetAbi,
    functionName: 'hasClaimed',
    args: parsed && address ? [parsed.id, address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!parsed && version === 2 && !!address && !!KISMET_ADDRESS },
  })
  const v2Code = useReadContract({
    address: KISMET_ADDRESS,
    abi: kismetAbi,
    functionName: 'codeStatus',
    args: parsed && keys ? [parsed.id, keys.claimSigner] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!parsed && !!keys && version === 2 && !!KISMET_ADDRESS, refetchInterval: 10_000 },
  })

  const env2 = v2.data
  const perCode = !!env2 && env2.kind === KIND.PerCode
  const codes = useQuery({
    queryKey: ['codes', parsed?.id.toString()],
    queryFn: () => fetchPublishedCodes(parsed!.id, publicClient),
    enabled: perCode && !!parsed,
    staleTime: 60_000,
  })
  const myCode = perCode && keys && codes.data ? claimData(codes.data, keys.claimSigner) : null

  const nowSec = nowSeconds()
  let info: View | null = null
  if (version === 1 && v1.data) {
    const env = v1.data
    info = {
      creator: env.creator,
      blessing: env.blessing,
      slots: env.slots,
      slotsLeft: env.slots - env.claimedCount,
      lucky: env.mode === MODE_LUCKY,
      expiry: env.expiry,
      token: USDC_TOKEN,
      status: envelopeStatus(env),
      matches: !!keys && keys.claimSigner === env.claimSigner,
      alreadyClaimed: v1Claimed.data === true,
      windowMinutes: 0,
    }
  } else if (version === 2 && env2) {
    const locked = env2.kind === KIND.Locked
    info = {
      creator: env2.creator,
      blessing: env2.blessing,
      slots: env2.slots,
      slotsLeft: env2.slots - env2.claimedCount - env2.revokedCount,
      lucky: env2.split === SPLIT.Lucky,
      expiry: effectiveExpiry(env2),
      token: tokenByAddress(env2.token),
      status: kismetStatus(env2, nowSec),
      matches: locked ? true : perCode ? !!myCode : !!keys && keys.claimSigner === env2.claimSigner,
      alreadyClaimed: locked ? env2.claimedCount > 0 : perCode ? (v2Code.data ?? 0) !== 0 : v2Claimed.data === true,
      lockedTo: locked ? env2.lockedTo : undefined,
      windowMinutes: Math.round(env2.window / 60),
    }
  }

  const loading = version === 1 ? v1.isLoading : v2.isLoading || (perCode && codes.isLoading)
  const loadFailed = version === 1 ? v1.isError : v2.isError
  const wrongChain = isConnected && chainId !== CHAIN_ID

  const [scanning, setScanning] = useState(false)
  const onScan = useCallback((code: string) => {
    setInput(code)
    setWon(null)
    setScanning(false)
  }, [])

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
    if (!parsed || !publicClient || !info) return
    setClaiming(true)
    try {
      let hash: Hex
      if (version === 1) {
        if (!LOCLA_ADDRESS || !keys) return
        const { signature, seed } = await signClaim({
          secret: parsed.secret,
          id: parsed.id,
          recipient: address,
          chainId: CHAIN_ID,
          verifyingContract: LOCLA_ADDRESS,
        })
        hash = await writeContractAsync({
          address: LOCLA_ADDRESS,
          abi: locLaAbi,
          functionName: 'claim',
          args: [parsed.id, address, seed, signature],
          chainId: CHAIN_ID,
        })
      } else {
        if (!KISMET_ADDRESS || !env2) return
        if (env2.kind === KIND.Locked) {
          hash = await writeContractAsync({
            address: KISMET_ADDRESS,
            abi: kismetAbi,
            functionName: 'claimLocked',
            args: [parsed.id],
            chainId: CHAIN_ID,
          })
        } else {
          if (!keys) return
          const { signature, seed } = await signClaim({
            version: 2,
            secret: parsed.secret,
            id: parsed.id,
            recipient: address,
            chainId: CHAIN_ID,
            verifyingContract: KISMET_ADDRESS,
          })
          hash =
            env2.kind === KIND.PerCode && myCode
              ? await writeContractAsync({
                  address: KISMET_ADDRESS,
                  abi: kismetAbi,
                  functionName: 'claimCode',
                  args: [parsed.id, address, keys.claimSigner, myCode.amount, myCode.proof, signature],
                  chainId: CHAIN_ID,
                })
              : await writeContractAsync({
                  address: KISMET_ADDRESS,
                  abi: kismetAbi,
                  functionName: 'claim',
                  args: [parsed.id, address, seed, signature],
                  chainId: CHAIN_ID,
                })
        }
      }
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.claim.claimFailed)
      const amount =
        version === 1
          ? (parseEventLogs({ abi: locLaAbi, eventName: 'EnvelopeClaimed', logs: receipt.logs })[0]?.args.amount ?? 0n)
          : (parseEventLogs({ abi: kismetAbi, eventName: 'EnvelopeClaimed', logs: receipt.logs })[0]?.args.amount ?? 0n)
      saveReceived(address, {
        id: parsed.id.toString(),
        v: version,
        symbol: info.token.symbol,
        amountRaw: amount.toString(),
        txHash: hash,
        at: nowSeconds() * 1000,
      })
      setWon({ amount, txHash: hash, token: info.token })
      void Promise.all([v1.refetch(), v2.refetch(), v2Claimed.refetch(), v2Code.refetch(), refetchBalance()])
    } catch (err) {
      toast.error(friendlyError(err, t.errors))
    } finally {
      setClaiming(false)
    }
  }

  const canClaim = !!info && info.matches && info.status === 'active' && !info.alreadyClaimed
  const statusCopy: Record<string, string> = {
    expired: t.claim.expired,
    full: t.claim.full,
    refunded: t.claim.refunded,
    cancelled: t.claim.refunded,
    empty: t.claim.empty,
  }
  const note = !info
    ? null
    : !info.matches
      ? t.claim.mismatch
      : info.alreadyClaimed
        ? version === 2 && perCode
          ? t.claim.codeUsed
          : t.claim.already
        : info.status !== 'active'
          ? statusCopy[info.status]
          : null

  const badFormat = !!input.trim() && !parsed
  const notFound = !!parsed && loadFailed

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
              placeholder="KSM-12-ABCD-EFGH-JKLM-NPQR"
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
            <GhostButton onClick={() => setScanning(true)} aria-label={t.scanner.openAria} className="shrink-0">
              <ScanLine size={16} aria-hidden />
              {t.scanner.open}
            </GhostButton>
          </div>
          {scanning && (
            <Suspense fallback={null}>
              <QrScanner onResult={onScan} onClose={() => setScanning(false)} />
            </Suspense>
          )}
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
          <p className="mx-auto max-w-xs text-sm text-fg-muted">{t.claim.emptyBody}</p>
        </div>
      )}

      {parsed && loading && (
        <div role="status" aria-label={t.claim.loading} className="h-48 animate-pulse rounded-3xl bg-surface-muted" />
      )}

      {info && !won && (
        <>
          <div className="pt-4">
            <EnvelopeArt open={false} occasion={parsed?.occasion}>
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.claim.blessing}</p>
              <p className="line-clamp-3 px-2 font-display text-lg font-extrabold leading-snug text-lixi-700">
                {info.blessing || t.common.fallbackBlessing}
              </p>
            </EnvelopeArt>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-2xl bg-surface-muted p-3">
              <dt className="flex items-center gap-1.5 text-xs text-fg-muted">
                <Gift size={13} aria-hidden /> {t.claim.from}
              </dt>
              <dd className="mt-0.5 font-semibold">{shortAddress(info.creator)}</dd>
            </div>
            <div className="rounded-2xl bg-surface-muted p-3">
              <dt className="flex items-center gap-1.5 text-xs text-fg-muted">
                <Users size={13} aria-hidden /> {t.claim.remaining}
              </dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{t.claim.slotsLine(info.slotsLeft, info.slots, info.lucky)}</dd>
            </div>
            <div className="col-span-2 rounded-2xl bg-surface-muted p-3">
              <dt className="flex items-center gap-1.5 text-xs text-fg-muted">
                <Clock size={13} aria-hidden /> {t.claim.expiry}
              </dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{formatDate(info.expiry, LOCALE)}</dd>
            </div>
          </dl>
          {info.lockedTo && <p className="text-sm text-fg-muted">{t.claim.lockedFor(shortAddress(info.lockedTo))}</p>}
          {info.windowMinutes > 0 && <p className="text-sm text-fg-muted">{t.claim.timedNote(info.windowMinutes)}</p>}
          {note && <FieldError>{note}</FieldError>}
        </>
      )}

      {won && (
        <div className="space-y-4 pt-2 text-center" role="status">
          <EnvelopeArt open occasion={parsed?.occasion}>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-lixi-700">{t.claim.youGot}</p>
            <p className="font-display text-3xl font-extrabold tabular-nums text-lixi-700">
              {formatToken(won.amount, won.token)} <span className="text-base">{won.token.symbol}</span>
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
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-success underline-offset-4 hover:underline"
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
      {!won && isConnected && <p className="text-sm text-fg-muted">{t.claim.gasNote}</p>}
    </Card>
  )
}
