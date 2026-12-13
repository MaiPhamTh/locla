import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DICTS, LANGS, type Lang } from './dicts'
import { I18nContext } from './context'

const STORAGE_KEY = 'locla:lang'

function readLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'vi' || saved === 'en') return saved
  } catch {
    // storage unavailable: fall through to the default
  }
  return 'vi'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readLang)

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // the choice still applies for this session
    }
  }, [])

  useEffect(() => {
    const dict = DICTS[lang]
    document.documentElement.lang = lang
    document.title = dict.meta.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', dict.meta.description)
  }, [lang])

  const value = useMemo(
    () => ({ lang, setLang, t: DICTS[lang], locale: LANGS.find((l) => l.id === lang)?.locale ?? 'vi-VN' }),
    [lang, setLang],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
