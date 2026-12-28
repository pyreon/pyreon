import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

/**
 * An app with a signed-in user whose data is in every package that can hold
 * some, built as it ships (`e2e/sign-out.spec.ts`). Not one of the shared
 * examples: every page of it depends on who is signed in.
 */
export default defineConfig({
  plugins: [pyreon(), zero({ mode: 'ssr', adapter: 'node', port: 5238 })],
  resolve: { conditions: ['bun'] },
})
