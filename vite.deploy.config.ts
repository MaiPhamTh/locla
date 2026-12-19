import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config'

// Used only for production builds (`vite build --config vite.deploy.config.ts`).
//
// ConnectKit has circular references, so everything the first page needs must live in ONE vendor chunk.
// Packages that are only ever loaded on demand (the bridge SDK, the QR decoder, the wallet connectors
// that wagmi imports lazily) are not needed for the first page, so they go in a separate chunk instead.
// "Needed for the first page" is worked out from the module graph: reachable through static imports
// from the entry, never through a dynamic import().
let staticallyReachable: Set<string> | undefined

export default mergeConfig(
  base,
  defineConfig({
    build: {
      chunkSizeWarningLimit: 4000,
      rollupOptions: {
        output: {
          manualChunks(id, { getModuleInfo, getModuleIds }) {
            if (!id.includes('node_modules')) return undefined
            if (process.env.CHUNKS === 'single') return 'vendor'

            if (!staticallyReachable) {
              const seen = new Set<string>()
              const queue = [...getModuleIds()].filter((moduleId) => getModuleInfo(moduleId)?.isEntry)
              while (queue.length > 0) {
                const next = queue.pop()!
                if (seen.has(next)) continue
                seen.add(next)
                for (const imported of getModuleInfo(next)?.importedIds ?? []) queue.push(imported)
              }
              staticallyReachable = seen
            }
            return staticallyReachable.has(id) ? 'vendor' : 'on-demand'
          },
        },
      },
    },
  }),
)
