import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { clsx } from 'clsx'

interface Props {
  open: boolean
  children?: ReactNode
  className?: string
}

/** A red envelope. Closed: sealed with a gold stamp. Open: the card slides out. */
export function EnvelopeArt({ open, children, className }: Props) {
  return (
    <div className={clsx('relative mx-auto h-48 w-72 [perspective:900px]', className)}>
      <div aria-hidden className="absolute inset-0 rounded-3xl bg-lixi-700 shadow-pop" />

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
        className="absolute inset-x-0 bottom-0 h-[78%] rounded-b-3xl bg-gradient-to-b from-lixi-500 to-lixi-600"
        style={{ clipPath: 'polygon(0 0, 50% 46%, 100% 0, 100% 100%, 0 100%)', zIndex: 20 }}
      />

      <motion.div
        aria-hidden
        initial={false}
        animate={{ rotateX: open ? 180 : 0 }}
        transition={{ type: 'spring', stiffness: 140, damping: 20 }}
        className="absolute inset-x-0 top-0 h-[58%] origin-top rounded-t-3xl bg-gradient-to-b from-lixi-400 to-lixi-500"
        style={{
          clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
          zIndex: open ? 5 : 30,
        }}
      />

      <motion.div
        aria-hidden
        initial={false}
        animate={{ scale: open ? 0.4 : 1, opacity: open ? 0 : 1 }}
        transition={{ duration: 0.25 }}
        className="absolute left-1/2 top-[44%] z-40 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-gold-100 bg-gold-300 text-sm font-extrabold text-lixi-700 shadow-card"
      >
        Luck
      </motion.div>
    </div>
  )
}
