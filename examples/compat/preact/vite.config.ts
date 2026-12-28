import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon({ compat: 'preact' })],
  resolve: {
    // zustand imports `react`. The alias names the layer, not `preact/compat`: Vite would bundle the real Preact into the library in dev.
    alias: [{ find: /^react$/, replacement: '@pyreon/preact-compat/compat' }],
    conditions: ['bun'],
  },
})
