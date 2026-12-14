import { describe, expect, test } from 'bun:test'
import { privateIntent, publicXIntent } from '../src/lib/shareIntents'

const claimLink = 'https://kismetlax.netlify.app/#LUCK-12-ABCD-EFGH-JKLM-NPQR'

describe('private intents', () => {
  test('carry the full claim link, encoded', () => {
    for (const channel of ['telegram', 'whatsapp', 'email', 'sms'] as const) {
      const url = privateIntent(channel, claimLink)
      expect(url).toContain(encodeURIComponent(claimLink).replace(/%23/g, '%23'))
    }
  })

  test('use the expected schemes', () => {
    expect(privateIntent('telegram', claimLink).startsWith('https://t.me/share/url?')).toBe(true)
    expect(privateIntent('whatsapp', claimLink).startsWith('https://wa.me/?text=')).toBe(true)
    expect(privateIntent('email', claimLink).startsWith('mailto:?subject=')).toBe(true)
    expect(privateIntent('sms', claimLink).startsWith('sms:?&body=')).toBe(true)
  })
})

describe('public X intent', () => {
  test('never includes a claim code', () => {
    const url = publicXIntent('https://kismetlax.netlify.app')
    expect(url.startsWith('https://x.com/intent/post?')).toBe(true)
    expect(decodeURIComponent(url)).not.toMatch(/LUCK-|LOC-|#/)
  })
})
