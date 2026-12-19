import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { clsx } from 'clsx'
import { t } from '@/i18n'
import { DEFAULT_OCCASION, PALETTES, type OccasionId } from '@/lib/occasions'

interface Props {
  open: boolean
  children?: ReactNode
  className?: string
  occasion?: OccasionId
}

/** An envelope. Closed: sealed with a gold stamp. Open: the card slides out. Colours follow the occasion. */
export function EnvelopeArt({ open, children, className, occasion = DEFAULT_OCCASION }: Props) {
  const palette = PALETTES[occasion]
  const seal = t.occasions.seal[occasion]
  return (
    <div className={clsx('relative mx-auto h-48 w-72 [perspective:900px]', className)}>
      <div aria-hidden className="absolute inset-0 rounded-3xl shadow-pop" style={{ backgroundColor: palette.back }} />

      <motion.div
        initial={false}
        animate={{ y: open ? -68 : 0 }}
        transition={{ type: 'spring', stiffness: 160, damping: 18 }}
        className="absolute inset-x-5 top-4 flex h-32 flex-col items-center justify-center rounded-2xl bg-gradient-to-b from-gold-200 to-gold-100 px-3 text-center shadow-card"
        style={{ zIndex: 10 }}
      >
        {children}
      </motion.div>

      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-[78%] rounded-b-3xl"
        style={{
          background: `linear-gradient(to bottom, ${palette.pocketFrom}, ${palette.pocketTo})`,
          clipPath: 'polygon(0 0, 50% 46%, 100% 0, 100% 100%, 0 100%)',
          zIndex: 20,
        }}
      />

      <motion.div
        aria-hidden
        initial={false}
        animate={{ rotateX: open ? 180 : 0 }}
        transition={{ type: 'spring', stiffness: 140, damping: 20 }}
        className="absolute inset-x-0 top-0 h-[58%] origin-top rounded-t-3xl"
        style={{
          background: `linear-gradient(to bottom, ${palette.flapFrom}, ${palette.flapTo})`,
          clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
          zIndex: open ? 5 : 30,
        }}
      />

      <motion.div
        aria-hidden
        initial={false}
        animate={{ scale: open ? 0.4 : 1, opacity: open ? 0 : 1 }}
        transition={{ duration: 0.25 }}
        className={clsx(
          'absolute left-1/2 top-[44%] z-40 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-gold-100 bg-gold-300 font-extrabold shadow-card',
          seal.length > 5 ? 'text-[11px]' : 'text-sm',
        )}
        style={{ color: palette.sealText }}
      >
        {seal}
      </motion.div>
    </div>
  )
}
