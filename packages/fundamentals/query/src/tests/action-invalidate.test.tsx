/**
 * A server action's `ctx.invalidate(...)` through the real pipeline: zero's
 * `createServer` runs the action, the browser's action client reads the
 * answer, and the query on screen fetches again.
 *
 * BISECT: `if (body?.invalidate) _deliverTransfer(...)` removed from zero's
 * `readActionAnswer` → nothing refetches; `_mounted.push` removed from
 * `mounted-clients.ts` → the same; `splice(lastIndexOf)` replaced by `pop()` →
 * the unmount-order test fails; one `invalidateQueries` call per key → the
 * query two keys match is fetched twice.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { _actionStub, _defineActionWithId, _resetActions } from '@pyreon/zero/internal'
import { createServer } from '@pyreon/zero/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useQuery } from '../index'
import { createSyncStoragePersister, PersistQueryClientProvider } from '../persist'

const server = createServer({
  routes: [{ path: '/', component: () => null }, { path: '*', component: () => null }],
  config: { mode: 'ssr' },
})

interface Ctx {
  invalidate: (...keys: (readonly unknown[])[]) => void
}

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms))
const cleanups: (() => void)[] = []

beforeEach(() => {
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => server(new Request(new URL(url, 'http://localhost/'), init)))
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  _resetActions()
  vi.unstubAllGlobals()
})

const newClient = () => new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } } })

/** A page under `client` showing `key`; returns the element, its fetch count and its unmount. */
function show(client: QueryClient, key: readonly unknown[], Provider = QueryClientProvider as never, props: object = {}) {
  const queryFn = vi.fn(async () => `v${queryFn.mock.calls.length}`)
  const View = () => {
    const q = useQuery(() => ({ queryKey: key, queryFn }))
    return h('p', null, () => String(q.data() ?? 'loading'))
  }
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(h(Provider, { client, ...props }, h(View, null)), el)
  cleanups.push(unmount)

  return { el, queryFn, unmount: () => (cleanups.splice(cleanups.indexOf(unmount), 1), unmount()) }
}

/** The browser's call to an action that names `keys`. */
async function save(...keys: (readonly unknown[])[]): Promise<void> {
  _defineActionWithId('action_save', (ctx: Ctx) => ctx.invalidate(...keys))
  await _actionStub('action_save')({})
}

describe('ctx.invalidate in the browser', () => {
  it('the query on screen fetches again; one under another key does not', async () => {
    const client = newClient()
    const posts = show(client, ['posts', 'all'])
    const user = show(client, ['user'])
    await tick()
    await save(['posts'])
    await tick()
    expect([posts.el.textContent, user.el.textContent]).toEqual(['v2', 'v1'])
    expect([posts.queryFn.mock.calls.length, user.queryFn.mock.calls.length]).toEqual([2, 1])
  })

  it('a query that two of the keys match fetches once', async () => {
    const posts = show(newClient(), ['posts', 'all'])
    await tick()
    await save(['posts'], ['posts', 'all'], [])
    await tick()
    expect(posts.queryFn).toHaveBeenCalledTimes(2)
    expect(posts.el.textContent).toBe('v2')
  })

  it('a filter field that is undefined matches the query that was asked for without it', async () => {
    const posts = show(newClient(), ['posts', { tag: undefined, page: 2 }])
    const other = show(newClient(), ['posts', { page: 3 }])
    await tick()
    await save(['posts', { tag: undefined, page: 2 }])
    await tick()
    expect([posts.queryFn.mock.calls.length, other.queryFn.mock.calls.length]).toEqual([2, 1])
  })

  it('a query not on screen is stale, and fetches when it is shown again', async () => {
    const client = newClient()
    show(client, ['user'])
    const posts = show(client, ['posts'])
    await tick()
    posts.unmount()
    await save(['posts'])
    await tick()
    expect(posts.queryFn).toHaveBeenCalledTimes(1)
    expect(client.getQueryState(['posts'])?.isInvalidated).toBe(true)
  })

  it('every mounted client hears it once, also under two providers; an unmounted one does not', async () => {
    const a = newClient()
    const b = newClient()
    const gone = newClient()
    const spies = [a, b, gone].map((c) => vi.spyOn(c, 'invalidateQueries'))
    show(a, ['x'])
    const again = show(a, ['y'])
    show(b, ['x'])
    show(gone, ['x']).unmount()
    await tick()
    await save(['x'])
    expect(spies.map((s) => s.mock.calls.length)).toEqual([1, 1, 0])
    // Out of order: the first client's second provider leaves, `b` was mounted after it.
    again.unmount()
    await save(['x'])
    expect(spies.map((s) => s.mock.calls.length)).toEqual([2, 2, 0])
  })

  it('reaches the page after a sign-out as well', async () => {
    const posts = show(newClient(), ['posts'])
    await tick()
    await resetScope('user')
    await tick()
    expect(posts.el.textContent).toBe('v2')
    await save(['posts'])
    await tick()
    expect(posts.el.textContent).toBe('v3')
  })

  it('works under PersistQueryClientProvider', async () => {
    const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    const persistOptions = { persister: createSyncStoragePersister({ storage }) }
    const posts = show(newClient(), ['posts'], PersistQueryClientProvider as never, { persistOptions })
    await tick(30)
    await save(['posts'])
    await tick(30)
    expect(posts.el.textContent).toBe('v2')
  })
})
