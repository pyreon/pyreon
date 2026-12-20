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
import { h, onUnmount } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, RouterProvider, RouterView, serverData, useRoute } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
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
const useMaybe = defineStore('nav-maybe', () => ({ user: signal<string | undefined>('setup'), seen: signal(0) }))
const useAccount = defineStore('nav-account', () => ({ user: signal<{ name: string } | null>(null) }))
// A module-level signal a setup() returns: every request's store holds this one object.
const shared = signal('module')
const useShared = defineStore('nav-shared', () => ({ value: shared }))
const WRITE_METHOD_NAMES = ['set', 'update', 'trigger'] as const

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

  it('a revalidate of the page on screen applies the state its loaders wrote', async () => {
    let n = 0
    const { router } = serve(() => {
      useCart().store.count.set(++n * 10)
      return {}
    })
    await router.push('/shop')
    expect(useCart().store.count()).toBe(10)
    await router.revalidate()
    expect(router.currentRoute().path).toBe('/shop')
    expect(useCart().store.count()).toBe(20)
  })

  it('a field a loader writes to undefined reaches the browser (JSON has no undefined)', async () => {
    const { handler, router } = serve(() => {
      useMaybe().store.user.set(undefined)
      useMaybe().store.seen.set(1)

      return {}
    })
    const { body } = await dataAnswer(handler, '/shop')
    expect(body.transfer).toEqual([{ k: 'store', v: { 'nav-maybe': { seen: 1 } }, u: [['nav-maybe', 'user']] }])
    useMaybe().store.user.set('Ada')
    await router.push('/shop')
    expect(useMaybe().store.user()).toBeUndefined()
    expect(useMaybe().store.seen()).toBe(1)
  })

  it('a store whose only written field became undefined is still sent', async () => {
    const { handler } = serve(() => {
      useMaybe().store.user.set(undefined)

      return {}
    })
    const { body } = await dataAnswer(handler, '/shop')
    expect(body.transfer).toEqual([{ k: 'store', v: { 'nav-maybe': {} }, u: [['nav-maybe', 'user']] }])
  })
})

// ─── Mounted: the page the navigation leaves never sees the new state ───────

/** Serve `server` and mount `client` in a RouterView, at `start`. */
async function mountApp(server: RouteRecord[], client: RouteRecord[], start: string) {
  const handler = createServer({ routes: server, config: { mode: 'ssr', ssr: { mode: 'string' } } })
  vi.stubGlobal('fetch', (url: string) => handler(new Request(new URL(String(url), ORIGIN))))
  window.history.replaceState(null, '', start)
  const router = createRouter({ routes: client, mode: 'history' })
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), root)
  cleanups.push(() => {
    unmount()
    root.remove()
    router.destroy()
  })
  await router.isReady()

  return { router, root }
}

const logout = () => {
  useAccount().store.user.set(null)

  return {}
}

/**
 * `/in/account` and `/in/shop` under a layout that stays mounted and renders
 * from the route AND the user: "Hi <name>" on the account page (which needs a
 * user), "guest" elsewhere. Each page renders the user too. `loaders` are the
 * pages' server loaders. Every run of the layout's and the pages' bindings is
 * recorded.
 */
function layoutApp(loaders: { account?: () => unknown; shop?: () => unknown }) {
  const layoutSaw: string[] = []
  const pageSaw: string[] = []
  const Layout = () => {
    const route = useRoute()

    return h(
      'section',
      null,
      h('b', null, () => {
        const path = route().path
        const user = useAccount().store.user()
        layoutSaw.push(`${path} ${user?.name ?? 'null'}`)

        return path.startsWith('/in/account') ? `Hi ${user!.name}` : 'guest'
      }),
      h(RouterView, null),
    )
  }
  const Account = () =>
    h('p', null, () => {
      const user = useAccount().store.user()
      pageSaw.push(`account ${user?.name ?? 'null'}`)

      return ` account of ${user!.name}`
    })
  const Shop = () =>
    h('p', null, () => {
      const user = useAccount().store.user()
      pageSaw.push(`shop ${user?.name ?? 'null'}`)

      return ` shop for ${user?.name ?? 'guest'}`
    })
  const page = (path: string, component: () => unknown, loader: (() => unknown) | undefined, client: boolean): RouteRecord =>
    loader === undefined
      ? { path, component: component as RouteRecord['component'] }
      : client
        ? { path, component: component as RouteRecord['component'], hasServerLoader: true, serverData: serverData() }
        : { path, component: component as RouteRecord['component'], serverLoader: loader as RouteRecord['serverLoader'] }
  const tree = (client: boolean): RouteRecord[] => [
    {
      path: '/in',
      component: Layout,
      children: [page('account', Account, loaders.account, client), page('shop', Shop, loaders.shop, client)],
    },
  ]

  return { server: tree(false), client: tree(true), layoutSaw, pageSaw }
}

describe('the navigation state applies after the old page is gone, before the new one renders (#5164)', () => {
  it('a logout: the account page never renders a null user, the shop page renders it first time', async () => {
    const events: string[] = []
    const Account = () => {
      onUnmount(() => events.push('account unmounted'))

      return h('p', null, () => `Hi ${useAccount().store.user()!.name}`)
    }
    const Shop = () => h('p', null, () => {
      const name = useAccount().store.user()?.name ?? 'guest'
      events.push(`shop renders ${name}`)

      return `Shop for ${name}`
    })
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
    const server: RouteRecord[] = [
      { path: '/account', component: Account },
      { path: '/shop', component: Shop, serverLoader: logout },
    ]
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
    const client: RouteRecord[] = [
      { path: '/account', component: Account },
      { path: '/shop', component: Shop, hasServerLoader: true, serverData: serverData() },
    ]
    useAccount().store.user.set({ name: 'Ada' })
    const { router, root } = await mountApp(server, client, '/account')
    expect(root.textContent).toBe('Hi Ada')

    await router.push('/shop')

    expect(router.currentRoute().path).toBe('/shop')
    expect(root.textContent).toBe('Shop for guest')
    expect(events).toEqual(['account unmounted', 'shop renders guest'])
    expect(useAccount().store.user()).toBeNull()
  })

  it('logout: a layout reading the route and the user sees both change in one run', async () => {
    const app = layoutApp({ shop: logout })
    useAccount().store.user.set({ name: 'Ada' })
    const { router, root } = await mountApp(app.server, app.client, '/in/account')
    expect(root.textContent).toBe('Hi Ada account of Ada')

    await expect(router.push('/in/shop')).resolves.toBe('committed')

    expect(router.currentRoute().path).toBe('/in/shop')
    expect(root.textContent).toBe('guest shop for guest')
    expect(app.layoutSaw).toEqual(['/in/account Ada', '/in/shop null'])
    expect(app.pageSaw).toEqual(['account Ada', 'shop null'])
  })

  it('login: a layout reading the route and the user sees both change in one run', async () => {
    const login = () => {
      useAccount().store.user.set({ name: 'Ada' })

      return {}
    }
    const app = layoutApp({ account: login })
    const { router, root } = await mountApp(app.server, app.client, '/in/shop')
    expect(root.textContent).toBe('guest shop for guest')

    await expect(router.push('/in/account')).resolves.toBe('committed')

    expect(router.currentRoute().path).toBe('/in/account')
    expect(root.textContent).toBe('Hi Ada account of Ada')
    expect(app.layoutSaw).toEqual(['/in/shop null', '/in/account Ada'])
    expect(app.pageSaw).toEqual(['shop null', 'account Ada'])
  })

  it('each route under its own layout: the old layout is torn down before the state applies', async () => {
    const AccountLayout = () => h('section', null, () => `Account of ${useAccount().store.user()!.name}`, h(RouterView, null))
    const ShopLayout = () => h('section', null, h(RouterView, null))
    const Page = () => h('p', null, () => `: ${useAccount().store.user()?.name ?? 'guest'}`)
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
    const server: RouteRecord[] = [
      { path: '/account', component: AccountLayout, children: [{ path: '', component: Page }] },
      { path: '/shop', component: ShopLayout, children: [{ path: '', component: Page, serverLoader: logout }] },
    ]
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
    const client: RouteRecord[] = [
      { path: '/account', component: AccountLayout, children: [{ path: '', component: Page }] },
      {
        path: '/shop',
        component: ShopLayout,
        children: [{ path: '', component: Page, hasServerLoader: true, serverData: serverData() }],
      },
    ]
    useAccount().store.user.set({ name: 'Ada' })
    const { router, root } = await mountApp(server, client, '/account')
    expect(root.textContent).toBe('Account of Ada: Ada')

    await router.push('/shop')

    expect(root.textContent).toBe(': guest')
  })
})

// ─── The write tracking never outlives its request ──────────────────────────

describe('the server tracks writes only while the request runs (#5164)', () => {
  it('a module-level signal gets its own methods back, and a later request does not send it', async () => {
    const before = WRITE_METHOD_NAMES.map((m) => Object.getOwnPropertyDescriptor(shared, m))
    let write = true
    const { handler } = serve(() => {
      useShared()
      if (write) shared.set('written')
      useCart().store.count.set(1)

      return {}
    })
    const first = await dataAnswer(handler, '/shop')
    expect(first.body.transfer).toEqual([{ k: 'store', v: { 'nav-shared': { value: 'written' }, 'nav-cart': { count: 1 } } }])
    expect(WRITE_METHOD_NAMES.map((m) => Object.getOwnPropertyDescriptor(shared, m))).toEqual(before)

    // Written outside any request, then a request that does not write it.
    shared.set('outside')
    write = false
    const second = await dataAnswer(handler, '/shop')
    expect(second.body.transfer).toEqual([{ k: 'store', v: { 'nav-cart': { count: 1 } } }])
    expect(WRITE_METHOD_NAMES.map((m) => Object.getOwnPropertyDescriptor(shared, m))).toEqual(before)
    shared.set('module')
  })

  it('a loader that throws releases the tracking too', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = WRITE_METHOD_NAMES.map((m) => Object.getOwnPropertyDescriptor(shared, m))
    const { handler } = serve(() => {
      useShared()
      throw new Error('loader failed')
    })
    const { res } = await dataAnswer(handler, '/shop')
    expect(res.status).toBe(500)
    expect(WRITE_METHOD_NAMES.map((m) => Object.getOwnPropertyDescriptor(shared, m))).toEqual(before)
  })

  it('a request that ends first leaves the tracking of one still running', async () => {
    let release: () => void = () => {}
    const { handler } = serve(async ({ query }) => {
      useShared()
      if (query.who === 'slow') {
        await new Promise<void>((r) => (release = r))
        shared.set('slow wrote')
      }

      return {}
    })
    const slow = dataAnswer(handler, '/shop?who=slow')
    await new Promise((r) => setTimeout(r, 5))
    const fast = await dataAnswer(handler, '/shop?who=fast')
    expect(fast.body.transfer).toBeUndefined()
    release()
    expect((await slow).body.transfer).toEqual([{ k: 'store', v: { 'nav-shared': { value: 'slow wrote' } } }])
    shared.set('module')
  })
})
