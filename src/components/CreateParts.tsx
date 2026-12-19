import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Check, Copy, Link2, Wallet } from 'lucide-react'
import { TOKENS, type TokenInfo } from '@/lib/tokens'
import { linkFragment, type OccasionId } from '@/lib/occasions'
import { buildShareLink } from '@/lib/share'
import { shortAddress } from '@/lib/locla'
import { t } from '@/i18n'
import { Chip, GhostButton, Label } from './ui'

export type Delivery = 'code' | 'address'

/** Which currency the envelope holds. */
export function TokenPicker({ value, onChange }: { value: TokenInfo; onChange: (token: TokenInfo) => void }) {
  return (
    <div>
      <Label id="token-label">{t.create.tokenLabel}</Label>
      <div role="radiogroup" aria-labelledby="token-label" className="flex flex-wrap gap-2">
        {TOKENS.map((token) => (
          <Chip key={token.symbol} active={value.symbol === token.symbol} onClick={() => onChange(token)}>
            {token.symbol}
          </Chip>
        ))}
      </div>
    </div>
  )
}

/** A shared code anyone can use, or an envelope reserved for one wallet address. */
export function DeliveryPicker({ value, onChange }: { value: Delivery; onChange: (next: Delivery) => void }) {
  const options = [
    { id: 'code' as const, icon: Link2, title: t.create.byCode, sub: t.create.byCodeSub },
    { id: 'address' as const, icon: Wallet, title: t.create.toAddress, sub: t.create.toAddressSub },
  ]
  return (
    <div>
      <Label id="delivery-label">{t.create.deliveryLabel}</Label>
      <div role="radiogroup" aria-labelledby="delivery-label" className="grid grid-cols-2 gap-2">
        {options.map(({ id, icon: Icon, title, sub }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            onClick={() => onChange(id)}
            className={`min-h-16 rounded-2xl p-3 text-left transition active:scale-95 ${value === id ? 'bg-jade-700 text-white' : 'bg-surface-muted text-fg hover:bg-surface-strong'}`}
          >
            <Icon size={18} aria-hidden />
            <p className="mt-1 text-sm font-bold">{title}</p>
            <p className={`text-xs ${value === id ? 'text-white' : 'text-fg-muted'}`}>{sub}</p>
          </button>
        ))}
      </div>
    </div>
  )
}

export const WINDOW_MINUTES = [0, 5, 15, 60] as const

/** Optional claim window: the clock starts at the first claim. */
export function WindowPicker({ value, onChange }: { value: number; onChange: (minutes: number) => void }) {
  return (
    <div>
      <Label id="window-label">{t.create.timedLabel}</Label>
      <div role="radiogroup" aria-labelledby="window-label" className="flex flex-wrap gap-2">
        {WINDOW_MINUTES.map((m) => (
          <Chip key={m} active={value === m} onClick={() => onChange(m)}>
            {m === 0 ? t.create.timedNone : t.create.timedMinutes(m)}
          </Chip>
        ))}
      </div>
      {value > 0 && <p className="mt-2 text-xs text-fg-muted">{t.create.timedHint}</p>}
    </div>
  )
}

/** Shown after an envelope reserved for one wallet is created: there is no secret, only an id. */
export function LockedShare({ id, lockedTo, occasion }: { id: bigint; lockedTo: string; occasion: OccasionId }) {
  const [base, setBase] = useState<string>()
  const [copied, setCopied] = useState(false)
  const code = `KSM-${id.toString()}`
  const link = base ? `${base}#${linkFragment(code, occasion)}` : undefined

  useEffect(() => {
    let alive = true
    void buildShareLink('/').then((url) => {
      if (alive) setBase(url)
    })
    return () => {
      alive = false
    }
  }, [])

  const copy = () => {
    if (!link) return
    navigator.clipboard.writeText(link).then(
      () => {
        setCopied(true)
        toast.success(t.code.copiedLink)
        window.setTimeout(() => setCopied(false), 1500)
      },
      () => toast.error(t.code.copyFail),
    )
  }

  return (
    <div className="space-y-3 rounded-2xl bg-surface-muted p-4">
      <p className="text-sm font-bold text-fg">{t.create.sentTo(shortAddress(lockedTo))}</p>
      <p className="text-xs text-fg-muted">{t.create.lockedNote}</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-[0.08em] text-fg-muted">{t.create.lockedCode}</span>
        <code className="rounded-lg bg-plum px-2 py-1 text-sm font-bold tracking-wide text-gold-100">{code}</code>
        <GhostButton onClick={copy} disabled={!link} className="text-xs">
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          {t.code.copyLink}
        </GhostButton>
      </div>
    </div>
  )
}
