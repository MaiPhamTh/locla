import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config'

// Used only for production builds (`vite build --config vite.deploy.config.ts`).
// ConnectKit has circular references, so all vendor code must live in a single chunk.
export default mergeConfig(
  base,
  defineConfig({
    build: {
      chunkSizeWarningLimit: 4000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) return 'vendor'
          },
        },
      },
    },
  }),
)
