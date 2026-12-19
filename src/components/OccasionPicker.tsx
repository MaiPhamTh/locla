import { t } from '@/i18n'
import { OCCASION_IDS, PALETTES, type OccasionId } from '@/lib/occasions'
import { Label } from './ui'

/** Choose how the envelope looks. A radio group, so arrow keys and screen readers work. */
export function OccasionPicker({ value, onChange }: { value: OccasionId; onChange: (next: OccasionId) => void }) {
  return (
    <div>
      <Label id="occasion-label">{t.occasions.label}</Label>
      <div role="radiogroup" aria-labelledby="occasion-label" className="flex flex-wrap gap-2">
        {OCCASION_IDS.map((id) => {
          const active = value === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(id)}
              className={`flex min-h-11 items-center gap-2 rounded-full border-2 px-3 text-sm font-semibold transition active:scale-95 ${
                active ? 'border-fg bg-fg text-page' : 'border-fg/15 bg-surface text-fg hover:border-fg/30'
              }`}
            >
              <span
                aria-hidden
                className="h-3.5 w-3.5 rounded-full ring-2 ring-white/70"
                style={{ backgroundColor: PALETTES[id].pocketFrom }}
              />
              {t.occasions.names[id]}
            </button>
          )
        })}
      </div>
    </div>
  )
}
