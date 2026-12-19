import { describe, expect, test } from 'bun:test'
import jsQR from 'jsqr'
import { QR_QUIET_ZONE, qrMatrix } from '../src/lib/qr'
import { extractEnvelopeCode } from '../src/lib/qrPayload'
import { formatCode } from '../src/lib/loc'
import { linkFragment } from '../src/lib/occasions'

const CODE = formatCode(12n, 'ABCDEFGHJKLMNPQR')

describe('extractEnvelopeCode', () => {
  test('accepts a bare code and a full share link', () => {
    expect(extractEnvelopeCode(CODE)).toBe(CODE)
    const link = `https://kismetlax.netlify.app/#${linkFragment(CODE, 'diwali')}`
    expect(extractEnvelopeCode(link)).toBe(link)
  })

  test('ignores anything that is not a Kismet envelope', () => {
    expect(extractEnvelopeCode('')).toBeNull()
    expect(extractEnvelopeCode('https://example.com/pay?to=0xabc')).toBeNull()
    expect(extractEnvelopeCode('upi://pay?pa=someone@bank')).toBeNull()
    expect(extractEnvelopeCode(`LUCK-1-${'A'.repeat(700)}`)).toBeNull()
  })
})

describe('QR round trip', () => {
  test('a generated QR code decodes back to the same share link', () => {
    const link = `https://kismetlax.netlify.app/#${linkFragment(CODE, 'eid')}`
    const matrix = qrMatrix(link)
    const scale = 8
    const modules = matrix.length + QR_QUIET_ZONE * 2
    const size = modules * scale
    const pixels = new Uint8ClampedArray(size * size * 4).fill(255)
    matrix.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (!dark) return
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const px = ((y + QR_QUIET_ZONE) * scale + dy) * size + (x + QR_QUIET_ZONE) * scale + dx
            pixels[px * 4] = pixels[px * 4 + 1] = pixels[px * 4 + 2] = 0
          }
        }
      }),
    )
    const decoded = jsQR(pixels, size, size)
    expect(decoded?.data).toBe(link)
    expect(extractEnvelopeCode(decoded?.data ?? '')).toBe(link)
  })
})
