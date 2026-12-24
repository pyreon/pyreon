import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    pyreon(),
    // `?embed` shows the workshop in a frame of its own pages.
    zero({ security: { frame: 'same-origin' } }),
  ],
  resolve: {
    conditions: ['bun'],
  },
})
