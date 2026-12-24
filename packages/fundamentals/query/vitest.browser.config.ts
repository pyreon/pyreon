import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

const transferServer = fileURLToPath(new URL('./src/tests/fixtures/transfer-server.ts', import.meta.url))

export default defineBrowserConfig(playwright(), {
  test: {
    browser: {
      commands: {
        // A real page load of `transfer-app.ts` from the fixture server, in a
        // new tab: the browser's own parser runs the page's inline scripts
        // before the client entry hydrates it.
        loadTransferPage: async (ctx, path: string) => {
          const child = spawn('bun', [transferServer], { stdio: ['pipe', 'pipe', 'inherit'] })
          try {
            const first = await new Promise<string>((resolve, reject) => {
              createInterface({ input: child.stdout }).once('line', resolve)
              child.once('exit', (code) => reject(new Error(`fixture server exited (${code})`)))
            })
            const { origin } = JSON.parse(first) as { origin: string }
            const page = await ctx.context.newPage()
            const problems: string[] = []
            page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`))
            page.on('console', (msg) => {
              if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`${msg.type()}: ${msg.text()}`)
            })
            try {
              await page.goto(`${origin}${path}`, { waitUntil: 'load' })
              await page.waitForFunction(() => (globalThis as { __probe?: unknown }).__probe !== undefined)
              // Long enough for a fetch the page should not make to reach the server.
              await page.waitForTimeout(300)

              return {
                probe: await page.evaluate(() => (globalThis as unknown as { __probe: Record<string, unknown> }).__probe),
                fetches: await page.evaluate(async () => (await (await fetch('/api/fetches')).json()) as number),
                finalText: await page.evaluate(() => document.getElementById('post')?.textContent ?? ''),
                problems,
              }
            } finally {
              await page.close()
            }
          } finally {
            child.stdin.end()
            child.kill()
          }
        },
      },
    },
  },
})
