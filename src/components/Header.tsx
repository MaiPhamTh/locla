import { ConnectKitButton } from 'connectkit'
import { Gift, Wallet } from 'lucide-react'
import { useAccount, useSwitchChain } from 'wagmi'
import { CHAIN_ID } from '@/lib/locla'
import { useUsdc } from '@/hooks/useUsdc'
import { t } from '@/i18n'
import { ThemeSwitch } from './ThemeSwitch'

export function Header() {
  const { isConnected, chainId } = useAccount()
  const { switchChain, isPending } = useSwitchChain()
  const { balance } = useUsdc()
  const wrongChain = isConnected && chainId !== CHAIN_ID

  return (
    <header className="mx-auto w-full max-w-lg px-4 pt-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lixi-500 text-gold-200 shadow-pop">
            <Gift size={22} strokeWidth={2.4} aria-hidden />
          </div>
          <div className="leading-tight">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-accent">Kismet</h1>
            <p className="text-xs font-medium text-fg-muted">{t.header.tagline}</p>
          </div>
        </div>

        <ConnectKitButton.Custom>
          {({ isConnected: connected, show, truncatedAddress }) => (
            <button
              type="button"
              onClick={show}
              className="flex min-h-11 items-center gap-2 rounded-full bg-fg px-4 text-sm font-semibold text-page transition active:scale-95 hover:bg-fg/90"
            >
              <Wallet size={16} aria-hidden />
              {connected ? truncatedAddress : t.header.connect}
            </button>
          )}
        </ConnectKitButton.Custom>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        {isConnected && !wrongChain && balance ? (
          <p className="text-sm text-fg-muted">
            {t.header.balance}{' '}
            <span className="font-bold tabular-nums text-fg">{balance.toFixed(2)} USDC</span>
            <span className="ml-1 text-xs">{t.header.network}</span>
          </p>
        ) : (
          <span />
        )}
        <ThemeSwitch />
      </div>

      {wrongChain && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-sm">
          <span className="font-medium text-fg">{t.header.wrongNetwork}</span>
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
