/** Registers the offline-capable service worker. Only in production builds, so the dev server never caches anything. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The app works the same without it.
    })
  })
}
