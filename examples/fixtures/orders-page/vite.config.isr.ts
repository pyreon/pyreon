import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

// Rendered once per page of the list, then stored. Its own folder, so both servers of the suite can run at once.
export default defineConfig({
  plugins: [pyreon(), zero({ mode: 'isr', adapter: 'node', port: 5239 })],
  build: { outDir: 'dist-isr' },
  resolve: { conditions: ['bun'] },
})
