// @vitest-environment node
/**
 * The BUILT pair at runtime, as a published consumer gets it (#5019): a child
 * Node process imports `@pyreon/query` BY NAME from `lib/` (Node never matches
 * the workspace's `bun` condition), with and without `--conditions=browser`.
 * CI test cells run post-bootstrap; locally build the package first.
 *
 * - default (`import`) → `lib/index.js`: a module-level client is isolated
 *   per request. Fails if the build ever ships the default entry without the
 *   install (or with the install tree-shaken away).
 * - `--conditions=browser` → `lib/browser.js` in a process that has the server
 *   renderer: the clients built before the renderer loaded throw the
 *   `[Pyreon]` error, inside and outside a request, and nothing is shared.
 *
 * BISECT: delete the `installRequestScoping()` call from `lib/index.js` → the
 * first test fails (bob reads alice's data); remove `_onRequestOwnerReader`'s
 * call from the `MutationCache` static block in `lib/_chunks/query-client-*.js`
 * → the second test fails (the loader leaks instead of throwing).
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function run(script: string, conditions: string[] = []): Record<string, unknown> {
  const out = execFileSync(
    process.execPath,
    [...conditions.map((c) => `--conditions=${c}`), '--input-type=module', '-e', script],
    { cwd: PKG, env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8' },
  )

  return JSON.parse(out.trim().split('\n').at(-1)!) as Record<string, unknown>
}

const PROLOGUE = `
import { QueryCache as CoreQueryCache } from '@tanstack/query-core'
const resolved = import.meta.resolve('@pyreon/query').replace(/^.*\\/query\\//, '')
const { QueryClient, dehydrate } = await import('@pyreon/query')
const client = new QueryClient()
const plain = new QueryClient({ queryCache: new CoreQueryCache({ onError() {} }) })
const { runWithRequestContext } = await import('@pyreon/runtime-server')
const attempt = async (fn) => { try { return { value: await fn() } } catch (e) { return { error: String(e.message).slice(0, 60) } } }
`

describe('the built entries at runtime (by package name)', () => {
  it('lib/ is present (a skipped suite must never masquerade as coverage)', () => {
    expect(existsSync(resolve(PKG, 'lib/index.js'))).toBe(true)
    expect(existsSync(resolve(PKG, 'lib/browser.js'))).toBe(true)
  })

  it('default entry: a module-level client is request-scoped', () => {
    const r = run(`${PROLOGUE}
const visit = (user) => runWithRequestContext(async () => {
  await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => user })
  await plain.prefetchQuery({ queryKey: ['me'], queryFn: async () => user })
  return { own: client.getQueryData(['me']), plain: plain.getQueryData(['me']), state: dehydrate(client).queries.map((q) => q.state.data) }
})
const [alice, bob] = await Promise.all([visit('alice'), visit('bob')])
const carol = await runWithRequestContext(async () => [client.getQueryData(['me']) ?? null, plain.getQueryData(['me']) ?? null])
console.log(JSON.stringify({ resolved, alice, bob, carol, shared: client.getQueryData(['me']) ?? null }))`)
    expect(r.resolved).toBe('lib/index.js')
    expect(r.alice).toEqual({ own: 'alice', plain: 'alice', state: ['alice'] })
    expect(r.bob).toEqual({ own: 'bob', plain: 'bob', state: ['bob'] })
    expect(r.carol).toEqual([null, null])
    expect(r.shared).toBeNull()
  })

  it('browser entry where requests are served: every path throws, nothing is shared', () => {
    const r = run(
      `${PROLOGUE}
const A = await attempt(() => runWithRequestContext(() => plain.ensureQueryData({ queryKey: ['me'], queryFn: async () => 'hello alice' })))
const B = await attempt(() => runWithRequestContext(() => client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'alice' })))
const bob = await attempt(() => runWithRequestContext(async () => client.getQueryData(['me'])))
const C = await attempt(async () => dehydrate(client))
const D = await attempt(async () => new QueryClient())
console.log(JSON.stringify({ resolved, A, B, bob, C, D }))`,
      ['browser'],
    )
    expect(r.resolved).toBe('lib/browser.js')
    for (const key of ['A', 'B', 'bob', 'C', 'D']) {
      expect(r[key], key).toEqual({ error: expect.stringMatching(/^\[Pyreon\] @pyreon\/query's browser build is running/) })
    }
  })
})
