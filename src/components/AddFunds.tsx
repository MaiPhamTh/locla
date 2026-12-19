import { useRef, useState } from 'react'
import { useAccount } from 'wagmi'
import { useModal } from 'connectkit'
import { toast } from 'sonner'
import { ExternalLink } from 'lucide-react'
import { useUsdc } from '@/hooks/useUsdc'
import { STEP_ORDER, isStepName, stepStates, validBridgeAmount, type StepEvent } from '@/lib/bridgeEvents'
import { t } from '@/i18n'
import { Card, Chip, FieldError, GhostButton, Label, PrimaryButton, Steps, inputClass, inputInvalidClass, type StepItem } from './ui'

// The bridge SDK is large. It is imported only when someone starts a bridge.
type BridgeModule = typeof import('@/lib/bridge')
type Source = BridgeModule['SOURCES'][number]['chain']

const SOURCE_LABELS: { chain: Source | string; label: string }[] = [
  { chain: 'Ethereum_Sepolia', label: 'Ethereum Sepolia' },
  { chain: 'Base_Sepolia', label: 'Base Sepolia' },
  { chain: 'Arbitrum_Sepolia', label: 'Arbitrum Sepolia' },
  { chain: 'Optimism_Sepolia', label: 'Optimism Sepolia' },
  { chain: 'Avalanche_Fuji', label: 'Avalanche Fuji' },
  { chain: 'Polygon_Amoy_Testnet', label: 'Polygon Amoy' },
]

type Phase = 'form' | 'reviewing' | 'ready' | 'bridging' | 'stopped' | 'done'

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : ''
  if (/reject|denied|cancel/i.test(message)) return t.errors.rejected
  return message || t.errors.generic
}

export function AddFunds() {
  const { isConnected, connector } = useAccount()
  const { setOpen } = useModal()
  const { refetch } = useUsdc()

  const [source, setSource] = useState<string>(SOURCE_LABELS[0].chain)
  const [amount, setAmount] = useState('5')
  const [phase, setPhase] = useState<Phase>('form')
  const [fees, setFees] = useState<Awaited<ReturnType<BridgeModule['estimateFees']>>>([])
  const [events, setEvents] = useState<Record<string, StepEvent | undefined>>({})
  const [error, setError] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)

  // Kept between clicks: the SDK module, the wallet adapter, and a stopped transfer to resume.
  const sdk = useRef<BridgeModule>()
  const adapter = useRef<Awaited<ReturnType<BridgeModule['createAdapter']>>>()
  const stopped = useRef<Awaited<ReturnType<BridgeModule['runBridge']>>['result']>()

  const amountValid = validBridgeAmount(amount)
  const busy = phase === 'reviewing' || phase === 'bridging'
  const sourceLabel = SOURCE_LABELS.find((s) => s.chain === source)?.label ?? source

  const changeInputs = (apply: () => void) => {
    apply()
    if (phase === 'ready') setPhase('form')
  }

  const onStep = (event: StepEvent) => setEvents((prev) => ({ ...prev, [event.name]: event }))

  const review = async () => {
    if (!isConnected || !connector) return setOpen(true)
    setTouched(true)
    if (!amountValid) return document.getElementById('bridge-amount')?.focus()
    setError(null)
    setPhase('reviewing')
    try {
      sdk.current ??= await import('@/lib/bridge')
      const provider: unknown = await connector.getProvider()
      if (!provider) throw new Error(t.funds.noProvider)
      adapter.current = await sdk.current.createAdapter(provider)
      setFees(await sdk.current.estimateFees(adapter.current, source as Source, amount.trim()))
      setPhase('ready')
    } catch (err) {
      setError(errorText(err))
      setPhase('form')
    }
  }

  const finish = (outcome: Awaited<ReturnType<BridgeModule['runBridge']>>) => {
    for (const step of outcome.steps) onStep(step)
    if (outcome.ok) {
      stopped.current = undefined
      setPhase('done')
      toast.success(t.funds.done)
      void refetch()
      window.setTimeout(() => void refetch(), 10_000)
    } else {
      stopped.current = outcome.result
      setPhase('stopped')
    }
  }

  const bridge = async () => {
    if (!sdk.current || !adapter.current) return
    setError(null)
    setEvents({})
    setPhase('bridging')
    try {
      finish(await sdk.current.runBridge(adapter.current, source as Source, amount.trim(), onStep))
    } catch (err) {
      setError(errorText(err))
      setPhase('ready')
    }
  }

  const resume = async () => {
    if (!sdk.current || !adapter.current || !stopped.current) return
    setError(null)
    setPhase('bridging')
    try {
      finish(await sdk.current.resumeBridge(stopped.current, adapter.current, onStep))
    } catch (err) {
      setError(errorText(err))
      setPhase('stopped')
    }
  }

  const states = stepStates(events)
  const stepItems: StepItem[] = STEP_ORDER.map((name) => ({
    label: t.funds.steps[name],
    state: phase === 'done' ? 'done' : states[name],
  }))
  const links = Object.values(events).filter((e): e is StepEvent => !!e?.explorerUrl && isStepName(e.name))

  if (phase === 'bridging' || phase === 'stopped' || phase === 'done') {
    return (
      <Card className="space-y-5">
        <Steps steps={stepItems} />
        {links.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {links.map((e) => (
              <li key={e.name}>
                <a
                  href={e.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-success underline-offset-4 hover:underline"
                >
                  {t.funds.viewStep(t.funds.steps[e.name as keyof typeof t.funds.steps])} <ExternalLink size={14} aria-hidden />
                  <span className="sr-only">{t.common.newTab}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {phase === 'done' && (
          <div role="status" className="space-y-1">
            <p className="font-display text-lg font-extrabold text-success">{t.funds.done}</p>
            <p className="text-sm text-fg-muted">{t.funds.doneNote}</p>
          </div>
        )}
        {phase === 'stopped' && <p className="text-sm text-fg">{t.funds.stopped}</p>}
        {error && <FieldError>{error}</FieldError>}
        {phase === 'stopped' && <PrimaryButton onClick={() => void resume()}>{t.funds.resume}</PrimaryButton>}
        {phase === 'done' && (
          <GhostButton
            onClick={() => {
              setEvents({})
              setPhase('form')
            }}
          >
            {t.funds.another}
          </GhostButton>
        )}
        {phase === 'bridging' && <p className="text-sm text-fg-muted">{t.funds.bridging}</p>}
      </Card>
    )
  }

  return (
    <Card className="space-y-6">
      <p className="text-sm text-fg-muted">{t.funds.intro}</p>

      <div>
        <Label id="bridge-from">{t.funds.from}</Label>
        <div role="radiogroup" aria-labelledby="bridge-from" className="flex flex-wrap gap-2">
          {SOURCE_LABELS.map(({ chain, label }) => (
            <Chip key={chain} active={source === chain} onClick={() => changeInputs(() => setSource(chain))}>
              {label}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <Label htmlFor="bridge-amount">{t.funds.amount}</Label>
        <input
          id="bridge-amount"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(e) => changeInputs(() => setAmount(e.target.value.replace(',', '.')))}
          onBlur={() => setTouched(true)}
          aria-invalid={touched && !amountValid}
          aria-describedby={touched && !amountValid ? 'bridge-amount-error' : undefined}
          className={`${inputClass} font-display text-2xl tabular-nums ${touched && !amountValid ? inputInvalidClass : ''}`}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {['1', '5', '10', '25'].map((v) => (
            <Chip key={v} active={amount === v} onClick={() => changeInputs(() => setAmount(v))}>
              {v}
            </Chip>
          ))}
        </div>
        {touched && !amountValid && <FieldError id="bridge-amount-error">{t.funds.errAmount}</FieldError>}
      </div>

      <p className="rounded-2xl bg-warn-soft px-4 py-3 text-xs text-fg">
        {t.funds.needsUsdc}{' '}
        <a href="https://faucet.circle.com" target="_blank" rel="noopener noreferrer" className="font-bold underline underline-offset-4">
          {t.funds.faucet}
          <span className="sr-only">{t.common.newTab}</span>
        </a>
      </p>

      {phase === 'ready' && (
        <div className="space-y-2 rounded-2xl bg-surface-muted p-4">
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-fg-muted">{t.funds.feesTitle}</h3>
          {fees.length === 0 ? (
            <p className="text-sm text-fg-muted">{t.funds.noFees}</p>
          ) : (
            <dl className="space-y-1">
              {fees.map((fee, i) => (
                <div key={i} className="flex items-baseline justify-between gap-3 text-sm">
                  <dt className="text-fg-muted">{fee.kind === 'gas' ? t.funds.gasOn(fee.chain ?? sourceLabel) : t.funds.feeKind[fee.kind]}</dt>
                  <dd className="font-semibold tabular-nums text-fg">
                    {fee.amount} {fee.token}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {error && <FieldError>{error}</FieldError>}

      {phase === 'ready' ? (
        <PrimaryButton onClick={() => void bridge()}>{t.funds.bridge}</PrimaryButton>
      ) : (
        <PrimaryButton loading={busy} onClick={() => void review()}>
          {!isConnected ? t.funds.connectFirst : phase === 'reviewing' ? t.funds.reviewing : t.funds.review}
        </PrimaryButton>
      )}
    </Card>
  )
}
