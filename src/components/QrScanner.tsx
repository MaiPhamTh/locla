import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { extractEnvelopeCode } from '@/lib/qrPayload'
import { t } from '@/i18n'
import { GhostButton } from './ui'

/** The browser's built-in QR reader. Not in the TypeScript DOM types yet, so declared here. */
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>
}
type DetectorCtor = new (options: { formats: string[] }) => Detector

type Problem = 'unsupported' | 'insecure' | 'denied' | 'none' | 'failed'

const SCAN_INTERVAL_MS = 160

/** Camera scanner in a modal dialog. Stops the camera on close, on a result, or when the page goes away. */
export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [wrongCode, setWrongCode] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  useEffect(() => {
    const run: { stream?: MediaStream; timer?: number; stopped: boolean } = { stopped: false }

    const stop = () => {
      run.stopped = true
      if (run.timer) window.clearTimeout(run.timer)
      run.stream?.getTracks().forEach((track) => track.stop())
    }

    const start = async () => {
      if (!window.isSecureContext) return setProblem('insecure')
      if (!navigator.mediaDevices?.getUserMedia) return setProblem('unsupported')
      try {
        run.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      } catch (err) {
        const name = err instanceof DOMException ? err.name : ''
        return setProblem(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'none' : 'failed')
      }
      const video = videoRef.current
      if (!video || run.stopped) return stop()
      video.srcObject = run.stream ?? null
      await video.play().catch(() => undefined)

      const NativeDetector = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector
      const native = NativeDetector ? new NativeDetector({ formats: ['qr_code'] }) : null
      const jsQR = native ? null : (await import('jsqr')).default
      const canvas = document.createElement('canvas')

      const read = async (): Promise<string | null> => {
        if (video.readyState < 2) return null
        if (native) return (await native.detect(video))[0]?.rawValue ?? null
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx || !jsQR || canvas.width === 0) return null
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
        return jsQR(image.data, image.width, image.height)?.data ?? null
      }

      const tick = async () => {
        if (run.stopped) return
        try {
          const text = await read()
          if (text) {
            const code = extractEnvelopeCode(text)
            if (code) {
              stop()
              return onResult(code)
            }
            setWrongCode(true)
          }
        } catch {
          // A single frame failing is fine; keep scanning.
        }
        if (!run.stopped) run.timer = window.setTimeout(() => void tick(), SCAN_INTERVAL_MS)
      }
      void tick()
    }

    void start()
    return stop
  }, [onResult])

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="scanner-title"
      className="m-auto w-[min(92vw,26rem)] rounded-3xl bg-surface p-5 text-fg shadow-card backdrop:bg-black/60"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="scanner-title" className="font-display text-lg font-extrabold">
          {t.scanner.title}
        </h2>
        <GhostButton onClick={onClose} aria-label={t.scanner.close} className="!px-3">
          <X size={16} aria-hidden />
        </GhostButton>
      </div>

      {problem ? (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-medium text-accent">
          {t.scanner.problems[problem]}
        </p>
      ) : (
        <>
          <div className="relative aspect-square overflow-hidden rounded-2xl bg-plum">
            <video ref={videoRef} muted playsInline className="h-full w-full object-cover" aria-label={t.scanner.cameraLabel} />
            <div aria-hidden className="pointer-events-none absolute inset-8 rounded-2xl border-4 border-gold-200/90" />
          </div>
          <p role="status" aria-live="polite" className="mt-3 text-center text-sm text-fg-muted">
            {wrongCode ? t.scanner.notKismet : t.scanner.hint}
          </p>
        </>
      )}
    </dialog>
  )
}
