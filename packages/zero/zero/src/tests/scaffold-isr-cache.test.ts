/**
 * #5083 — every server entry we ship lets the ISR cache work.
 *
 * The scaffold's shared `src/entry-server.ts` (every `create-zero` template
 * and mode with a server, the monorepo's `apps/web` included) and four example
 * apps carried `cacheMiddleware({ staleWhileRevalidate: 120 })`, whose default
 * stamped every page `Cache-Control: no-cache`. The ISR cache refuses a
 * `no-cache` response, so an app scaffolded with `--mode isr` answered every
 * request with `x-isr-cache: BYPASS`, and so did a page an SSR app routes to
 * ISR (`routeRules`, or a route's own `renderMode` — what `export const
 * revalidate` infers to under `mode: 'auto'`).
 *
 * The page's `Cache-Control` is now decided on the final response, after the
 * ISR store decision: `private, no-cache` by default (shared caches only with
 * the opt-in `isr.sharedCache`), so it never stops the in-process cache.
 *
 * Each case drives the REAL entry file (the template with `{{ssrMode}}`
 * substituted as `scaffold.ts` does, or the example's file as is), with only
 * the `virtual:zero/*` specifiers pointed at a stand-in module, and the built
 * config delivered the way a zero build delivers it (`__ZERO_SERVER_CONFIG__`).
 * The real-build half (a `zero build` of a fixture with this template) is in
 * `integration/isr-locale-build.test.ts`.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { SERVER_RENDERED_CACHE_CONTROL } from '../page-cache-control'

const REPO = resolve(import.meta.dirname, '../../../../..')
const TEMPLATE = join(REPO, 'packages/zero/create-zero/templates/_shared/src/entry-server.ts')
const SCAFFOLD = join(REPO, 'packages/zero/create-zero/src/scaffold.ts')
const VITE_CONFIG_GEN = join(REPO, 'packages/zero/create-zero/src/generators/vite-config.ts')

// Inside the package so the entries resolve `@pyreon/zero/*` and are
// transformed like any test source; removed when the file ends.
const OUT = join(import.meta.dirname, `.tmp-scaffold-entries-${process.pid}`)
mkdirSync(OUT, { recursive: true })

writeFileSync(
  join(OUT, 'virtual.ts'),
  `import { h } from '@pyreon/core'
export const routes = [
  { path: '/', component: () => h('p', null, 'home') },
  { path: '/about', component: () => h('p', null, 'about') },
  { path: '/news', component: () => h('p', null, 'news'), meta: { renderMode: 'isr' } },
]
export const routeMiddleware = []
export const apiRoutes = []
`,
)

afterAll(() => {
  rmSync(OUT, { recursive: true, force: true })
})

const g = globalThis as { __ZERO_SERVER_CONFIG__?: unknown }

afterEach(() => {
  delete g.__ZERO_SERVER_CONFIG__
})

interface Entry {
  name: string
  source: () => string
  /** The scaffold modes this entry is generated for (ISR caches a buffered render: `string` only). */
  appIsr: boolean
}

/** The template as `scaffold.ts` writes it for a `{{ssrMode}}`; guarded against the scaffolder drifting. */
function template(ssrMode: 'string' | 'stream'): string {
  expect(readFileSync(SCAFFOLD, 'utf-8')).toMatch(/isr: 'string'/)
  expect(readFileSync(SCAFFOLD, 'utf-8')).toMatch(/'ssr-stream': 'stream'/)

  return readFileSync(TEMPLATE, 'utf-8').replaceAll('{{ssrMode}}', ssrMode)
}

const ENTRIES: Entry[] = [
  // create-zero --mode isr, and --mode ssr-string (same substitution).
  { name: 'template-string', source: () => template('string'), appIsr: true },
  // create-zero --mode ssr-stream (the default SSR mode).
  { name: 'template-stream', source: () => template('stream'), appIsr: false },
  ...['examples/hn-clone', 'examples/fixtures/cpa/app', 'examples/fixtures/cpa/blog', 'examples/fixtures/cpa/dash'].map(
    (dir): Entry => ({
      name: dir.replaceAll('/', '-'),
      source: () => readFileSync(join(REPO, dir, 'src/entry-server.ts'), 'utf-8'),
      appIsr: true,
    }),
  ),
]

let seq = 0

/** Write `entry` with its virtual imports pointed at the stand-in, then import its default handler under `built`. */
async function load(entry: Entry, built: Record<string, unknown>): Promise<(req: Request) => Promise<Response>> {
  const src = entry.source().replace(/from ['"]virtual:zero\/(routes|route-middleware|api-routes)['"]/g, "from './virtual'")
  expect(src, `${entry.name} must import the virtual routes`).toContain("from './virtual'")
  const file = join(OUT, `${entry.name}-${seq++}.ts`)
  writeFileSync(file, src)
  g.__ZERO_SERVER_CONFIG__ = built

  return ((await import(/* @vite-ignore */ file)) as { default: (req: Request) => Promise<Response> }).default
}

/** Two anonymous GETs of `path`: the second must be served by the ISR cache, shared-cacheable. */
async function expectIsrHit(handler: (req: Request) => Promise<Response>, path: string): Promise<void> {
  const first = await handler(new Request(`http://localhost${path}`))
  expect(first.status).toBe(200)
  const firstState = [first.headers.get('x-isr-cache'), first.headers.get('cache-control')]
  await first.text()
  const second = await handler(new Request(`http://localhost${path}`))
  await second.text()
  expect(
    [firstState, [second.headers.get('x-isr-cache'), second.headers.get('cache-control')]],
    `first and second GET ${path}`,
  ).toEqual([
    // Cached IN PROCESS (the #5083 bug), and by default never handed to a
    // shared cache: the private label is applied on the way out, after the
    // store decision.
    ['MISS', SERVER_RENDERED_CACHE_CONTROL],
    ['HIT', SERVER_RENDERED_CACHE_CONTROL],
  ])
}

describe.each(ENTRIES)('$name: ISR pages are served from the cache (#5083)', (entry) => {
  it.runIf(entry.appIsr)("app mode 'isr' (create-zero --mode isr): the second GET is a HIT", async () => {
    const handler = await load(entry, { mode: 'isr', isr: { revalidate: 60 } })
    await expectIsrHit(handler, '/about')
  })

  it("app mode 'ssr' + routeRules renderMode 'isr': the second GET is a HIT", async () => {
    const handler = await load(entry, { mode: 'ssr', isr: { revalidate: 60 }, routeRules: { '/about': { renderMode: 'isr' } } })
    await expectIsrHit(handler, '/about')
  })

  it("app mode 'ssr' + a route declaring renderMode 'isr': the second GET is a HIT", async () => {
    const handler = await load(entry, { mode: 'ssr', isr: { revalidate: 60 } })
    await expectIsrHit(handler, '/news')
    // The SSR page beside it is rendered per request and never shared.
    const ssr = await handler(new Request('http://localhost/about'))
    await ssr.text()
    expect([ssr.headers.get('x-isr-cache'), ssr.headers.get('cache-control')]).toEqual([null, SERVER_RENDERED_CACHE_CONTROL])
  })
})

describe('the ISR page policy keeps per-visitor responses private', () => {
  const entry = ENTRIES[0]!

  it('a credentialed request is a BYPASS, private, and never stored', async () => {
    const handler = await load(entry, { mode: 'isr', isr: { revalidate: 60 } })
    const signedIn = await handler(new Request('http://localhost/about', { headers: { cookie: 'sid=1' } }))
    await signedIn.text()
    expect([signedIn.headers.get('x-isr-cache'), signedIn.headers.get('cache-control')]).toEqual([
      'BYPASS',
      SERVER_RENDERED_CACHE_CONTROL,
    ])
    const anon = await handler(new Request('http://localhost/about'))
    await anon.text()
    expect(anon.headers.get('x-isr-cache'), 'the credentialed render was not stored').toBe('MISS')
  })

  it('a Cache-Control the app sets wins over the render-mode policy', async () => {
    const src = template('string').replace(
      'createServer({',
      "createServer({ middleware: [(ctx) => { ctx.headers.set('cache-control', 'public, max-age=0, must-revalidate') }],",
    )
    expect(src).toContain('must-revalidate')
    const handler = await load({ name: 'template-own-cc', source: () => src, appIsr: true }, { mode: 'isr', isr: { revalidate: 60 } })
    for (const state of ['MISS', 'HIT']) {
      const res = await handler(new Request('http://localhost/about'))
      await res.text()
      expect([res.headers.get('x-isr-cache'), res.headers.get('cache-control')]).toEqual([state, 'public, max-age=0, must-revalidate'])
    }
  })

  it('the scaffold writes app mode isr with a 60 s window (what the cases above assume)', () => {
    expect(readFileSync(VITE_CONFIG_GEN, 'utf-8')).toContain("isr: `mode: 'isr',\\n      isr: { revalidate: 60 }`")
  })
})
