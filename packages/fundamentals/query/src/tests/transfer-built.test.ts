// @vitest-environment node
/**
 * The transfer in a BUILT server, from the packages' `lib/` (LIB-level: CI
 * test cells run post-bootstrap; locally run `bun scripts/bootstrap.ts`
 * first). Each package registers its producer with a top-level call. Query's
 * is in the module that makes its clients request-scoped, which only
 * `sideEffects` in `package.json` keeps in a production bundle; the store's is
 * in the module of `defineStore`. The writer in `@pyreon/server` finds both
 * through `globalThis`, so it must also work when a bundle holds two copies of
 * `@pyreon/reactivity`.
 *
 * The bundle is one minified file per case, built by Vite as zero builds a
 * server, and run by Node.
 *
 * BISECT: without `./lib/index.js` in query's `sideEffects` → the first test
 * fails (the query entry is missing); a module variable
 * in place of the `globalThis` slot in `reactivity/src/transfer.ts` (rebuilt)
 * → the second test fails (no store entry).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Plugin, type Rollup } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const dir = mkdtempSync(join(tmpdir(), 'pyreon-transfer-built-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const ENTRY = `
import { h } from '@pyreon/core'
import { QueryClient, QueryClientProvider, useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { defineStore } from '@pyreon/store'

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60000 } } })
const useCart = defineStore('cart', () => ({ owner: signal('nobody') }))
const me = (who) => ({ queryKey: ['me'], queryFn: async () => 'query of ' + who })
const Page = () => {
  const q = useQuery(() => me('the component'))
  return h('p', null, () => q.data())
}
const handler = createHandler({
  App: () => h(QueryClientProvider, { client }, h(RouterView, null)),
  routes: [{
    path: '/',
    component: Page,
    loader: async ({ query }) => {
      await new Promise((r) => setTimeout(r, query.who === 'alice' ? 20 : 1))
      await client.prefetchQuery(me(query.who))
      useCart().store.owner.set('store of ' + query.who)
      await new Promise((r) => setTimeout(r, query.who === 'alice' ? 1 : 20))
    },
  }],
  clientEntry: false,
})
const page = async (who) => {
  const html = await (await handler(new Request('http://x/?who=' + who))).text()
  return /__PYREON_TRANSFER__:\\[\\]\\)\\.push\\((.*?)\\);document/.exec(html)?.[1] ?? ''
}
console.log(JSON.stringify(await Promise.all(['alice', 'bob'].map(page))))
`

/** Give the packages under `importers` their own copy of `@pyreon/reactivity`, chunks included. */
function secondReactivity(importers: string[]): Plugin {
  return {
    name: 'second-reactivity',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (importer === undefined) return undefined
      const fromCopy = importer.endsWith('?copy')
      const own = importers.some((p) => importer.includes(p)) && /^@pyreon\/reactivity(\/|$)/.test(id)
      if (!own && !(fromCopy && id.startsWith('.'))) return undefined
      const found = await this.resolve(id, importer.replace(/\?copy$/, ''), { skipSelf: true })

      return found && `${found.id}?copy`
    },
  }
}

/** Build ENTRY, run it, and return what each visitor's page carries. */
async function serve(name: string, plugins: Plugin[] = []): Promise<{ alice: string; bob: string; stderr: string; copies: number }> {
  const out = (await build({
    root: PKG,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    plugins: [
      {
        name: 'entry',
        resolveId: (id) => (id.endsWith('virtual:entry') ? '\0virtual:entry' : undefined),
        load: (id) => (id === '\0virtual:entry' ? ENTRY : undefined),
      },
      ...plugins,
    ],
    ssr: { noExternal: true },
    build: { write: false, minify: true, ssr: 'virtual:entry', rollupOptions: { output: { codeSplitting: false } } },
  })) as Rollup.RollupOutput
  const code = out.output.map((c) => ('code' in c ? c.code : '')).join('')
  const file = join(dir, `${name}.mjs`)
  writeFileSync(file, code)
  const run = spawnSync(process.execPath, [file], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' } })
  if (run.status !== 0) throw new Error(run.stderr)
  const [alice, bob] = JSON.parse(run.stdout.trim().split('\n').at(-1)!) as [string, string]

  return { alice, bob, stderr: run.stderr, copies: code.split('pyreon.transfer.producers').length - 1 }
}

describe('a built server', () => {
  it('lib/ is present (a skipped suite must never masquerade as coverage)', () => {
    expect(existsSync(resolve(PKG, 'lib/index.js'))).toBe(true)
  })

  it('sends the store and the query of each visitor to that visitor', async () => {
    const { alice, bob, stderr, copies } = await serve('one')
    expect(copies).toBe(1)
    for (const [who, page, other] of [['alice', alice, 'bob'], ['bob', bob, 'alice']] as const) {
      expect(page).toContain(`{"k":"store","v":{"cart":{"owner":"store of ${who}"}}}`)
      expect(page).toContain(`"d":"query of ${who}"`)
      expect(page).not.toContain(other)
    }
    expect(stderr).toBe('')
  }, 60_000)

  it('with two copies of @pyreon/reactivity: the store still arrives', async () => {
    const { alice, bob, copies } = await serve('store-copy', [secondReactivity(['/fundamentals/store/'])])
    expect(copies).toBe(2)
    expect(alice).toContain('"owner":"store of alice"')
    expect(bob).toContain('"owner":"store of bob"')
    expect(alice).toContain('"d":"query of alice"')
  }, 60_000)

  it('with a copy of its own, query cannot tell the visitors apart: it sends nothing and says why', async () => {
    const { alice, bob, stderr, copies } = await serve('query-copy', [secondReactivity(['/fundamentals/query/'])])
    expect(copies).toBe(2)
    expect(alice).toBe('{"k":"store","v":{"cart":{"owner":"store of alice"}}}')
    expect(bob).toBe('{"k":"store","v":{"cart":{"owner":"store of bob"}}}')
    expect(stderr.split('two copies of @pyreon/reactivity').length - 1).toBe(1)
  }, 60_000)
})
