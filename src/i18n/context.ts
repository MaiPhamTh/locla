import { createContext, useContext } from 'react'
import type { Dict, Lang } from './dicts'

export interface I18nValue {
  lang: Lang
  setLang: (lang: Lang) => void
  /** Active dictionary: `t.create.pack`, `t.create.days(7)`. */
  t: Dict
  /** BCP 47 locale for dates, e.g. `vi-VN`. */
  locale: string
}

export const I18nContext = createContext<I18nValue | null>(null)

export function useI18n(): I18nValue {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>')
  return value
}
