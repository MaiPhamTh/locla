import { useMemo } from 'react'
import { QR_QUIET_ZONE, qrMatrix, qrPath } from '@/lib/qr'

/** QR code as SVG: dark modules on a white square with the required quiet zone. */
export function QrCode({ text, label, className }: { text: string; label: string; className?: string }) {
  const { path, size } = useMemo(() => {
    const matrix = qrMatrix(text)
    return { path: qrPath(matrix), size: matrix.length + QR_QUIET_ZONE * 2 }
  }, [text])

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#3b0f18" />
    </svg>
  )
}
