import { en } from './en'
import { vi } from './vi'

type Widen<T> = T extends string
  ? string
  : T extends (...args: infer A) => string
    ? (...args: A) => string
    : { [K in keyof T]: Widen<T[K]> }

/** Shape every language dictionary must satisfy. Vietnamese is the source of truth. */
export type Dict = Widen<typeof vi>

export type Lang = 'vi' | 'en'

export const LANGS: { id: Lang; label: string; name: string; locale: string }[] = [
  { id: 'vi', label: 'VI', name: 'Tiếng Việt', locale: 'vi-VN' },
  { id: 'en', label: 'EN', name: 'English', locale: 'en-US' },
]

export const DICTS: Record<Lang, Dict> = { vi, en }
