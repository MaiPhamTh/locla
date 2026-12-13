import { ConnectKitButton } from 'connectkit'
import { Gift, Wallet } from 'lucide-react'
import { useAccount, useSwitchChain } from 'wagmi'
import { CHAIN_ID } from '@/lib/locla'
import { useUsdc } from '@/hooks/useUsdc'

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
            <Gift size={22} strokeWidth={2.4} />
          </div>
          <div className="leading-tight">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-lixi-600">Lộc Lá</h1>
            <p className="text-xs font-medium text-ink-soft">Gói lộc, gửi nhà</p>
          </div>
        </div>

        <ConnectKitButton.Custom>
          {({ isConnected: connected, show, truncatedAddress }) => (
            <button
              type="button"
              onClick={show}
              className="flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-cream-50 transition active:scale-95 hover:bg-ink/90"
            >
              <Wallet size={16} />
              {connected ? truncatedAddress : 'Kết nối ví'}
            </button>
          )}
        </ConnectKitButton.Custom>
      </div>

      {isConnected && !wrongChain && balance && (
        <p className="mt-3 text-sm text-ink-soft">
          Số dư của bạn:{' '}
          <span className="font-bold tabular-nums text-ink">{balance.toFixed(2)} USDC</span>
          <span className="ml-1 text-xs">(Arc Testnet)</span>
        </p>
      )}

      {wrongChain && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-gold-100 px-4 py-3 text-sm">
          <span className="font-medium text-ink">Ví đang ở sai mạng. Lộc Lá chạy trên Arc Testnet.</span>
          <button
            type="button"
            disabled={isPending}
            onClick={() => switchChain({ chainId: CHAIN_ID })}
            className="min-h-11 shrink-0 rounded-full bg-lixi-500 px-4 font-semibold text-white transition active:scale-95 disabled:opacity-60"
          >
            {isPending ? 'Đang chuyển...' : 'Chuyển mạng'}
          </button>
        </div>
      )}
    </header>
  )
}
