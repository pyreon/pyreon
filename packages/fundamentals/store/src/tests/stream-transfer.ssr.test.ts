// @vitest-environment node
/**
 * #5137: store state filled on the server reaches the browser on STREAMED
 * pages too. `renderPage` (string mode) wrote `window.__PYREON_STORE_STATE__`,
 * the stream branch of `createHandler` built its scripts from the loader data
 * only, so a streamed page's stores started from their initial values in the
 * browser.
 *
 * Both modes now write the transfer channel (`__PYREON_TRANSFER__`), and the
 * stream writes it where it can write a script: after the shell, after each
 * Suspense swap, at the end, each time only what changed, inside the request.
 * These specs read the page the way a browser does: every transfer script is
 * EVALUATED in order and the `store` entries are applied, last write wins.
 *
 * `@pyreon/server` and `@pyreon/router` are devDependencies for this file
 * (fundamentals → core is the permitted direction; nothing ships it).
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { redirect, type RouteRecord, RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineStore, resetAllStores } from '../index'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App: ComponentFn = () => h(RouterView, null)
const MODES = ['string', 'stream'] as const

const useCart = defineStore('cart', () => ({ count: signal(0), owner: signal('nobody') }))
const useSession = defineStore('session', () => ({ token: signal('') }), { ssr: false })
const useLate = defineStore('late', () => ({ ready: signal(false) }))

afterEach(() => resetAllStores())

function handlerFor(routes: RouteRecord[], mode: (typeof MODES)[number], nonce?: string) {
  return createHandler({
    App,
    routes,
    mode,
    template: TEMPLATE,
    clientEntry: false,
    ...(nonce ? { middleware: [(ctx) => void (ctx.locals.cspNonce = nonce)] } : {}),
  })
}

/** The inline scripts of `html` that write the transfer queue, in document order. */
function transferScripts(html: string): Array<{ open: string; body: string; at: number }> {
  const out: Array<{ open: string; body: string; at: number }> = []
  const re = /(<script[^>]*>)([\s\S]*?)<\/script>/g
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    if (m[2]!.includes('__PYREON_TRANSFER__')) out.push({ open: m[1]!, body: m[2]!, at: m.index })
  }

  return out
}

/** What the browser ends up with: every transfer script run in order, `store` entries applied. */
function storeStateOf(html: string): Record<string, Record<string, unknown>> {
  const self: Record<string, unknown> = {}
  for (const { body } of transferScripts(html)) {
    // oxlint-disable-next-line no-new-func -- evaluating the page's own script, as the browser does
    new Function('self', 'document', body)(self, { currentScript: null })
  }
  const state: Record<string, Record<string, unknown>> = {}
  for (const entry of (self.__PYREON_TRANSFER__ as Array<{ k: string; v: Record<string, Record<string, unknown>> }>) ?? []) {
    if (entry.k === 'store') for (const id of Object.keys(entry.v)) state[id] = { ...state[id], ...entry.v[id] }
  }

  return state
}

const tick = (ms = 5) => new Promise<void>((r) => setTimeout(r, ms))

describe('store state reaches the browser in string AND stream mode (#5137)', () => {
  it.each(MODES)('%s: a store written while the shell renders', async (mode) => {
    const Page: ComponentFn = () => {
      const cart = useCart().store
      cart.count.set(3)
      cart.owner.set('alice')

      return h('p', null, () => `${cart.owner()} has ${cart.count()}`)
    }
    const html = await (await handlerFor([{ path: '/', component: Page }], mode)(new Request('http://x/'))).text()
    expect(html).toContain('alice has 3')
    expect(storeStateOf(html)).toEqual({ cart: { count: 3, owner: 'alice' } })
  })

  it('stream: a store first used inside a late Suspense boundary goes out with that boundary', async () => {
    async function Late() {
      await tick(10)
      useLate().store.ready.set(true)
      return h('p', { id: 'late' }, 'late ready')
    }
    const Page: ComponentFn = () =>
      h(Suspense, { fallback: h('p', null, 'loading') }, h(Late as unknown as ComponentFn, null))
    const html = await (await handlerFor([{ path: '/', component: Page }], 'stream')(new Request('http://x/'))).text()
    expect(storeStateOf(html)).toEqual({ late: { ready: true } })
    // Written after the boundary's markup, never before it.
    const [script] = transferScripts(html)
    expect(script!.at).toBeGreaterThan(html.indexOf('late ready'))
  })

  it('stream: a store changed by a late boundary sends the change; the last write wins', async () => {
    async function Late() {
      await tick(10)
      useCart().store.count.set(9)
      return h('p', null, 'late')
    }
    const Page: ComponentFn = () => {
      useCart().store.count.set(1)
      useLate().store.ready.set(true)
      return h('div', null, h('p', null, 'shell'), h(Suspense, { fallback: 'x' }, h(Late as unknown as ComponentFn, null)))
    }
    const html = await (await handlerFor([{ path: '/', component: Page }], 'stream')(new Request('http://x/'))).text()
    const scripts = transferScripts(html)
    // After the shell (both stores), after the swap (only the store that changed).
    expect(scripts.length).toBe(2)
    expect(scripts[0]!.body).toContain('"late"')
    expect(scripts[1]!.body).toContain('"count":9')
    expect(scripts[1]!.body).not.toContain('"late"')
    // Only the FIELD that changed: a late script never resets another field.
    expect(scripts[1]!.body).not.toContain('"owner"')
    expect(storeStateOf(html)).toEqual({ cart: { count: 9, owner: 'nobody' }, late: { ready: true } })
  })

  it.each(MODES)('%s: concurrent requests each carry only their own state', async (mode) => {
    async function Writer(props: { who: string }) {
      useCart().store.owner.set(props.who)
      // Interleave the two requests across an await.
      await tick(props.who === 'alice' ? 15 : 1)
      useCart().store.count.set(props.who === 'alice' ? 1 : 2)

      return h('p', null, props.who)
    }
    const routes: RouteRecord[] = [
      { path: '/alice', component: () => h(Writer as unknown as ComponentFn, { who: 'alice' }) },
      { path: '/bob', component: () => h(Writer as unknown as ComponentFn, { who: 'bob' }) },
    ]
    const handler = handlerFor(routes, mode)
    const [a, b] = await Promise.all([
      handler(new Request('http://x/alice')).then((r) => r.text()),
      handler(new Request('http://x/bob')).then((r) => r.text()),
    ])
    expect(storeStateOf(a)).toEqual({ cart: { count: 1, owner: 'alice' } })
    expect(storeStateOf(b)).toEqual({ cart: { count: 2, owner: 'bob' } })
  })

  it.each(MODES)('%s: an `ssr: false` store is never in the page', async (mode) => {
    const Page: ComponentFn = () => {
      useSession().store.token.set('secret-token')
      useCart().store.count.set(1)
      return h('p', null, 'x')
    }
    const html = await (await handlerFor([{ path: '/', component: Page }], mode)(new Request('http://x/'))).text()
    expect(html).not.toContain('secret-token')
    expect(storeStateOf(html)).toEqual({ cart: { count: 1, owner: 'nobody' } })
  })

  it('nor is one that untyped code gave `ssr: null`', async () => {
    const useOdd = defineStore('odd', () => ({ token: signal('secret-token') }), { ssr: null as unknown as boolean })
    const Page: ComponentFn = () => h('p', null, String(useOdd().store.token().length))
    const html = await (await handlerFor([{ path: '/', component: Page }], 'string')(new Request('http://x/'))).text()
    expect(html).not.toContain('secret-token')
  })

  it.each(MODES)('%s: every transfer script carries the CSP nonce', async (mode) => {
    const Page: ComponentFn = () => {
      useCart().store.count.set(1)
      return h('p', null, 'x')
    }
    const html = await (await handlerFor([{ path: '/', component: Page }], mode, 'n0nce')(new Request('http://x/'))).text()
    const scripts = transferScripts(html)
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) expect(s.open).toBe('<script nonce="n0nce">')
  })

  it.each(MODES)('%s: script-breaking text and a __proto__ key stay inert data', async (mode) => {
    const usePayload = defineStore('payload', () => ({
      text: signal(''),
      map: signal<Record<string, string>>({}),
    }))
    const evil = '</script><script>self.pwned=1</script><!--<script>  '
    const Page: ComponentFn = () => {
      usePayload().store.text.set(evil)
      usePayload().store.map.set(JSON.parse('{"__proto__":"own","a":"b"}') as Record<string, string>)
      return h('p', null, 'x')
    }
    const html = await (await handlerFor([{ path: '/', component: Page }], mode)(new Request('http://x/'))).text()
    // One script element per transfer write: nothing broke out of it.
    expect(html).not.toContain('<script>self.pwned')
    const state = storeStateOf(html)
    expect(state.payload!.text).toBe(evil)
    const map = state.payload!.map as Record<string, string>
    expect(Object.getPrototypeOf(map)).toBe(Object.prototype)
    expect(Object.hasOwn(map, '__proto__')).toBe(true)
    expect(map.a).toBe('b')
  })

  it.each(MODES)('%s: nothing is sent for a redirected or refused page', async (mode) => {
    const Writes: ComponentFn = () => {
      useCart().store.count.set(5)
      return h('p', null, 'x')
    }
    const routes: RouteRecord[] = [
      {
        path: '/away',
        component: Writes,
        loader: () => {
          useCart().store.count.set(7)
          redirect('/elsewhere')
        },
      },
      {
        path: '/denied',
        component: Writes,
        beforeEnter: () => {
          useCart().store.count.set(8)
          return false
        },
      },
    ]
    const handler = handlerFor(routes, mode)
    for (const path of ['/away', '/denied']) {
      const res = await handler(new Request(`http://x${path}`))
      const body = await res.text()
      expect(body, path).not.toContain('__PYREON_TRANSFER__')
    }
  })

  it.each(MODES)('%s: a page that uses no store writes no transfer script', async (mode) => {
    const html = await (await handlerFor([{ path: '/', component: () => h('p', null, 'plain') }], mode)(new Request('http://x/'))).text()
    expect(html).not.toContain('__PYREON_TRANSFER__')
  })

  it('stream: a store that cannot be serialized is reported and left out; every other store is sent', async () => {
    const useBad = defineStore('bad', () => ({ big: signal<unknown>(0) }))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      async function Late() {
        await tick(10)
        // JSON-safe again: now it goes out.
        useBad().store.big.set(7)
        return h('p', null, 'late')
      }
      const Page: ComponentFn = () => {
        useCart().store.count.set(1)
        useBad().store.big.set(10n)
        return h('div', null, h(Suspense, { fallback: 'x' }, h(Late as unknown as ComponentFn, null)))
      }
      const html = await (await handlerFor([{ path: '/', component: Page }], 'stream')(new Request('http://x/'))).text()
      const scripts = transferScripts(html)
      expect(scripts[0]!.body).toContain('"cart"')
      expect(scripts[0]!.body).not.toContain('"bad"')
      expect(storeStateOf(html)).toEqual({ cart: { count: 1, owner: 'nobody' }, bad: { big: 7 } })
      const reported = error.mock.calls.map((c) => String(c[0]))
      expect(reported.some((m) => m.includes('[Pyreon] Store "bad" holds state that is not JSON-serializable'))).toBe(true)
    } finally {
      error.mockRestore()
    }
  })

  it('stream: an unchanged value is not sent again at the next write', async () => {
    const useList = defineStore('list', () => ({ items: signal<string[]>([]), owner: signal(''), n: signal(0) }))
    async function Late() {
      await tick(10)
      useList().store.n.set(1)
      return h('p', null, 'late')
    }
    const Page: ComponentFn = () => {
      useList().store.items.set(['a'])
      useList().store.owner.set('alice')
      return h('div', null, h(Suspense, { fallback: 'x' }, h(Late as unknown as ComponentFn, null)))
    }
    const html = await (await handlerFor([{ path: '/', component: Page }], 'stream')(new Request('http://x/'))).text()
    const scripts = transferScripts(html)
    expect(scripts.length).toBe(2)
    expect(scripts[1]!.body).toContain('{"k":"store","v":{"list":{"n":1}}}')
    expect(storeStateOf(html)).toEqual({ list: { items: ['a'], owner: 'alice', n: 1 } })
  })

  it('stream: a value mutated in place and triggered in a late boundary is sent (array push, nested field)', async () => {
    const useBag = defineStore('bag', () => ({
      items: signal<string[]>(['a']),
      profile: signal<{ name: string; tags: { lang: string } }>({ name: 'ann', tags: { lang: 'en' } }),
    }))
    async function Late() {
      await tick(10)
      const bag = useBag()
      bag.store.items().push('b')
      bag.store.items.trigger()
      bag.store.profile().tags.lang = 'cs'
      bag.store.profile.trigger()

      return h('p', null, () => bag.store.items().join(','))
    }
    const Page: ComponentFn = () => {
      useBag()
      return h('div', null, h(Suspense, { fallback: 'x' }, h(Late as unknown as ComponentFn, null)))
    }
    for (const mode of MODES) {
      const html = await (await handlerFor([{ path: '/', component: Page }], mode)(new Request('http://x/'))).text()
      expect(html, mode).toContain('a,b')
      expect(storeStateOf(html), mode).toEqual({ bag: { items: ['a', 'b'], profile: { name: 'ann', tags: { lang: 'cs' } } } })
    }
  })
})
