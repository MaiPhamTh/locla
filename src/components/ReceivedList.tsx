import { ExternalLink, Inbox } from 'lucide-react'
import type { Address } from 'viem'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { CHAIN_ID } from '@/lib/locla'
import { loadReceived } from '@/lib/loc'
import { formatToken, tokenBySymbol } from '@/lib/tokens'
import { LOCALE, t } from '@/i18n'
import { Card } from './ui'

/** Luck you opened on this device, from either contract. */
export function ReceivedList({ address }: { address: Address }) {
  const received = loadReceived(address)
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg font-extrabold">{t.mine.receivedTitle}</h2>
      {received.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-surface-muted px-4 py-8 text-center">
          <Inbox size={26} aria-hidden className="text-fg-muted" />
          <p className="max-w-xs text-sm text-fg-muted">{t.mine.emptyReceived}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {received.map((r) => {
            const token = tokenBySymbol(r.symbol)
            return (
              <li key={r.txHash} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-muted px-4 py-3">
                <div>
                  <p className="font-display font-extrabold tabular-nums text-success">
                    +{formatToken(BigInt(r.amountRaw), token)} {token.symbol}
                  </p>
                  <p className="text-xs text-fg-muted">
                    {t.mine.receivedMeta(r.id, new Date(r.at).toLocaleDateString(LOCALE))}
                  </p>
                </div>
                <a
                  href={buildTxExplorerUrl(CHAIN_ID, r.txHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t.common.viewTxNewTab}
                  className="flex min-h-11 min-w-11 items-center justify-center text-success"
                >
                  <ExternalLink size={16} aria-hidden />
                </a>
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-xs text-fg-muted">{t.mine.historyNote}</p>
    </Card>
  )
}
