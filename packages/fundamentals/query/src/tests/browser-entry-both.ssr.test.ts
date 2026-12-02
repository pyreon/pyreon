// @vitest-environment node
//
// One process that loads BOTH entries (#5019): the browser entry first, its
// clients built, then the server renderer (which poisons the browser build),
// then the default entry (which installs the request scoping). The state is
// checked per call, never latched: once the default entry is installed the
// clients built earlier work, request-scoped, and a `shareAcrossRequests`
// client built through the browser entry stays shared (review r5021, item 6;
// probe `app/both.mjs`).
import { describe, expect, it } from 'vitest'
import * as B from '../browser'

const MISRESOLVED = /\[Pyreon\] @pyreon\/query's browser build is running on a server/

const pub = new B.QueryClient({ shareAcrossRequests: true })
const priv = new B.QueryClient()
// Review r5021b `mixcache.mjs`: a shared client's cache, built before the install.
const sharedCache = new B.QueryCache()
new B.QueryClient({ shareAcrossRequests: true, queryCache: sharedCache })
// And the reverse: a request-scoped client's cache, built before the install.
const scopedCache = new B.QueryCache()
new B.QueryClient({ queryCache: scopedCache })

const { runWithRequestContext } = await import('@pyreon/runtime-server')

describe('both entries in one process', () => {
  it('between the renderer and the default entry, the browser build throws', () => {
    expect(() => priv.getQueryData(['s'])).toThrow(MISRESOLVED)
  })

  it('after the default entry installs: same classes, scoping on, shared client still shared', async () => {
    const F = await import('../index')
    expect(F.QueryClient).toBe(B.QueryClient)
    expect(F.QueryCache).toBe(B.QueryCache)
    expect(F.useQuery).toBe(B.useQuery)

    await runWithRequestContext(async () => {
      pub.setQueryData(['p'], 'public')
      priv.setQueryData(['s'], 'alice')
    })
    expect(await runWithRequestContext(async () => pub.getQueryData(['p'])), 'shareAcrossRequests').toBe('public')
    expect(await runWithRequestContext(async () => priv.getQueryData(['s'])), 'request-scoped').toBeUndefined()
  })

  it("a cache claimed before the install keeps main's mixing error after it", async () => {
    const F = await import('../index')
    expect(() => new F.QueryClient({ queryCache: sharedCache })).toThrow(/different `shareAcrossRequests` setting/)
    expect(() => new F.QueryClient({ shareAcrossRequests: true, queryCache: scopedCache })).toThrow(
      /different `shareAcrossRequests` setting/,
    )
    // Control: the same order, all after the install.
    const cache = new F.QueryCache()
    new F.QueryClient({ shareAcrossRequests: true, queryCache: cache })
    expect(() => new F.QueryClient({ queryCache: cache })).toThrow(/different `shareAcrossRequests` setting/)
  })
})
