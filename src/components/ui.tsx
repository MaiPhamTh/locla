import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { clsx } from 'clsx'
import { AlertCircle, Check, Loader2 } from 'lucide-react'
import { useI18n } from '@/i18n/context'

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={clsx('rounded-[28px] bg-white/85 p-5 shadow-card backdrop-blur sm:p-6', className)}>
      {children}
    </section>
  )
}

export function Label({ children, hint, htmlFor }: { children: ReactNode; hint?: string; htmlFor?: string }) {
  const text = 'text-xs font-bold uppercase tracking-[0.08em] text-ink-soft'
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={text}>
          {children}
        </label>
      ) : (
        <span className={text}>{children}</span>
      )}
      {hint && <span className="text-xs tabular-nums text-ink-soft">{hint}</span>}
    </div>
  )
}

/** Inline field error. Announced to screen readers; icon + text so colour is never the only signal. */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-2 flex items-start gap-1.5 text-sm font-medium text-lixi-700">
      <AlertCircle size={16} aria-hidden className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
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
      aria-pressed={active}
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
      aria-busy={loading || undefined}
      {...rest}
      disabled={rest.disabled || loading}
      className={clsx(
        'flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-lixi-500 px-6 text-base font-bold text-white shadow-pop transition',
        'hover:bg-lixi-600 active:translate-y-0.5 active:scale-[0.99]',
        'disabled:cursor-not-allowed disabled:bg-cream-200 disabled:text-ink-soft disabled:shadow-none',
        loading && 'disabled:bg-lixi-600 disabled:text-white',
        className,
      )}
    >
      {loading && <Loader2 size={18} aria-hidden className="animate-spin" />}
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
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-cream-100 px-4 text-sm font-semibold text-ink transition hover:bg-cream-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
    >
      {children}
    </button>
  )
}

export interface StepItem {
  label: string
  state: 'todo' | 'active' | 'done'
}

/** Real progress of a multi-transaction action. Driven by actual wallet and receipt state. */
export function Steps({ steps }: { steps: StepItem[] }) {
  const { t } = useI18n()
  return (
    <ol className="space-y-2 rounded-2xl bg-cream-100 p-4" aria-label={t.ui.stepsLabel}>
      {steps.map((s, i) => (
        <li
          key={s.label}
          aria-current={s.state === 'active' ? 'step' : undefined}
          className={clsx('flex items-center gap-3 text-sm', s.state === 'todo' ? 'text-ink-soft' : 'font-semibold text-ink')}
        >
          <span
            className={clsx(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums',
              s.state === 'done' && 'bg-jade-600 text-white',
              s.state === 'active' && 'bg-lixi-500 text-white',
              s.state === 'todo' && 'bg-cream-200 text-ink-soft',
            )}
          >
            {s.state === 'done' ? (
              <Check size={14} aria-hidden />
            ) : s.state === 'active' ? (
              <Loader2 size={14} aria-hidden className="animate-spin" />
            ) : (
              i + 1
            )}
          </span>
          <span>{s.label}</span>
          <span className="sr-only">
            {s.state === 'done' ? t.ui.stepDone : s.state === 'active' ? t.ui.stepActive : t.ui.stepTodo}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function PreviewRows({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-ink/10 rounded-2xl bg-cream-100 px-4 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-ink-soft">{r.label}</dt>
          <dd className="text-right font-semibold tabular-nums text-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export const inputClass =
  'w-full rounded-2xl border-2 border-transparent bg-cream-100 px-4 py-3 text-base font-semibold text-ink placeholder:text-ink-soft/70 focus:border-jade-600 focus:outline-none'

export const inputInvalidClass = 'border-lixi-500 focus:border-lixi-500'
