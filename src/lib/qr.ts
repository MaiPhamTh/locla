import { encode } from 'uqr'

/** Quiet zone (in modules) around the code. The QR spec asks for 4. */
export const QR_QUIET_ZONE = 4

/** QR modules for `text` (true = dark). Medium error correction keeps long links scannable. */
export function qrMatrix(text: string): boolean[][] {
  return encode(text, { ecc: 'M', border: 0 }).data
}

/** SVG path covering every dark module, offset by the quiet zone. */
export function qrPath(matrix: boolean[][]): string {
  let d = ''
  matrix.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) d += `M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h1v1h-1z`
    })
  })
  return d
}
