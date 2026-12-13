import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Gift, Inbox, Sparkles } from 'lucide-react'
import { clsx } from 'clsx'
import { Header } from '@/components/Header'
import { CreateEnvelope } from '@/components/CreateEnvelope'
import { ClaimEnvelope } from '@/components/ClaimEnvelope'
import { MyEnvelopes } from '@/components/MyEnvelopes'
import { LOCLA_ADDRESS } from '@/lib/locla'
import { I18nProvider } from '@/i18n/I18nProvider'
import { useI18n } from '@/i18n/context'

type Tab = 'create' | 'claim' | 'mine'

const TABS: { id: Tab; icon: typeof Gift }[] = [
  { id: 'create', icon: Gift },
  { id: 'claim', icon: Sparkles },
  { id: 'mine', icon: Inbox },
]

/** A share link carries the code in the #fragment: `#LOC-12-ABCD-...`. */
function codeFromHash(): string {
  const raw = decodeURIComponent(window.location.hash.replace(/^#/, ''))
  return /^LOC[-\s]/i.test(raw) ? raw : ''
}

function Shell() {
  const { t } = useI18n()
  const labels: Record<Tab, string> = { create: t.app.tabCreate, claim: t.app.tabClaim, mine: t.app.tabMine }
  const [initialCode, setInitialCode] = useState(codeFromHash)
  const [tab, setTab] = useState<Tab>(initialCode ? 'claim' : 'create')
  const reduceMotion = useReducedMotion()
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ create: null, claim: null, mine: null })

  useEffect(() => {
    const onHash = () => {
      const code = codeFromHash()
      if (code) {
        setInitialCode(code)
        setTab('claim')
      }
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    const target = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (index + step + TABS.length) % TABS.length
    if (!step && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const next = TABS[target].id
    setTab(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="min-h-dvh pb-24">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-cream-50"
      >
        {t.app.skip}
      </a>
      <Header />

      <main id="main" className="mx-auto mt-5 w-full max-w-lg space-y-5 px-4">
        <div
          role="tablist"
          aria-label={t.app.tabsLabel}
          className="grid grid-cols-3 gap-1 rounded-full bg-white/80 p-1 shadow-card backdrop-blur"
        >
          {TABS.map(({ id, icon: Icon }, i) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el
              }}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={clsx(
                'flex min-h-11 items-center justify-center gap-1.5 rounded-full text-sm font-bold transition active:scale-95',
                tab === id ? 'bg-lixi-500 text-white shadow-pop' : 'text-ink-soft hover:bg-cream-100 hover:text-ink',
              )}
            >
              <Icon size={16} aria-hidden />
              {labels[id]}
            </button>
          ))}
        </div>

        {!LOCLA_ADDRESS && (
          <p role="alert" className="rounded-2xl bg-peach-100 px-4 py-3 text-sm font-medium text-lixi-700">
            {t.app.noContract}
          </p>
        )}

        <motion.div
          key={tab}
          id={`panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          {tab === 'create' && <CreateEnvelope />}
          {tab === 'claim' && <ClaimEnvelope key={initialCode} initialCode={initialCode} />}
          {tab === 'mine' && <MyEnvelopes />}
        </motion.div>

        <p className="px-2 text-center text-xs text-ink-soft">
          {t.app.testnetNote}
        </p>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <Shell />
    </I18nProvider>
  )
}
