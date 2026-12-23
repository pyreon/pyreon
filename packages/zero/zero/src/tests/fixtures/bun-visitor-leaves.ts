/**
 * Run by `bun` (see `isr-whole-page.test.ts`): an ISR server behind
 * `Bun.serve`. One visitor closes the connection while the page renders,
 * another one waits for the same page, a third one comes later. Prints what
 * they get, per render mode.
 */
import { h, Suspense } from '@pyreon/core'
import { createServer } from '../../entry-server'

interface BunRuntime {
  serve(options: { port: number; fetch(req: Request): Response | Promise<Response> }): { port: number; stop(force?: boolean): void }
}

const bun = (globalThis as unknown as { Bun: BunRuntime }).Bun
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const Page = () =>
  h(
    Suspense,
    { fallback: h('i', null, 'wait') },
    h((async () => {
      await sleep(150)

      return h('p', null, '[whole]')
    }) as never, null),
  )

const result: Record<string, unknown> = {}

for (const mode of ['string', 'stream'] as const) {
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: every address it asks for has a route
  const server = createServer({ routes: [{ path: '/late', component: Page }], config: { mode: 'isr', ssr: { mode }, isr: { revalidate: 60 } } })
  let left = 0
  const running = bun.serve({
    port: 0,
    fetch: (req) => {
      req.signal.addEventListener('abort', () => left++)

      return server(req)
    },
  })
  const visit = async (signal?: AbortSignal) => {
    const res = await fetch(`http://localhost:${running.port}/late`, signal ? { signal } : {})

    return `${res.headers.get('x-isr-cache')} ${/\[(.*?)\]/.exec(await res.text())?.[1]}`
  }
  const leaving = new AbortController()
  const first = visit(leaving.signal).catch(() => 'left')
  await sleep(50)
  const second = visit()
  await sleep(20)
  leaving.abort()
  await first
  const waiting = await second
  result[mode] = { left, waiting, next: await visit() }
  running.stop(true)
}

// oxlint-disable-next-line no-console
console.log(JSON.stringify(result))
process.exit(0)
