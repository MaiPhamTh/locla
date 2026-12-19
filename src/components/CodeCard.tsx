import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Check, Copy, Link2, Share2 } from 'lucide-react'
import { buildShareLink } from '@/lib/share'
import { linkFragment } from '@/lib/occasions'
import { formatCode, type ContractVersion } from '@/lib/loc'
import { t } from '@/i18n'
import { QrCode } from './QrCode'
import { ShareActions, type EnvelopeSummary } from './ShareActions'
import { GhostButton } from './ui'

/** Shows an envelope code, its QR code and share options (the secret travels in the #fragment only). */
export function CodeCard({
  id,
  secret,
  summary,
  version = 1,
}: {
  id: bigint
  secret: string
  summary: EnvelopeSummary
  version?: ContractVersion
}) {
  const code = formatCode(id, secret, version)
  const [base, setBase] = useState<string>()
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const link = base ? `${base}#${linkFragment(code, summary.occasion)}` : undefined

  useEffect(() => {
    let alive = true
    void buildShareLink('/').then((url) => {
      if (alive) setBase(url)
    })
    return () => {
      alive = false
    }
  }, [])

  const copy = async (kind: 'code' | 'link', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
      toast.success(kind === 'code' ? t.code.copiedCode : t.code.copiedLink)
      setTimeout(() => setCopied(null), 1600)
    } catch {
      toast.error(t.code.copyFail)
    }
  }

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-plum px-4 py-4 ring-1 ring-fg/15 text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-gold-200">{t.code.label}</p>
        <p className="mt-1 select-all break-all font-mono text-lg font-bold tracking-wider text-gold-100">{code}</p>
      </div>

      <div className="flex flex-col items-center gap-2 rounded-2xl bg-surface p-4">
        {link ? (
          <QrCode text={link} label={t.share.qrLabel} className="h-44 w-44 rounded-lg" />
        ) : (
          <div aria-hidden className="h-44 w-44 animate-pulse rounded-lg bg-surface-muted" />
        )}
        <p className="text-xs font-semibold text-fg-muted">{t.share.qrCaption}</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <GhostButton onClick={() => void copy('code', code)}>
          {copied === 'code' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {t.code.copyCode}
        </GhostButton>
        <GhostButton disabled={!link} onClick={() => link && void copy('link', link)}>
          {copied === 'link' ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}
          {t.code.copyLink}
        </GhostButton>
      </div>
      {canShare && link && (
        <GhostButton
          className="w-full"
          onClick={() => {
            void navigator.share({ title: 'Kismet', text: t.code.shareText, url: link }).catch(() => undefined)
          }}
        >
          <Share2 size={16} aria-hidden />
          {t.code.share}
        </GhostButton>
      )}

      <ShareActions id={id} code={code} appLink={base} claimLink={link} summary={summary} />

      <p role="status" className="sr-only">
        {copied === 'code' ? t.code.copiedCode : copied === 'link' ? t.code.copiedLink : ''}
      </p>
      <p className="text-sm text-fg-muted">{t.code.warning}</p>
    </div>
  )
}
