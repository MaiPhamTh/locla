import { ExternalLink, Sparkles } from 'lucide-react'
import { buildAddressExplorerUrl, buildTxExplorerUrl } from '@/onchain-facts'
import { CHAIN_ID, shortAddress } from '@/lib/locla'
import { luckiestIndex } from '@/lib/claims'
import { useEnvelopeClaims } from '@/hooks/useEnvelopeClaims'
import { USDC_TOKEN, formatToken, type TokenInfo } from '@/lib/tokens'
import { LOCALE, t } from '@/i18n'

/** Who claimed an envelope, in claim order. Reads the public `EnvelopeClaimed` events. */
export function ClaimsList({
  id,
  mode,
  version = 1,
  token = USDC_TOKEN,
}: {
  id: bigint
  mode: number
  version?: 1 | 2
  token?: TokenInfo
}) {
  const claims = useEnvelopeClaims(id, true, version)

  if (claims.isLoading) {
    return <div role="status" aria-label={t.claimsList.loading} className="h-16 animate-pulse rounded-2xl bg-surface" />
  }

  if (claims.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface px-4 py-3 text-sm">
        <span className="text-fg-muted">{t.claimsList.error}</span>
        <button
          type="button"
          onClick={() => void claims.refetch()}
          className="min-h-11 rounded-full px-3 text-sm font-semibold text-success underline"
        >
          {t.claimsList.retry}
        </button>
      </div>
    )
  }

  const list = claims.data ?? []
  if (list.length === 0) {
    return <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-fg-muted">{t.claimsList.empty}</p>
  }

  const luckiest = luckiestIndex(list, mode)

  return (
    <ol aria-label={t.claimsList.sectionLabel} className="space-y-2">
      {list.map((c, i) => (
        <li
          key={`${c.txHash}-${c.logIndex}`}
          className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3"
        >
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <a
                href={buildAddressExplorerUrl(CHAIN_ID, c.recipient)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono font-semibold text-success underline-offset-2 hover:underline"
              >
                {shortAddress(c.recipient)}
                <span className="sr-only"> {t.common.newTab}</span>
              </a>
              {i === luckiest && (
                <span className="inline-flex items-center gap-1 rounded-full bg-gold-200 px-2 py-0.5 text-xs font-bold text-plum">
                  <Sparkles size={12} aria-hidden />
                  {t.claimsList.luckiest}
                </span>
              )}
            </p>
            <p className="text-xs text-fg-muted tabular-nums">
              {t.claimsList.claimNo(i + 1)}
              {c.timestamp > 0 && ` · ${new Date(c.timestamp * 1000).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' })}`}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className="font-display font-extrabold tabular-nums text-success">+{formatToken(c.amount, token)} {token.symbol}</span>
            <a
              href={buildTxExplorerUrl(CHAIN_ID, c.txHash)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t.common.viewTxNewTab}
              className="flex min-h-11 min-w-11 items-center justify-center text-success"
            >
              <ExternalLink size={16} aria-hidden />
            </a>
          </div>
        </li>
      ))}
    </ol>
  )
}
