// @vitest-environment node
/**
 * #5137: the streamed page writes the transfer channel too. Before, the
 * stream branch built its scripts from the loader data only, so state a
 * request's producers held (`@pyreon/store`) never reached a streamed page.
 *
 * The stream writes it wherever `renderToStream` lets it write a script
 * (`interleave`): after the shell, after each Suspense swap, at the end; each
 * time only what a producer reports as changed, with the CSP nonce, and each
 * script removes itself (it lands inside the app container). FAKE producers
 * here; `@pyreon/store`'s `stream-transfer.ssr.test.ts` runs the real store.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import type { TransferProducer } from '@pyreon/reactivity/internal'
import { _provideTransfer } from '@pyreon/reactivity/internal'
import { RouterView } from '@pyreon/router'
import { describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App: ComponentFn = () => h(RouterView, null)
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** A producer over `state` that reports it only when it changed since its last report. */
function changesOf(state: { n: number }): TransferProducer {
  let last: number | undefined
  let pending: number | undefined
  return {
    collect: () => {
      if (state.n === last) return undefined
      pending = state.n
      return { n: state.n }
    },
    sent: () => {
      last = pending
    },
  }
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
      const state = { n: 1 }
      _provideTransfer('counter', () => changesOf(state))
      return h('div', null, h('p', null, 'shell'), h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, { state })))
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    const scripts = scriptsWith(html, '__PYREON_TRANSFER__')
    expect(scripts.length).toBe(2)
    expect(scripts[0]).toContain('{"k":"counter","v":{"n":1}}')
    expect(scripts[1]).toContain('{"k":"counter","v":{"n":2}}')
    // The second write comes after the boundary's markup.
    expect(html.indexOf(scripts[1]!)).toBeGreaterThan(html.indexOf('late'))
    // Inside the app container, so each removes itself before hydration.
    for (const s of scripts) expect(s).toContain('document.currentScript')
  })

  it('every transfer script carries the request nonce', async () => {
    const Page: ComponentFn = () => {
      _provideTransfer('counter', () => changesOf({ n: 1 }))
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

  it('a page with no producer streams no transfer script', async () => {
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: () => h('p', null, 'plain') }],
      mode: 'stream',
      template: TEMPLATE,
      clientEntry: false,
    })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(html).not.toContain('__PYREON_TRANSFER__')
  })

  it('nothing is streamed for a chain a guard refused', async () => {
    const Page: ComponentFn = () => {
      _provideTransfer('counter', () => changesOf({ n: 1 }))
      return h('p', null, 'x')
    }
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: Page, beforeEnter: () => {
        _provideTransfer('guard', () => ({ collect: () => ({ leaked: true }) }))
        return false
      } }],
      mode: 'stream',
      template: TEMPLATE,
      clientEntry: false,
    })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(html).not.toContain('__PYREON_TRANSFER__')
  })

  it('a value the writer cannot serialize is left out and never counted as sent; the others are written', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const badSent = vi.fn()
      const goodSent = vi.fn()
      const Page: ComponentFn = () => {
        _provideTransfer('bad', () => ({ collect: () => ({ n: 1n }), sent: badSent }))
        _provideTransfer('good', () => ({ collect: () => ({ n: 1 }), sent: goodSent }))
        return h('p', null, 'x')
      }
      const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
      const html = await (await handler(new Request('http://x/'))).text()
      expect(html).toContain('{"k":"good","v":{"n":1}}')
      expect(html).not.toContain('"bad"')
      expect(goodSent).toHaveBeenCalled()
      expect(badSent).not.toHaveBeenCalled()
      expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] The "bad" state is not JSON-serializable')
    } finally {
      error.mockRestore()
    }
  })
})

