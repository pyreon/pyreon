import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

const fixture = fileURLToPath(new URL('./src/tests/fixtures/stream-store-server.ts', import.meta.url))
const slowFixture = fileURLToPath(new URL('./src/tests/fixtures/slow-stream-server.ts', import.meta.url))
const guardPageFixture = fileURLToPath(new URL('./src/tests/fixtures/guard-page-store-server.ts', import.meta.url))

/** What the slow-stream page reports (see `slow-stream-client.ts`). */
interface SlowStreamResult {
  probe: { atEntry: { queued: number; lateArrived: boolean }; hydrated: unknown; final: unknown }
  problems: string[]
}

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
        // What `createHandler` answers for a guard's not-found page of
        // `guard-page-store-app.ts` (#5114), rendered by bun.
        renderGuardStorePage: (_ctx, mode: 'stream' | 'string', path: string, app: 'store' | 'one-run' = 'store') =>
          new Promise<{ status: number; body: string; steps: string[] }>((resolve, reject) => {
            execFile('bun', [guardPageFixture, mode, path, app], { maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
              if (err) reject(new Error(`${err.message}\n${stderr}`))
              else resolve(JSON.parse(stdout) as { status: number; body: string; steps: string[] })
            })
          }),
        // A real page load over a slow real HTTP stream, under a strict CSP: a
        // new tab navigates to the fixture server and the browser's own parser
        // runs the scripts as the chunks arrive.
        loadSlowStreamedStorePage: async (ctx): Promise<SlowStreamResult> => {
          const child = spawn('bun', [slowFixture], { stdio: ['pipe', 'pipe', 'inherit'] })
          try {
            const first = await new Promise<string>((resolve, reject) => {
              const lines = createInterface({ input: child.stdout })
              lines.once('line', resolve)
              child.once('exit', (code) => reject(new Error(`fixture server exited (${code})`)))
            })
            const { origin } = JSON.parse(first) as { origin: string }
            const page = await ctx.context.newPage()
            const problems: string[] = []
            page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`))
            page.on('console', (msg) => {
              if (msg.type() === 'error') problems.push(`console: ${msg.text()}`)
            })
            try {
              await page.goto(`${origin}/`, { waitUntil: 'load' })
              await page.waitForFunction(() => document.getElementById('late') !== null)
              await page.waitForTimeout(50)
              const probe = await page.evaluate(() => {
                const p = (globalThis as { __probe?: { atEntry: unknown; hydrated: unknown; snapshot: () => unknown } }).__probe
                return p ? { atEntry: p.atEntry, hydrated: p.hydrated, final: p.snapshot() } : null
              })
              if (probe === null) throw new Error('[Pyreon] the client entry never ran')

              return { probe: probe as SlowStreamResult['probe'], problems }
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
