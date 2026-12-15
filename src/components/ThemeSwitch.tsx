import type { KeyboardEvent } from 'react'
import { clsx } from 'clsx'
import { Monitor, Moon, Sun } from 'lucide-react'
import { t } from '@/i18n'
import { useTheme, type ThemePreference } from '@/theme/theme-context'

const OPTIONS: { id: ThemePreference; icon: typeof Sun; label: string }[] = [
  { id: 'system', icon: Monitor, label: t.theme.system },
  { id: 'light', icon: Sun, label: t.theme.light },
  { id: 'dark', icon: Moon, label: t.theme.dark },
]

/** System / Light / Dark picker. A radio group, so arrow keys move between the options. */
export function ThemeSwitch() {
  const { preference, setPreference } = useTheme()

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = OPTIONS[(index + step + OPTIONS.length) % OPTIONS.length]
    setPreference(next.id)
    document.getElementById(`theme-${next.id}`)?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={t.theme.label}
      className="inline-flex items-center gap-0.5 rounded-full bg-surface p-0.5 shadow-card"
    >
      {OPTIONS.map(({ id, icon: Icon, label }, index) => {
        const active = preference === id
        return (
          <button
            key={id}
            id={`theme-${id}`}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            tabIndex={active ? 0 : -1}
            onClick={() => setPreference(id)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={clsx(
              'flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95',
              active ? 'bg-fg text-page' : 'text-fg-muted hover:bg-surface-muted hover:text-fg',
            )}
          >
            <Icon size={18} aria-hidden />
          </button>
        )
      })}
    </div>
  )
}
