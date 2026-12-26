import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defineBrowserConfig } from '@pyreon/vitest-config'
import { playwright } from '@vitest/browser-playwright'

const server = fileURLToPath(new URL('./src/tests/fixtures/calendar-server.ts', import.meta.url))

export default defineBrowserConfig(playwright(), {
  test: {
    testTimeout: 30_000,
    browser: {
      commands: {
        // What the server renders, from bun and the workspace sources: the browser cannot run the server renderer.
        renderCalendar: (_ctx, view: string) =>
          new Promise<string>((resolve, reject) => {
            execFile('bun', ['--jsx-import-source=@pyreon/core', server, view], (err, stdout, stderr) => {
              if (err) reject(new Error(`${err.message}\n${stderr}`))
              else resolve(stdout)
            })
          }),
      },
    },
  },
})
