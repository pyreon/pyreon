import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

const signInFixture = fileURLToPath(new URL('./src/tests/fixtures/action-sign-in-server.ts', import.meta.url))

/** Where the page ended after `call` ran in it, or `'stayed: <url>'` when it never left the app. */
type SignInResult = { direct: string; submission: string; ran: string; idp: string }

export default defineBrowserConfig(playwright(), {
  test: {
    browser: {
      commands: {
        // A real Chromium tab on the fixture app's origin calls a gated action
        // whose sign-in page is on another origin, through the direct call and
        // useSubmission. The fixture server runs in bun (workspace sources).
        signInAcrossOrigins: async (ctx): Promise<SignInResult> => {
          const child = spawn('bun', [signInFixture], { stdio: ['pipe', 'pipe', 'inherit'] })
          try {
            const first = await new Promise<string>((resolve, reject) => {
              const lines = createInterface({ input: child.stdout })
              lines.once('line', resolve)
              child.once('exit', (code) => reject(new Error(`fixture server exited (${code})`)))
            })
            const { app, idp } = JSON.parse(first) as { app: string; idp: string }
            const run = async (call: 'callDirect' | 'submitForm'): Promise<string> => {
              const page = await ctx.context.newPage()
              try {
                await page.goto(`${app}/dashboard`)
                await page.waitForFunction((name) => name in globalThis, call)
                void page.evaluate((name) => {
                  void (globalThis as unknown as Record<string, () => Promise<unknown>>)[name]!()
                }, call).catch(() => {})
                try {
                  await page.waitForURL((url) => url.origin === idp, { timeout: 5000 })
                  return page.url()
                } catch {
                  return `stayed: ${page.url()}`
                }
              } finally {
                await page.close()
              }
            }
            const direct = await run('callDirect')
            const submission = await run('submitForm')
            const ran = await (await fetch(`${app}/ran`)).text()

            return { direct, submission, ran, idp }
          } finally {
            child.stdin.end()
            child.kill()
          }
        },
      },
    },
  },
})
