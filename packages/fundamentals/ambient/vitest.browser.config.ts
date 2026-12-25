import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

const localeServer = fileURLToPath(new URL('./src/tests/fixtures/locale-server.ts', import.meta.url))

export default defineBrowserConfig(playwright(), {
  test: {
    browser: {
      commands: {
        // `renderToString` output for the fixture label, rendered by bun from the workspace sources: the browser cannot
        // run the server renderer.
        renderLocaleLabel: (_ctx, tag: string) =>
          new Promise<string>((resolve, reject) => {
            execFile('bun', [localeServer, tag], (err, stdout, stderr) => {
              if (err) reject(new Error(`${err.message}\n${stderr}`))
              else resolve(stdout)
            })
          }),
      },
    },
  },
})
