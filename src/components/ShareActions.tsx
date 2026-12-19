import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Download, Mail, Megaphone, MessageCircle, MessageSquare, Send, Share2 } from 'lucide-react'
import { renderEnvelopeCard } from '@/lib/envelopeCard'
import { privateIntent, publicXIntent, type PrivateChannel } from '@/lib/shareIntents'
import { t } from '@/i18n'
import type { OccasionId } from '@/lib/occasions'
import { GhostButton } from './ui'

export interface EnvelopeSummary {
  amountText: string
  blessing: string
  slots: number
  lucky: boolean
  occasion: OccasionId
  symbol?: string
}

const linkClass =
  'flex min-h-11 items-center justify-center gap-2 rounded-full border-2 border-fg/15 bg-surface px-4 text-sm font-semibold text-fg transition hover:border-fg/30 active:scale-95'

function IntentLink({ href, external, children }: { href?: string; external?: boolean; children: ReactNode }) {
  if (!href) {
    return (
      <button type="button" disabled className={`${linkClass} cursor-not-allowed opacity-50`}>
        {children}
      </button>
    )
  }
  return (
    <a
      href={href}
      className={linkClass}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  )
}

interface Props {
  id: bigint
  code: string
  /** Plain app link. Safe to post publicly. */
  appLink?: string
  /** Claim link with the code in the fragment. Private. */
  claimLink?: string
  summary: EnvelopeSummary
}

export function ShareActions({ id, code, appLink, claimLink, summary }: Props) {
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null)
  const [imageError, setImageError] = useState(false)
  const { amountText, blessing, slots, lucky, occasion, symbol } = summary

  useEffect(() => {
    if (!claimLink) return
    let alive = true
    let objectUrl: string | undefined
    renderEnvelopeCard({ amountText, blessing, slots, lucky, occasion, symbol, code, link: claimLink })
      .then((blob) => {
        if (!alive) return
        objectUrl = URL.createObjectURL(blob)
        setImage({ blob, url: objectUrl })
        setImageError(false)
      })
      .catch(() => {
        if (alive) setImageError(true)
      })
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [claimLink, code, amountText, blessing, slots, lucky, occasion, symbol])

  const fileName = `kismet-envelope-${id.toString()}.png`

  const download = () => {
    if (!image) return
    const a = document.createElement('a')
    a.href = image.url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    toast.success(t.share.imageSaved)
  }

  const shareFile = image ? new File([image.blob], fileName, { type: 'image/png' }) : null
  const canShareFile =
    !!shareFile && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [shareFile] })

  const channels: { id: PrivateChannel; label: string; icon: ReactNode }[] = [
    { id: 'telegram', label: t.share.telegram, icon: <Send size={16} aria-hidden /> },
    { id: 'whatsapp', label: t.share.whatsapp, icon: <MessageCircle size={16} aria-hidden /> },
    { id: 'email', label: t.share.email, icon: <Mail size={16} aria-hidden /> },
    { id: 'sms', label: t.share.sms, icon: <MessageSquare size={16} aria-hidden /> },
  ]

  return (
    <div className="space-y-5">
      <section aria-labelledby={`share-private-${id}`} className="space-y-2">
        <h3 id={`share-private-${id}`} className="font-display text-sm font-extrabold text-fg">
          {t.share.privateTitle}
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {channels.map((c) => (
            <IntentLink
              key={c.id}
              href={claimLink ? privateIntent(c.id, claimLink) : undefined}
              external={c.id === 'telegram' || c.id === 'whatsapp'}
            >
              {c.icon}
              {c.label}
              {(c.id === 'telegram' || c.id === 'whatsapp') && <span className="sr-only"> {t.common.newTab}</span>}
            </IntentLink>
          ))}
        </div>
        <p className="text-xs text-fg-muted">{t.share.privateNote}</p>
      </section>

      <section aria-label={t.share.saveImage} className="space-y-2">
        <div className="flex items-center gap-3 rounded-2xl bg-surface p-3">
          {image ? (
            <img src={image.url} alt={t.card.heading} width={72} height={90} className="h-[90px] w-[72px] shrink-0 rounded-lg object-cover" />
          ) : (
            <div aria-hidden className="h-[90px] w-[72px] shrink-0 animate-pulse rounded-lg bg-surface-muted" />
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap gap-2">
              <GhostButton disabled={!image} onClick={download}>
                <Download size={16} aria-hidden />
                {t.share.saveImage}
              </GhostButton>
              {canShareFile && shareFile && (
                <GhostButton
                  onClick={() => {
                    void navigator
                      .share({ files: [shareFile], title: 'Kismet' })
                      .catch(() => undefined)
                  }}
                >
                  <Share2 size={16} aria-hidden />
                  {t.share.shareImage}
                </GhostButton>
              )}
            </div>
            <p className="text-xs text-fg-muted">{t.share.imageNote}</p>
            {imageError && (
              <p role="alert" className="text-xs font-semibold text-accent">
                {t.share.imageFailed}
              </p>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby={`share-public-${id}`} className="space-y-2">
        <h3 id={`share-public-${id}`} className="font-display text-sm font-extrabold text-fg">
          {t.share.publicTitle}
        </h3>
        <IntentLink href={appLink ? publicXIntent(appLink) : undefined} external>
          <Megaphone size={16} aria-hidden />
          {t.share.x}
          <span className="sr-only"> {t.common.newTab}</span>
        </IntentLink>
        <p className="text-xs text-fg-muted">{t.share.publicNote}</p>
      </section>
    </div>
  )
}
