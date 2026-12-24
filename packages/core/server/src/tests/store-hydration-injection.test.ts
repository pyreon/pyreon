// @vitest-environment node
/**
 * The server half of the transfer channel: `renderPage` writes the state of
 * the request's stores once the render is done. The writer asks the
 * producer `@pyreon/store` registers for the request's registry and reads each
 * entry through a structural contract (a `state` snapshot and the `ssr` option
 * under `Symbol.for('pyreon.ssr')`).
 *
 * These specs put FAKE entries into the registry and register that producer
 * themselves (no @pyreon/store import — that would be a core→fundamentals
 * layering violation). The store package's
 * own tests (`stream-transfer.ssr.test.ts`) cover the real store in both modes.
 *
 * Bisect anchor: removing the transfer writer call in render-page.ts makes
 * "writes the state of the request's stores" fail (the script is absent).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { _provideTransfer, _transferProducers, type TransferPart } from '@pyreon/reactivity/internal'
import { createRouter, RouterView } from '@pyreon/router'
import { _ssr, _ssrDeferred } from '@pyreon/runtime-server'
import { describe, expect, test, vi } from 'vitest'
import { renderPage } from '../render-page'
import { createTransferWriter } from '../transfer-script'

function makeRouter(routes: import('@pyreon/router').RouteRecord[], url: string) {
  return createRouter({ routes, mode: 'history', url })
}

const SSR = Symbol.for('pyreon.ssr')

/** The last write of a page that rendered whole. */
const WHOLE = { complete: true, loaderData: null }

/** The active request's store registry. */
function storeRegistry(): Map<string, unknown> {
  const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined })
    .__PYREON_REQUEST_REGISTRY__

  return resolve!('store')!
}

/**
 * Put one entry per store into the request's registry, as `@pyreon/store`
 * does, with the producer it registers when it loads (`'legacy'`: an older
 * store, which has no `ssr` key and registers none).
 */
function putStores(stores: Record<string, Record<string, unknown>>, ssr: boolean | 'legacy' = true): void {
  if (ssr === 'legacy') _transferProducers().delete('store')
  else _provideTransfer('store', () => storeRegistry() as Map<string, TransferPart>)
  for (const [id, state] of Object.entries(stores)) {
    storeRegistry().set(id, ssr === 'legacy' ? { state } : { state, [SSR]: ssr })
  }
}

/** A page whose render fills the request's stores with `stores`. */
function pageProviding(stores: Record<string, Record<string, unknown>>, ssr: boolean | 'legacy' = true): ComponentFn {
  return () => {
    putStores(stores, ssr)
    return h('main', { id: 'page' }, 'hi')
  }
}

/** Run the transfer scripts the way the browser would; the queue they build. */
function queueOf(scripts: string): Array<{ k: string; v: unknown }> {
  const self: Record<string, unknown> = {}
  for (const m of scripts.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) {
    if (!m[1]!.includes('__PYREON_TRANSFER__')) continue
    new Function('self', 'document', m[1]!)(self, { currentScript: null })
  }

  return (self.__PYREON_TRANSFER__ as Array<{ k: string; v: unknown }>) ?? []
}

describe('renderPage — the transfer script (server → browser state)', () => {
  test("writes the state of the request's stores", async () => {
    const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 7, label: 'server' } }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { cart: { count: 7, label: 'server' } } }])
  })

  test('is written ALONGSIDE the loader-data script', async () => {
    const router = makeRouter(
      [{ path: '/', component: pageProviding({ ui: { open: true } }), loader: async () => ({ greeting: 'hello' }) }],
      '/',
    )
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).toContain('window.__PYREON_LOADER_DATA__=')
    expect(result.loaderScript).toContain('__PYREON_TRANSFER__')
  })

  test('writes nothing when no producer is registered (an app without stores)', async () => {
    const router = makeRouter([{ path: '/', component: () => h('main', null, 'hi') }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).toBe('')
  })

  test('writes nothing when no store has a field to send', async () => {
    const router = makeRouter([{ path: '/', component: pageProviding({ empty: {} }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
  })

  test('carries the request CSP nonce', async () => {
    const router = makeRouter([{ path: '/', component: pageProviding({ a: { b: 1 } }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/', { locals: { cspNonce: 'abc' } })
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).toMatch(/^<script nonce="abc">\(self\.__PYREON_TRANSFER__=/)
  })

  test('a store whose state cannot be read is reported and left out; the page still renders', async () => {
    const errors: unknown[] = []
    const original = console.error
    console.error = (...args: unknown[]) => void errors.push(args)
    try {
      const Page: ComponentFn = () => {
        storeRegistry().set('broken', {
          get state(): Record<string, unknown> {
            throw new Error('boom')
          },
          [SSR]: true,
        })
        putStores({ ok: { yes: 1 } })
        return h('main', null, 'hi')
      }
      const router = makeRouter([{ path: '/', component: Page }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.appHtml).toContain('hi')
      expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { ok: { yes: 1 } } }])
      expect(errors.length).toBe(1)
      expect(String((errors[0] as unknown[])[0])).toContain('Store "broken"')
    } finally {
      console.error = original
    }
  })

  test('JSX is `null`, plain data is sent whatever its keys are', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const parsed = JSON.parse('{"type":"b","props":{},"children":["x"],"key":null}')
      const Page: ComponentFn = () => {
        const rows = [{ name: 'a', icon: h('i', null) }, { name: 'z', icon: null, tree: parsed }]
        putStores({ ui: { icon: h('b', null, 'x'), rows, parsed, n: 1 } })
        return h('main', null, 'hi')
      }
      const router = makeRouter([{ path: '/', component: Page }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      const rows = [{ name: 'a', icon: null }, { name: 'z', icon: null, tree: parsed }]
      expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { ui: { icon: null, rows, parsed, n: 1 } } }])
      expect(warn.mock.calls.map((c) => String(c[0]).split(' Keep ')[0])).toEqual([
        '[Pyreon] Store "ui": "icon" is JSX, which JSON cannot carry, so the browser gets `null` there.',
        '[Pyreon] Store "ui": "rows[0].icon" (and possibly other places) is JSX, which JSON cannot carry, so the browser gets `null` there.',
      ])
    } finally {
      warn.mockRestore()
    }
  })

  test.each([
    ['from h()', h('b', null, '1')],
    ['compiled for the server', _ssr(['<b>1</b>'])],
    ['behind a `toJSON`', { toJSON: () => ({ svg: h('b', null, '1') }) }],
  ])('a field with JSX is left out while it holds the value of its setup, and sent once it was written: %s', async (_name, icon) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const gone = JSON.parse(JSON.stringify({ icon }, (_key, v) => (v?.type === 'b' ? null : v))).icon
      const setup = { rows: [{ name: 'a', icon }], badge: icon, n: 1 }
      const state: Record<string, unknown> = { ...setup }
      const written: unknown[] = []
      const Page: ComponentFn = () => {
        storeRegistry().set('ui', { state, [SSR]: true, _initial: () => setup })
        const write = createTransferWriter('')
        const next = () => written.push(queueOf(write(WHOLE)).map((entry) => (entry.v as { ui: unknown }).ui))
        next()
        next()
        // The same content in a new array: it was written, so the setup no longer answers for it.
        state.rows = [...setup.rows]
        next()
        state.rows = [{ name: 'b', icon }]
        next()
        // Back to the setup's value: the browser holds the last one sent, not the setup's.
        state.rows = setup.rows
        next()

        return h('main', null, 'hi')
      }
      await renderPage(() => h(RouterView, null), makeRouter([{ path: '/', component: Page }], '/') as never, '/')
      const rows = (name: string) => [{ rows: [{ name, icon: gone }] }]
      expect(written).toEqual([[{ n: 1 }], [], rows('a'), rows('b'), rows('a')])
      const left = (field: string) =>
        `"${field}" was left out of the page and the browser keeps the value the store's own setup gives it.`
      const said = warn.mock.calls.map((c) => String(c[0]).split(' Keep ')[0]!.split('cannot carry, so ')[1])
      expect(said.slice(0, 2)).toEqual([left('rows'), left('badge')])
      expect(said.slice(2)).toEqual(['the browser gets `null` there.', 'the browser gets `null` there.'])
    } finally {
      warn.mockRestore()
    }
  })

  test('JSX compiled for the server is treated the same', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // What `<b>1</b>` and `<b><Icon /></b>` compile to.
      const html = _ssr(['<b>1</b>'])
      const deferred = _ssrDeferred(() => _ssr(['<b>', '</b>'], 'x') as never)
      const Page = pageProviding({ ui: { icon: html, same: html, late: deferred, rows: [{ name: 'a', icon: html, late: deferred }] } })
      const router = makeRouter([{ path: '/', component: Page }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(queueOf(result.loaderScript)).toEqual([
        { k: 'store', v: { ui: { icon: null, same: null, late: null, rows: [{ name: 'a', icon: null, late: null }] } } },
      ])
      expect(warn.mock.calls.map((c) => String(c[0]).slice(0, 40))).toEqual([
        '[Pyreon] Store "ui": "icon" is JSX, whic',
        '[Pyreon] Store "ui": "same" is JSX, whic',
        '[Pyreon] Store "ui": "late" is JSX, whic',
        '[Pyreon] Store "ui": "rows[0].icon" (and',
      ])
    } finally {
      warn.mockRestore()
    }
  })

  test('what the JSX itself holds does not matter: a BigInt child or a cycle in its props', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const model: Record<string, unknown> = {}
      model.self = model
      const rows = [{ n: 1, icon: h('b', null, 5n as never) }, { n: 2, icon: h('b', { model } as never) }]
      // Outside JSX they are still not JSON: that store is reported and left out.
      const Page = pageProviding({ ui: { rows }, big: { n: 5n, tree: { children: [] } } })
      const router = makeRouter([{ path: '/', component: Page }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { ui: { rows: [{ n: 1, icon: null }, { n: 2, icon: null }] } } }])
      expect(error.mock.calls.map((c) => String(c[0]).slice(0, 41))).toEqual(['[Pyreon] Store "big" holds state that is '])
    } finally {
      warn.mockRestore()
      error.mockRestore()
    }
  })

  test('a field with JSX inside is written once, and again only when its data changed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const rows = [{ name: 'a', icon: h('b', null, '1') }]
      const written: unknown[] = []
      const Page: ComponentFn = () => {
        putStores({ ui: { rows } })
        const write = createTransferWriter('')
        written.push(queueOf(write(WHOLE)), queueOf(write(WHOLE)))
        rows[0]!.name = 'b'
        written.push(queueOf(write(WHOLE)))

        return h('main', null, 'hi')
      }
      const router = makeRouter([{ path: '/', component: Page }], '/')
      await renderPage(() => h(RouterView, null), router as never, '/')
      const entry = (name: string) => [{ k: 'store', v: { ui: { rows: [{ name, icon: null }] } } }]
      expect(written).toEqual([entry('a'), [], entry('b')])
    } finally {
      warn.mockRestore()
    }
  })

  test('an `ssr: false` store is never written', async () => {
    const Page: ComponentFn = () => {
      putStores({ session: { token: 's3cret' } }, false)
      putStores({ cart: { count: 1 } })
      return h('main', null, 'hi')
    }
    const router = makeRouter([{ path: '/', component: Page }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { cart: { count: 1 } } }])
    expect(result.loaderScript).not.toContain('s3cret')
  })

  test('nothing is written for a chain a guard refused', async () => {
    const router = makeRouter(
      [{ path: '/', component: pageProviding({ a: { b: 1 } }), beforeEnter: () => {
        putStores({ fromGuard: { x: 1 } })
        return false
      } }],
      '/',
    )
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
  })
})

describe('mixed versions: an @pyreon/store from before the transfer channel', () => {
  const g = globalThis as { __PYREON_DEHYDRATE_STORES__?: unknown }

  /** Act as an old store: the bridge it registers; its registry entries carry no `ssr` key. */
  function withOldStore<T>(state: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
    const previous = g.__PYREON_DEHYDRATE_STORES__
    g.__PYREON_DEHYDRATE_STORES__ = () => state
    return run().finally(() => {
      g.__PYREON_DEHYDRATE_STORES__ = previous
    })
  }

  test('its state is written the old way, which its client reads', async () => {
    await withOldStore({ cart: { count: 4 } }, async () => {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toContain('window.__PYREON_STORE_STATE__={"cart":{"count":4}}')
      expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
    })
  })

  test('nothing is written the old way when the stores follow the contract (the current store)', async () => {
    await withOldStore({ cart: { count: 4 } }, async () => {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }) }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).not.toContain('__PYREON_STORE_STATE__')
      expect(result.loaderScript).toContain('__PYREON_TRANSFER__')
    })
  })

  test('an old snapshot that is not JSON-serializable is left out, with one error saying so', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await withOldStore({ cart: { count: 4n } }, async () => {
        const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
        const result = await renderPage(() => h(RouterView, null), router as never, '/')
        if (result.kind !== 'html') throw new Error('expected html')
        expect(result.loaderScript).toBe('')
      })
      expect(error).toHaveBeenCalledTimes(1)
      expect(String(error.mock.calls[0]?.[0])).toContain('The "store" state was left out of the page: it is not JSON-serializable.')
    } finally {
      error.mockRestore()
    }
  })

  test('old-style entries without the old bridge write nothing', async () => {
    const previous = g.__PYREON_DEHYDRATE_STORES__
    g.__PYREON_DEHYDRATE_STORES__ = undefined
    try {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toBe('')
    } finally {
      g.__PYREON_DEHYDRATE_STORES__ = previous
    }
  })

  test('an empty old snapshot, or a request without stores, writes nothing', async () => {
    await withOldStore({}, async () => {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toBe('')
    })
    await withOldStore({ cart: { count: 4 } }, async () => {
      const router = makeRouter([{ path: '/', component: () => h('main', null, 'hi') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toBe('')
    })
  })
})
