import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  appType: 'custom', // the server entry renders the pages, not Vite's index.html fallback
  plugins: [pyreon({ ssr: { entry: './src/entry-server.ts' } })],
  server: {
    port: 5182,
  },
})
