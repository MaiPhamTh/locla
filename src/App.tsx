import { useEffect, useState } from 'react'
import { Gift, Inbox, Sparkles } from 'lucide-react'
import { clsx } from 'clsx'
import { Header } from '@/components/Header'
import { CreateEnvelope } from '@/components/CreateEnvelope'
import { ClaimEnvelope } from '@/components/ClaimEnvelope'
import { MyEnvelopes } from '@/components/MyEnvelopes'
import { LOCLA_ADDRESS } from '@/lib/locla'

type Tab = 'create' | 'claim' | 'mine'

const TABS: { id: Tab; label: string; icon: typeof Gift }[] = [
  { id: 'create', label: 'Gói lộc', icon: Gift },
  { id: 'claim', label: 'Nhận lộc', icon: Sparkles },
  { id: 'mine', label: 'Tủ lộc', icon: Inbox },
]

/** A share link carries the code in the #fragment: `#LOC-12-ABCD-...`. */
function codeFromHash(): string {
  const raw = decodeURIComponent(window.location.hash.replace(/^#/, ''))
  return /^LOC[-\s]/i.test(raw) ? raw : ''
}

export default function App() {
  const [initialCode, setInitialCode] = useState(codeFromHash)
  const [tab, setTab] = useState<Tab>(initialCode ? 'claim' : 'create')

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

  return (
    <div className="min-h-dvh pb-24">
      <Header />

      <main className="mx-auto mt-5 w-full max-w-lg space-y-5 px-4">
        <nav aria-label="Chức năng" className="grid grid-cols-3 gap-1 rounded-full bg-white/70 p-1 shadow-card backdrop-blur">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => setTab(id)}
              className={clsx(
                'flex min-h-11 items-center justify-center gap-1.5 rounded-full text-sm font-bold transition active:scale-95',
                tab === id ? 'bg-lixi-500 text-white shadow-pop' : 'text-ink-soft hover:text-ink',
              )}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </nav>

        {!LOCLA_ADDRESS && (
          <p className="rounded-2xl bg-peach-100 px-4 py-3 text-sm font-medium text-lixi-700">
            Chưa cấu hình địa chỉ contract. Thêm VITE_LOCLA_ADDRESS vào .env rồi khởi động lại.
          </p>
        )}

        {tab === 'create' && <CreateEnvelope />}
        {tab === 'claim' && <ClaimEnvelope key={initialCode} initialCode={initialCode} />}
        {tab === 'mine' && <MyEnvelopes />}
      </main>
    </div>
  )
}
