import { t } from '@/i18n'

export type PrivateChannel = 'telegram' | 'whatsapp' | 'email' | 'sms'

const enc = encodeURIComponent

/**
 * Message links that carry the claim link. Anyone who sees the link can claim, so these are for
 * private conversations only.
 */
export function privateIntent(channel: PrivateChannel, claimLink: string): string {
  const text = t.share.privateText
  switch (channel) {
    case 'telegram':
      return `https://t.me/share/url?url=${enc(claimLink)}&text=${enc(text)}`
    case 'whatsapp':
      return `https://wa.me/?text=${enc(`${text} ${claimLink}`)}`
    case 'email':
      return `mailto:?subject=${enc(t.share.emailSubject)}&body=${enc(`${text}\n\n${claimLink}`)}`
    case 'sms':
      return `sms:?&body=${enc(`${text} ${claimLink}`)}`
  }
}

/** Public post about the app. `appLink` must be the plain app link, never a claim link. */
export function publicXIntent(appLink: string): string {
  return `https://x.com/intent/post?text=${enc(t.share.publicText)}&url=${enc(appLink)}`
}
