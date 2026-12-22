// @vitest-environment node
/**
 * #5137: the streamed page writes the transfer channel too. Before, the
 * stream branch built its scripts from the loader data only, so the state of
 * a request's stores never reached a streamed page.
 *
 * The stream writes it wherever `renderToStream` lets it write a script
 * (`interleave`): after the shell, after each Suspense swap, at the end; each
 * time only the fields that changed, with the CSP nonce, and each script
 * removes itself (it lands inside the app container). FAKE registry entries
 * here (the writer's structural contract); `@pyreon/store`'s
 * `stream-transfer.ssr.test.ts` runs the real store.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App: ComponentFn = () => h(RouterView, null)
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const SSR = Symbol.for('pyreon.ssr')

/**
 * Put an entry that follows the writer's contract (what `@pyreon/store` puts
 * there: a `state` snapshot and its `ssr` option under `Symbol.for('pyreon.ssr')`)
 * into the active request's store registry.
 */
function storeEntry(id: string, state: Record<string, unknown>, ssr = true): void {
  const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined })
    .__PYREON_REQUEST_REGISTRY__
  resolve!('store')!.set(id, {
    get state() {
      return { ...state }
    },
    [SSR]: ssr,
  })
}

function scriptsWith(html: string, needle: string): string[] {
  return [...html.matchAll(/<script[^>]*>[\s\S]*?<\/script>/g)].map((m) => m[0]).filter((s) => s.includes(needle))
}

describe('stream mode writes the transfer channel (#5137)', () => {
  it('after the shell, after a late swap with only the change, and never again when nothing changed', async () => {
    async function Late(props: { state: { n: number } }) {
      await tick(10)
      props.state.n = 2
      return h('p', null, 'late')
    }
    const Page: ComponentFn = () => {
      const state = { n: 1, kept: 'x' }
      storeEntry('counter', state)
      return h('div', null, h('p', null, 'shell'), h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, { state })))
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    const scripts = scriptsWith(html, '__PYREON_TRANSFER__')
    expect(scripts.length).toBe(2)
    expect(scripts[0]).toContain('{"k":"store","v":{"counter":{"n":1,"kept":"x"}}}')
    // Only the field that changed.
    expect(scripts[1]).toContain('{"k":"store","v":{"counter":{"n":2}}}')
    // The second write comes after the boundary's markup.
    expect(html.indexOf(scripts[1]!)).toBeGreaterThan(html.indexOf('late'))
    // Inside the app container, so each removes itself before hydration.
    for (const s of scripts) expect(s).toContain('document.currentScript')
  })

  it('a field that becomes undefined is written as its path in u, once (JSON has no undefined)', async () => {
    async function Late(props: { state: { user: string | undefined } }) {
      await tick(10)
      props.state.user = undefined
      return h('p', null, 'late')
    }
    async function Later(props: { state: { user: string | undefined } }) {
      await tick(20)
      return h('p', null, 'later')
    }
    const Page: ComponentFn = () => {
      const state: { user: string | undefined; gone: undefined } = { user: 'Ada', gone: undefined }
      storeEntry('auth', state)
      return h(
        'div',
        null,
        h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, { state })),
        h(Suspense, { fallback: 'wait' }, h(Later as unknown as ComponentFn, { state })),
      )
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    const scripts = scriptsWith(html, '__PYREON_TRANSFER__')
    expect(scripts.length).toBe(2)
    expect(scripts[0]).toContain('{"k":"store","v":{"auth":{"user":"Ada"}},"u":[["auth","gone"]]}')
    expect(scripts[1]).toContain('{"k":"store","v":{"auth":{}},"u":[["auth","user"]]}')
  })

  it('every transfer script carries the request nonce', async () => {
    const Page: ComponentFn = () => {
      storeEntry('counter', { n: 1 })
      return h('p', null, 'x')
    }
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: Page }],
      mode: 'stream',
      template: TEMPLATE,
      clientEntry: false,
      middleware: [(ctx) => void (ctx.locals.cspNonce = 'r4nd')],
    })
    const html = await (await handler(new Request('http://x/'))).text()
    const scripts = scriptsWith(html, '__PYREON_TRANSFER__')
    expect(scripts.length).toBe(1)
    expect(scripts[0]).toMatch(/^<script nonce="r4nd">/)
  })

  it('a page with no store, or only `ssr: false` ones, streams no transfer script', async () => {
    const handler = createHandler({
      App,
      routes: [
        {
          path: '/',
          component: () => {
            storeEntry('session', { token: 's3cret' }, false)
            return h('p', null, 'plain')
          },
        },
      ],
      mode: 'stream',
      template: TEMPLATE,
      clientEntry: false,
    })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(html).not.toContain('__PYREON_TRANSFER__')
    expect(html).not.toContain('s3cret')
  })

  it('nothing is streamed for a chain a guard refused', async () => {
    const Page: ComponentFn = () => {
      storeEntry('counter', { n: 1 })
      return h('p', null, 'x')
    }
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: Page, beforeEnter: () => {
        storeEntry('guard', { leaked: true })
        return false
      } }],
      mode: 'stream',
      template: TEMPLATE,
      clientEntry: false,
    })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(html).not.toContain('__PYREON_TRANSFER__')
  })

  it('a store that cannot be serialized is reported and left out; the others are written', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const Page: ComponentFn = () => {
        storeEntry('bad', { n: 1n })
        storeEntry('good', { n: 1 })
        return h('p', null, 'x')
      }
      const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
      const html = await (await handler(new Request('http://x/'))).text()
      expect(html).toContain('{"k":"store","v":{"good":{"n":1}}}')
      expect(html).not.toContain('"bad"')
      expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] Store "bad" holds state that is not JSON-serializable')
    } finally {
      error.mockRestore()
    }
  })

  it('a value that could not be written is not recorded as sent: the next write offers it again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      // Serializes for the diff, then throws in the page serializer: once.
      let calls = 0
      const flaky = {
        toJSON: () => {
          calls++
          if (calls === 2) throw new Error('flaky')
          return 'ok'
        },
      }
      async function Late() {
        await tick(10)
        return h('p', null, 'late')
      }
      const Page: ComponentFn = () => {
        storeEntry('flaky', { v: flaky })
        return h('div', null, h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null)))
      }
      const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
      const html = await (await handler(new Request('http://x/'))).text()
      const scripts = scriptsWith(html, '__PYREON_TRANSFER__')
      expect(scripts.length).toBe(1)
      expect(scripts[0]).toContain('{"k":"store","v":{"flaky":{"v":"ok"}}}')
      expect(html.indexOf(scripts[0]!)).toBeGreaterThan(html.indexOf('late'))
      expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] The "store" state was left out of the page: it is not JSON-serializable')
    } finally {
      error.mockRestore()
    }
  })
})
