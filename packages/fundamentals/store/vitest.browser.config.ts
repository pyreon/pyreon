import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

const fixture = fileURLToPath(new URL('./src/tests/fixtures/stream-store-server.ts', import.meta.url))

export default defineBrowserConfig(playwright(), {
  test: {
    browser: {
      commands: {
        // The page a real `createHandler` streams for the fixture app: its body
        // chunks, rendered by bun from the workspace sources (the browser
        // cannot run the server renderer).
        renderStreamedStorePage: (_ctx, mode: 'stream' | 'string' = 'stream') =>
          new Promise<string[]>((resolve, reject) => {
            execFile('bun', [fixture, mode], { maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
              if (err) reject(new Error(`${err.message}\n${stderr}`))
              else resolve(JSON.parse(stdout) as string[])
            })
          }),
      },
    },
  },
})
