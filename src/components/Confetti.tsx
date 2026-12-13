import { useMemo } from 'react'
import { motion, useReducedMotion } from 'framer-motion'

const COLORS = ['#E0313B', '#FFCF3E', '#FF9FAE', '#14A58F', '#F7B500', '#C5222E']

/** Deterministic pseudo-random in [0, 1): keeps render pure while pieces still look scattered. */
function rand(n: number): number {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

/** One-shot burst of paper pieces. Purely decorative. */
export function Confetti({ pieces = 44 }: { pieces?: number }) {
  const reduce = useReducedMotion()
  const items = useMemo(
    () =>
      Array.from({ length: pieces }, (_, i) => ({
        id: i,
        x: (rand(i * 5 + 1) - 0.5) * 360,
        y: -120 - rand(i * 5 + 2) * 140,
        rotate: rand(i * 5 + 3) * 540 - 270,
        delay: rand(i * 5 + 4) * 0.15,
        size: 6 + rand(i * 5 + 5) * 8,
        color: COLORS[i % COLORS.length],
        round: i % 3 === 0,
      })),
    [pieces],
  )

  if (reduce) return null

  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/3 flex justify-center">
      {items.map((p) => (
        <motion.span
          key={p.id}
          className="absolute block"
          style={{
            width: p.size,
            height: p.size * (p.round ? 1 : 1.8),
            background: p.color,
            borderRadius: p.round ? '9999px' : 2,
          }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 320], opacity: [1, 1, 0], rotate: p.rotate }}
          transition={{ duration: 1.8, delay: p.delay, ease: 'easeOut' }}
        />
      ))}
    </div>
  )
}
