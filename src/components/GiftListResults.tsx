import { useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, Check, Copy, Download, Loader2 } from 'lucide-react'
import { formatToken, type TokenInfo } from '@/lib/tokens'
import { buildCsv } from '@/lib/giftList'
import { formatCode } from '@/lib/loc'
import { linkFragment, type OccasionId } from '@/lib/occasions'
import { t } from '@/i18n'
import { GhostButton } from './ui'

export interface GiftResultRow {
  name: string
  amountRaw: bigint
  state: 'todo' | 'active' | 'done' | 'error'
  id?: bigint
  secret?: string
  error?: string
}

interface Props {
  rows: GiftResultRow[]
  token: TokenInfo
  occasion: OccasionId
  /** Plain app link (no code). The claim links are built from it. */
  base: string | undefined
  busy: boolean
  onContinue: () => void
  onStartOver: () => void
}

function copyText(text: string, label: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(label),
    () => toast.error(t.code.copyFail),
  )
}

export function GiftListResults({ rows, token, occasion, base, busy, onContinue, onStartOver }: Props) {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const done = rows.filter((r) => r.state === 'done')
  const failed = rows.find((r) => r.state === 'error')

  const codeOf = (row: GiftResultRow) => (row.id !== undefined && row.secret ? formatCode(row.id, row.secret, 2) : '')
  const linkOf = (row: GiftResultRow) => (base && codeOf(row) ? `${base}#${linkFragment(codeOf(row), occasion)}` : '')

  const downloadCsv = () => {
    if (!base) return
    const csv = buildCsv(
      done.map((row) => ({ name: row.name, amountText: formatToken(row.amountRaw, token), code: codeOf(row), link: linkOf(row) })),
    )
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'kismet-gift-list.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const copy = (key: string, text: string) => {
    copyText(text, t.gift.copied)
    setCopiedId(key)
    window.setTimeout(() => setCopiedId((current) => (current === key ? null : current)), 1500)
  }

  return (
    <div className="space-y-4">
      <div role="status" aria-live="polite" className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-extrabold text-fg">{t.gift.resultsTitle}</h2>
        <span className="text-sm font-semibold tabular-nums text-fg-muted">{t.gift.progress(done.length, rows.length)}</span>
      </div>

      <ul className="space-y-2">
        {rows.map((row, i) => (
          <li key={i} className="rounded-2xl bg-surface-muted p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-fg">{row.name}</p>
                <p className="text-xs tabular-nums text-fg-muted">{formatToken(row.amountRaw, token)} {token.symbol}</p>
              </div>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-fg-muted">
                {row.state === 'active' && <Loader2 size={14} aria-hidden className="animate-spin" />}
                {row.state === 'done' && <Check size={14} aria-hidden className="text-success" />}
                {row.state === 'error' && <AlertTriangle size={14} aria-hidden className="text-accent" />}
                {row.state === 'todo' && t.gift.rowWaiting}
                {row.state === 'active' && t.gift.rowActive}
                {row.state === 'error' && <span className="text-accent">{t.gift.rowFailed}</span>}
              </span>
            </div>
            {row.state === 'done' && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-lg bg-plum px-2 py-1 text-xs font-bold tracking-wide text-gold-100">{codeOf(row)}</code>
                <GhostButton onClick={() => copy(`c${i}`, codeOf(row))} className="text-xs">
                  {copiedId === `c${i}` ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                  {t.gift.copyCode}
                </GhostButton>
                <GhostButton onClick={() => copy(`l${i}`, linkOf(row))} disabled={!base} className="text-xs">
                  {copiedId === `l${i}` ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                  {t.gift.copyLink}
                </GhostButton>
              </div>
            )}
            {row.state === 'error' && row.error && (
              <p role="alert" className="mt-2 text-xs font-medium text-accent">
                {row.error}
              </p>
            )}
          </li>
        ))}
      </ul>

      <p className="rounded-2xl bg-warn-soft px-4 py-3 text-xs text-fg">{t.gift.privateNote}</p>

      {failed && <p className="text-sm text-fg-muted">{done.length === 0 ? t.gift.nothingCreated : t.gift.stoppedAt(failed.name)}</p>}
      {!failed && done.length === rows.length && (
        <p role="status" className="text-sm font-bold text-success">
          {t.gift.allDone}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {failed && (
          <GhostButton onClick={onContinue} disabled={busy}>
            {t.gift.continue}
          </GhostButton>
        )}
        <GhostButton onClick={downloadCsv} disabled={done.length === 0 || !base}>
          <Download size={14} aria-hidden />
          {t.gift.downloadCsv}
        </GhostButton>
        <GhostButton onClick={onStartOver} disabled={busy}>
          {t.gift.startOver}
        </GhostButton>
      </div>
    </div>
  )
}
