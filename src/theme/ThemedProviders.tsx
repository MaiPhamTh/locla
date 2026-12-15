import type { ReactNode } from 'react'
import { ConnectKitProvider } from 'connectkit'
import { Toaster } from 'sonner'
import { ThemeProvider } from './ThemeProvider'
import { useTheme } from './theme-context'

function ThemedLibraries({ children }: { children: ReactNode }) {
  const { resolved } = useTheme()
  return (
    <ConnectKitProvider mode={resolved}>
      {children}
      <Toaster position="top-center" theme={resolved} />
    </ConnectKitProvider>
  )
}

/** Theme state plus the third-party UI (wallet modal, toasts) that has to follow it. */
export function ThemedProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ThemedLibraries>{children}</ThemedLibraries>
    </ThemeProvider>
  )
}
