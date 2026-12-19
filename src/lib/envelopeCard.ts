import { t } from '@/i18n'
import { QR_QUIET_ZONE, qrMatrix } from './qr'
import { DEFAULT_OCCASION, PALETTES, type OccasionId } from './occasions'

export interface CardInput {
  amountText: string
  blessing: string
  slots: number
  lucky: boolean
  code: string
  occasion?: OccasionId
  /** Token symbol shown under the amount. Defaults to USDC. */
  symbol?: string
  /** Full claim link. It is encoded in the QR code. */
  link: string
}

const W = 1080
const H = 1350
const SANS = '"Be Vietnam Pro", sans-serif'
const MONO = 'ui-monospace, Menlo, Consolas, monospace'

const C = {
  cream: '#FFF4DE',
  ink: '#3B0F18',
  inkSoft: '#7A4A52',
  red400: '#F2555B',
  red500: '#E0313B',
  red600: '#C5222E',
  red700: '#9E1822',
  gold200: '#FFE17A',
  gold100: '#FFF1BF',
  peach: '#FF9FAE',
  jade: '#14A58F',
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next
    } else {
      lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[\s.,;:!?-]+$/, '')}...`
    return kept
  }
  return lines
}

function drawQr(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  const matrix = qrMatrix(text)
  const modules = matrix.length + QR_QUIET_ZONE * 2
  const cell = size / modules
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x, y, size, size)
  ctx.fillStyle = C.ink
  matrix.forEach((row, my) => {
    row.forEach((dark, mx) => {
      if (!dark) return
      // Overdraw by a hair so neighbouring modules do not leave seams at fractional sizes.
      ctx.fillRect(x + (mx + QR_QUIET_ZONE) * cell, y + (my + QR_QUIET_ZONE) * cell, cell + 0.6, cell + 0.6)
    })
  })
}

async function loadFonts() {
  await Promise.all(['400', '600', '700', '800'].map((w) => document.fonts.load(`${w} 32px "Be Vietnam Pro"`)))
}

/** Draws the shareable envelope card. The card carries the claim QR code, so treat it as private. */
export async function renderEnvelopeCard(input: CardInput): Promise<Blob> {
  await loadFonts()
  const occasion = input.occasion ?? DEFAULT_OCCASION
  const palette = PALETTES[occasion]
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')

  // Background
  ctx.fillStyle = C.cream
  ctx.fillRect(0, 0, W, H)
  const blobs: [number, number, number, string][] = [
    [140, 120, 520, 'rgba(255,159,174,0.55)'],
    [980, 220, 460, 'rgba(255,207,62,0.5)'],
    [760, 1300, 520, 'rgba(20,165,143,0.25)'],
  ]
  for (const [bx, by, r, color] of blobs) {
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'rgba(255,244,222,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }

  // Brand
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillStyle = C.red600
  ctx.font = `800 58px ${SANS}`
  ctx.fillText('Kismet', 120, 110)
  ctx.textAlign = 'right'
  ctx.fillStyle = C.inkSoft
  ctx.font = `600 28px ${SANS}`
  ctx.fillText(t.occasions.cardHeading[occasion], 960, 108)

  // Envelope: back, flap, paper, front pocket
  const ex = 120
  const ey = 290
  const ew = 840
  const eh = 440
  ctx.fillStyle = palette.back
  roundRectPath(ctx, ex, ey, ew, eh, 40)
  ctx.fill()

  ctx.fillStyle = palette.flapTo
  ctx.beginPath()
  ctx.moveTo(ex + 20, ey + 6)
  ctx.lineTo(W / 2, ey - 130)
  ctx.lineTo(ex + ew - 20, ey + 6)
  ctx.closePath()
  ctx.fill()

  const px = ex + 60
  const py = ey - 60
  const pw = ew - 120
  const ph = 300
  const paper = ctx.createLinearGradient(0, py, 0, py + ph)
  paper.addColorStop(0, C.gold200)
  paper.addColorStop(1, C.gold100)
  ctx.fillStyle = paper
  roundRectPath(ctx, px, py, pw, ph, 28)
  ctx.fill()

  ctx.textAlign = 'center'
  ctx.fillStyle = C.red700
  ctx.font = `800 86px ${SANS}`
  ctx.fillText(input.amountText, W / 2, py + 120)
  ctx.font = `700 30px ${SANS}`
  ctx.fillText(input.symbol ?? 'USDC', W / 2, py + 164)
  ctx.fillStyle = C.ink
  ctx.font = `600 34px ${SANS}`
  const blessing = input.blessing.trim() || t.card.fallbackBlessing
  const lines = wrap(ctx, blessing, pw - 80, 2)
  lines.forEach((line, i) => ctx.fillText(line, W / 2, py + 215 + i * 44))

  ctx.save()
  roundRectPath(ctx, ex, ey, ew, eh, 40)
  ctx.clip()
  const pocket = ctx.createLinearGradient(0, ey + 120, 0, ey + eh)
  pocket.addColorStop(0, palette.pocketFrom)
  pocket.addColorStop(1, palette.pocketTo)
  ctx.fillStyle = pocket
  ctx.beginPath()
  ctx.moveTo(ex, ey + 150)
  ctx.lineTo(W / 2, ey + 340)
  ctx.lineTo(ex + ew, ey + 150)
  ctx.lineTo(ex + ew, ey + eh)
  ctx.lineTo(ex, ey + eh)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = C.gold100
  ctx.font = `700 30px ${SANS}`
  ctx.fillText(input.lucky ? t.card.luckyDraw(input.slots) : t.card.equalSplit(input.slots), W / 2, ey + eh - 36)

  // Claim panel
  const cx = 120
  const cy = 800
  const cw = 840
  const ch = 400
  ctx.fillStyle = '#ffffff'
  roundRectPath(ctx, cx, cy, cw, ch, 40)
  ctx.fill()
  const qrSize = 320
  drawQr(ctx, input.link, cx + 40, cy + 40, qrSize)

  const tx = cx + 40 + qrSize + 40
  ctx.textAlign = 'left'
  ctx.fillStyle = C.ink
  ctx.font = `800 40px ${SANS}`
  ctx.fillText(t.card.scan, tx, cy + 92)
  ctx.fillStyle = C.inkSoft
  ctx.font = `600 24px ${SANS}`
  ctx.fillText(t.card.codeLabel, tx, cy + 146)
  ctx.fillStyle = C.ink
  ctx.font = `700 30px ${MONO}`
  const parts = input.code.split('-')
  const codeLines = [parts.slice(0, 2).join('-'), parts.slice(2, 4).join('-'), parts.slice(4).join('-')].filter(Boolean)
  codeLines.forEach((line, i) => ctx.fillText(line, tx, cy + 192 + i * 44))

  // Footer
  ctx.textAlign = 'center'
  ctx.fillStyle = C.inkSoft
  ctx.font = `600 26px ${SANS}`
  ctx.fillText(t.card.footer, W / 2, 1262)
  ctx.fillStyle = C.red600
  ctx.font = `700 24px ${SANS}`
  ctx.fillText(t.card.private, W / 2, 1306)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the image'))), 'image/png')
  })
}
