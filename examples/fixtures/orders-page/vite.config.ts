import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

// Rendered per request, run as `node dist/index.js` by `e2e-configs/orders-page.config.ts`.
export default defineConfig({
  plugins: [pyreon(), zero({ mode: 'ssr', adapter: 'node', port: 5238 })],
  resolve: { conditions: ['bun'] },
})
