import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { clsx } from 'clsx'
import { Loader2 } from 'lucide-react'

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={clsx('rounded-[28px] bg-white/80 p-5 shadow-card backdrop-blur', className)}>
      {children}
    </section>
  )
}

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <span className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">{children}</span>
      {hint && <span className="text-xs text-ink-soft">{hint}</span>}
    </div>
  )
}

export function Chip({
  active,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={clsx(
        'min-h-11 rounded-full px-4 text-sm font-semibold tabular-nums transition active:scale-95',
        active ? 'bg-ink text-cream-50' : 'bg-cream-100 text-ink hover:bg-cream-200',
        rest.className,
      )}
    >
      {children}
    </button>
  )
}

export function PrimaryButton({
  loading,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || loading}
      className={clsx(
        'flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-lixi-500 px-6 text-base font-bold text-white shadow-pop transition',
        'hover:bg-lixi-600 active:translate-y-0.5 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-lixi-500/50 disabled:shadow-none',
        className,
      )}
    >
      {loading && <Loader2 size={18} className="animate-spin" />}
      {children}
    </button>
  )
}

export function GhostButton({ children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className={clsx(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-cream-100 px-4 text-sm font-semibold text-ink transition hover:bg-cream-200 active:scale-95 disabled:opacity-50',
        className,
      )}
    >
      {children}
    </button>
  )
}

export const inputClass =
  'w-full rounded-2xl border-2 border-transparent bg-cream-100 px-4 py-3 text-base font-semibold text-ink placeholder:text-ink-soft/60 focus:border-jade-500 focus:outline-none'
