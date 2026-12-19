import { Suspense, lazy, useState, type KeyboardEvent } from 'react'
import { clsx } from 'clsx'
import { t } from '@/i18n'
import { CreateEnvelope } from './CreateEnvelope'

// Less-used screens load only when opened, which keeps the first load small.
const GiftList = lazy(() => import('./GiftList').then((m) => ({ default: m.GiftList })))
const AddFunds = lazy(() => import('./AddFunds').then((m) => ({ default: m.AddFunds })))

type View = 'single' | 'list' | 'funds'

const VIEWS: { id: View; label: string }[] = [
  { id: 'single', label: t.send.single },
  { id: 'list', label: t.send.list },
  { id: 'funds', label: t.send.funds },
]

/** The Send tab: one envelope, or a whole list of people. */
export function SendTab() {
  const [view, setView] = useState<View>('single')

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = VIEWS[(index + step + VIEWS.length) % VIEWS.length]
    setView(next.id)
    document.getElementById(`send-${next.id}`)?.focus()
  }

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t.send.label} className="grid grid-cols-3 gap-1 rounded-full bg-surface-muted p-1">
        {VIEWS.map(({ id, label }, index) => (
          <button
            key={id}
            id={`send-${id}`}
            type="button"
            role="radio"
            aria-checked={view === id}
            tabIndex={view === id ? 0 : -1}
            onClick={() => setView(id)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={clsx(
              'min-h-11 rounded-full px-3 text-sm font-bold transition active:scale-95',
              view === id ? 'bg-surface text-fg shadow-card' : 'text-fg-muted hover:text-fg',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'single' && <CreateEnvelope />}
      {view !== 'single' && (
        <Suspense fallback={<div role="status" aria-label={t.send.loading} className="h-40 animate-pulse rounded-3xl bg-surface-muted" />}>
          {view === 'list' ? <GiftList /> : <AddFunds />}
        </Suspense>
      )}
    </div>
  )
}
