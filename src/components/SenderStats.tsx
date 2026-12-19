import { usdc } from '@/hooks/useUsdc'
import { t } from '@/i18n'
import type { SenderStats as Stats } from '@/lib/stats'

function Tile({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-2xl bg-surface-muted px-3 py-3">
      <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-fg-muted">{label}</dt>
      <dd className="mt-1 font-display text-xl font-extrabold tabular-nums text-fg">
        {value}
        {unit && <span className="ml-1 text-xs font-bold text-fg-muted">{unit}</span>}
      </dd>
    </div>
  )
}

/** A quick summary of everything the connected wallet has sent. */
export function SenderStats({ stats }: { stats: Stats }) {
  return (
    <dl aria-label={t.stats.label} className="grid grid-cols-2 gap-2">
      <Tile label={t.stats.sent} value={usdc(stats.totalSent)} unit="USDC" />
      <Tile label={t.stats.unclaimed} value={usdc(stats.unclaimed)} unit="USDC" />
      <Tile label={t.stats.open} value={`${stats.open} / ${stats.envelopes}`} />
      <Tile label={t.stats.claimRate} value={`${stats.claimRate}%`} />
    </dl>
  )
}
