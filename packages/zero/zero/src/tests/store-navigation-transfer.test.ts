// @vitest-environment happy-dom
/**
 * #5164: store state reaches the browser on a CLIENT NAVIGATION too. A full
 * page load writes the state the request's stores hold into the page (the
 * transfer scripts, #5137); a client navigation fetched `/_pyreon/data`,
 * whose answer held the loader data only, so a store a server loader wrote
 * kept its `setup()` value in the browser.
 *
 * The data answer now carries `transfer: [{ k: 'store', v }]` with every
 * top-level field the server loaders WROTE during that request, whatever its
 * value (a logout setting `user` back to its `setup()` null included), and the
 * router applies it when the navigation commits. A field nobody wrote is not
 * sent, so what the visitor did to it is kept.
 *
 * A history-mode client router against the real `createServer` (string
 * mode), with the real `@pyreon/store`: the server's stores live in the
 * request's registry, the browser's in the page's.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, serverData } from '@pyreon/router'
import { effect } from '@pyreon/reactivity'
import { defineStore, resetAllStores, signal } from '@pyreon/store'
import { __clearStoreHydrationForTesting } from '@pyreon/store/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'

const ORIGIN = 'http://localhost'
const Page = () => h('p', null, 'page')

const useCart = defineStore('nav-cart', () => ({ count: signal(0), note: signal('setup'), items: signal<string[]>([]) }))
const useProfile = defineStore('nav-profile', () => ({ name: signal('anonymous') }))
const useSession = defineStore('nav-session', () => ({ token: signal('') }), { ssr: false })
const useBroken = defineStore('nav-broken', () => ({ big: signal<unknown>(0) }))
const useAuth = defineStore('nav-auth', () => ({ user: signal<string | null>(null) }))

type Loader = (ctx: { query: Record<string, string> }) => unknown

/** The server's and the browser's route trees for `/` and `/shop`, whose server loader is `loader`. */
function trees(loader: Loader) {
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
  const server: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/shop', component: Page, serverLoader: loader as RouteRecord['serverLoader'] },
  ]
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
  const client: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/shop', component: Page, hasServerLoader: true, serverData: serverData() },
  ]

  return { server, client }
}

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetAllStores()
  __clearStoreHydrationForTesting()
})

function serve(loader: Loader) {
  const { server, client } = trees(loader)
  const handler = createServer({ routes: server, config: { mode: 'ssr', ssr: { mode: 'string' } } })
  vi.stubGlobal('fetch', (url: string) => handler(new Request(new URL(String(url), ORIGIN))))
  window.history.replaceState(null, '', '/')
  const router = createRouter({ routes: client, mode: 'history' })
  cleanups.push(() => router.destroy())

  return { handler, router }
}

/** The data endpoint's answer for `path`, parsed. */
async function dataAnswer(handler: (req: Request) => Promise<Response>, path: string) {
  const res = await handler(new Request(`${ORIGIN}/_pyreon/data?path=${encodeURIComponent(path)}`))

  return { res, body: (await res.json()) as { data?: unknown; transfer?: Array<{ k: string; v: Record<string, unknown> }> } }
}

describe('a client navigation receives the store state its server loaders wrote (#5164)', () => {
  it('shows the server value, keeps a field the visitor changed and the server did not', async () => {
    const { router } = serve(() => {
      useCart().store.count.set(5)
      return { ok: true }
    })
    // The visitor changed both fields in the browser before navigating.
    const cart = useCart().store
    cart.count.set(1)
    cart.note.set('visitor')

    await router.push('/shop')

    expect(router.currentRoute().path).toBe('/shop')
    expect(cart.count()).toBe(5)
    expect(cart.note()).toBe('visitor')
  })

  it('answers the fields the loaders wrote, an in-place mutation (trigger) included', async () => {
    const { handler } = serve(() => {
      const store = useCart().store
      store.count.set(2)
      store.items().push('apple')
      store.items.trigger()

      return {}
    })
    const { res, body } = await dataAnswer(handler, '/shop')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(body.transfer).toEqual([{ k: 'store', v: { 'nav-cart': { count: 2, items: ['apple'] } } }])
  })

  it('a field written back to its setup() value is sent: a logout and an emptied cart reach the browser', async () => {
    const { handler, router } = serve(() => {
      useAuth().store.user.set(null)
      useCart().store.items.set([])
      useCart().store.count.set(9)
      useCart().store.count.set(0)

      return {}
    })
    const { body } = await dataAnswer(handler, '/shop')
    expect(body.transfer).toEqual([{ k: 'store', v: { 'nav-auth': { user: null }, 'nav-cart': { items: [], count: 0 } } }])
    // The browser holds a signed-in user and a full cart from earlier.
    useAuth().store.user.set('Ada')
    useCart().store.items.set(['apple'])
    useCart().store.count.set(4)
    await router.push('/shop')
    expect(useAuth().store.user()).toBeNull()
    expect(useCart().store.items()).toEqual([])
    expect(useCart().store.count()).toBe(0)
  })

  it('applies the state with the route commit: never the new state on the old route', async () => {
    const { router } = serve(() => {
      useCart().store.count.set(5)
      return {}
    })
    const cart = useCart().store
    const seen: Array<[string, number]> = []
    const stop = effect(() => {
      seen.push([router.currentRoute().path, cart.count()])
    })
    cleanups.push(() => stop.dispose())
    await router.push('/shop')
    expect(seen).toEqual([
      ['/', 0],
      ['/shop', 5],
    ])
  })

  it('a superseded navigation never applies its state', async () => {
    let release: () => void = () => {}
    const { router } = serve(async ({ query }) => {
      useCart().store.count.set(Number(query.n))
      if (query.n === '7') await new Promise<void>((r) => (release = r))
      return {}
    })
    const slow = router.push('/shop?n=7')
    await new Promise((r) => setTimeout(r, 5))
    await router.push('/')
    release()
    await slow
    expect(router.currentRoute().path).toBe('/')
    expect(useCart().store.count()).toBe(0)
  })

  it('a store the browser has not created yet starts from the server value when it is', async () => {
    const { router } = serve(() => {
      useProfile().store.name.set('Ada')
      return {}
    })
    await router.push('/shop')
    expect(useProfile().store.name()).toBe('Ada')
  })

  it('never sends an ssr: false store, and nothing when no store changed', async () => {
    const { handler } = serve(() => {
      useSession().store.token.set('SECRET-TOKEN')
      useCart()
      return {}
    })
    const { res, body } = await dataAnswer(handler, '/shop')
    expect(body.transfer).toBeUndefined()
    expect(JSON.stringify(body)).not.toContain('SECRET-TOKEN')
    expect(res.status).toBe(200)
  })

  it('reports a store it cannot serialize by its id and still sends the others', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = serve(() => {
      useBroken().store.big.set(10n)
      useCart().store.count.set(3)
      return {}
    })
    const { body } = await dataAnswer(handler, '/shop')
    expect(body.transfer).toEqual([{ k: 'store', v: { 'nav-cart': { count: 3 } } }])
    expect(errors.mock.calls.some((call) => String(call[0]).includes('"nav-broken"'))).toBe(true)
  })

  it("keeps each visitor's state to their own answer, concurrent requests included", async () => {
    const { handler } = serve(async ({ query }) => {
      useCart().store.note.set(`visitor-${query.who}`)
      await new Promise((r) => setTimeout(r, query.who === 'a' ? 10 : 0))
      return {}
    })
    const [a, b] = await Promise.all([dataAnswer(handler, '/shop?who=a'), dataAnswer(handler, '/shop?who=b')])
    expect(a.body.transfer).toEqual([{ k: 'store', v: { 'nav-cart': { note: 'visitor-a' } } }])
    expect(b.body.transfer).toEqual([{ k: 'store', v: { 'nav-cart': { note: 'visitor-b' } } }])
    // The page's own store was never touched by either request.
    expect(useCart().store.note()).toBe('setup')
  })

  it('a later navigation applies again, and the page queue does not grow with each one', async () => {
    let n = 0
    const { router } = serve(() => {
      useCart().store.count.set(++n)
      return {}
    })
    const queue = (globalThis as { __PYREON_TRANSFER__?: unknown[] }).__PYREON_TRANSFER__
    const before = Array.isArray(queue) ? queue.length : 0
    for (let i = 0; i < 3; i++) {
      await router.push(i % 2 === 0 ? '/shop' : '/shop?again=1')
      expect(useCart().store.count()).toBe(i + 1)
      await router.push('/')
    }
    const after = (globalThis as { __PYREON_TRANSFER__?: unknown[] }).__PYREON_TRANSFER__
    expect(after?.length ?? 0).toBe(before)
  })
})
