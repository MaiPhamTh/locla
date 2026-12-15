import { createContext, useContext } from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export interface ThemeValue {
  /** What the person picked. `system` follows the operating system. */
  preference: ThemePreference
  /** What is actually shown right now. */
  resolved: ResolvedTheme
  setPreference: (preference: ThemePreference) => void
}

export const THEME_STORAGE_KEY = 'locla:theme'

/** Browser UI colour (address bar on phones) for each theme. Keep in sync with --page in index.css. */
export const THEME_COLOR: Record<ResolvedTheme, string> = { light: '#FFF4DE', dark: '#1B0E12' }

export const ThemeContext = createContext<ThemeValue | null>(null)

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used inside <ThemeProvider>')
  return value
}
