import { parseCode } from './loc'

/**
 * What a scanned QR code should do. Our own codes and links open an envelope; anything else is ignored
 * so a stray QR code (a poster, a payment code) can never be treated as an envelope.
 */
export function extractEnvelopeCode(scanned: string): string | null {
  const text = scanned.trim()
  if (!text || text.length > 600) return null
  return parseCode(text) ? text : null
}
