import { ConnectKitButton } from 'connectkit'
import { Gift, Wallet } from 'lucide-react'
import { clsx } from 'clsx'
import { useAccount, useSwitchChain } from 'wagmi'
import { CHAIN_ID } from '@/lib/locla'
import { useUsdc } from '@/hooks/useUsdc'
import { useI18n } from '@/i18n/context'
import { LANGS } from '@/i18n/dicts'

export function Header() {
  const { isConnected, chainId } = useAccount()
  const { switchChain, isPending } = useSwitchChain()
  const { balance } = useUsdc()
  const { t, lang, setLang } = useI18n()
  const wrongChain = isConnected && chainId !== CHAIN_ID

  return (
    <header className="mx-auto w-full max-w-lg px-4 pt-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lixi-500 text-gold-200 shadow-pop">
            <Gift size={22} strokeWidth={2.4} aria-hidden />
          </div>
          <div className="leading-tight">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-lixi-600">Lộc Lá</h1>
            <p className="text-xs font-medium text-ink-soft">{t.header.tagline}</p>
          </div>
        </div>

        <ConnectKitButton.Custom>
          {({ isConnected: connected, show, truncatedAddress }) => (
            <button
              type="button"
              onClick={show}
              className="flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-cream-50 transition active:scale-95 hover:bg-ink/90"
            >
              <Wallet size={16} aria-hidden />
              {connected ? truncatedAddress : t.header.connect}
            </button>
          )}
        </ConnectKitButton.Custom>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-ink-soft">
          {isConnected && !wrongChain && balance && (
            <>
              {t.header.balance}{' '}
              <span className="font-bold tabular-nums text-ink">{balance.toFixed(2)} USDC</span>
              <span className="ml-1 text-xs">{t.header.network}</span>
            </>
          )}
        </p>
        <div role="group" aria-label={t.header.language} className="flex shrink-0 rounded-full bg-white/80 p-1 shadow-card">
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              lang={l.id}
              aria-pressed={lang === l.id}
              aria-label={l.name}
              onClick={() => setLang(l.id)}
              className={clsx(
                'min-h-11 min-w-11 rounded-full px-3 text-xs font-bold transition active:scale-95',
                lang === l.id ? 'bg-ink text-cream-50' : 'text-ink-soft hover:bg-cream-100 hover:text-ink',
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {wrongChain && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-gold-100 px-4 py-3 text-sm">
          <span className="font-medium text-ink">{t.header.wrongNetwork}</span>
          <button
            type="button"
            disabled={isPending}
            onClick={() => switchChain({ chainId: CHAIN_ID })}
            className="min-h-11 shrink-0 rounded-full bg-lixi-500 px-4 font-semibold text-white transition active:scale-95 disabled:opacity-60"
          >
            {isPending ? t.header.switching : t.header.switchNetwork}
          </button>
        </div>
      )}
    </header>
  )
}
