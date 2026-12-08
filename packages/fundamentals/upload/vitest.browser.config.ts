import { defineBrowserConfig } from '@pyreon/vitest-config'
import { playwright } from '@vitest/browser-playwright'
import { uploadTestServer } from './src/tests/test-server.ts'

export default defineBrowserConfig(playwright(), {
  plugins: [uploadTestServer()],
  test: {
    testTimeout: 30_000,
    // Every file talks to the one stateful server of `test-server.ts` (open requests, counters, gates, `/reset`), so files run
    // one at a time; `browser-setup.ts` claims the server per file and fails loudly if two files ever overlap.
    fileParallelism: false,
    setupFiles: ['./src/tests/browser-setup.ts'],
  },
})
