/**
 * A Suspense boundary that resolves after the shell rendered its children with
 * the request's context stack as it was at THAT moment — every ancestor had
 * already trimmed its `provide()` frames — so a late child read every context
 * at its default: no router, no head (#5011: a `useHead()` in a late boundary
 * registered nowhere), no theme, no locale. String mode and the client both
 * see the providers. The boundary now resolves on a copy of the stack taken
 * when it was created.
 */
import { type ComponentFn, createContext, h, pushContext, Suspense, useContext, type VNode } from '@pyreon/core'
import { renderToStream } from '../index'

const Ctx = createContext<string>('default')

async function readAll(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('renderToStream — a late Suspense boundary sees its ancestors’ providers', () => {
  it('reads the provided value, not the default', async () => {
    function Reader() {
      return h('b', null, useContext(Ctx))
    }
    const Late = (async () => {
      await sleep(5)
      return h(Reader, null)
    }) as unknown as ComponentFn
    function Provider(): VNode {
      pushContext(new Map([[Ctx.id, 'provided']]))
      return h('div', null, h(Reader, null), h(Suspense, { fallback: 'fb' }, h(Late, null)))
    }
    const html = await readAll(renderToStream(h(Provider as ComponentFn, null)))
    expect(html).toContain('<div><b>provided</b>')
    expect(html).toContain('<template id="pyreon-t-0"><!--$pas--><b>provided</b>')
  })

  it('concurrent boundaries under different providers each read their own', async () => {
    function Reader() {
      return h('b', null, useContext(Ctx))
    }
    const lateAfter = (ms: number) =>
      (async () => {
        await sleep(ms)
        return h(Reader, null)
      }) as unknown as ComponentFn
    function Scope(props: { value: string; ms: number }): VNode {
      pushContext(new Map([[Ctx.id, props.value]]))
      return h(Suspense, { fallback: 'fb' }, h(lateAfter(props.ms), null))
    }
    const html = await readAll(
      renderToStream(h('div', null, h(Scope as ComponentFn, { value: 'A', ms: 10 }), h(Scope as ComponentFn, { value: 'B', ms: 2 }))),
    )
    expect(html).toMatch(/<template id="pyreon-t-0">[^]*?<b>A<\/b>/)
    expect(html).toMatch(/<template id="pyreon-t-1">[^]*?<b>B<\/b>/)
  })

  it('a render nested in a late boundary holds the request through the fork and finishes', async () => {
    const { renderToString } = await import('../index')
    const Late = (async () => {
      await sleep(1)
      // A string render inside the boundary: it takes and releases a hold on
      // the active request, which is the boundary's fork.
      const inner = await renderToString(h('i', null, useContext(Ctx)))
      return h('b', { 'data-inner': inner }, 'late')
    }) as unknown as ComponentFn
    function Provider(): VNode {
      pushContext(new Map([[Ctx.id, 'provided']]))
      return h('div', null, h(Suspense, { fallback: 'fb' }, h(Late, null)))
    }
    const html = await readAll(renderToStream(h(Provider as ComponentFn, null)))
    expect(html).toContain('data-inner="&lt;i&gt;provided&lt;/i&gt;"')
    expect(html).toContain('__NS("pyreon-s-0","pyreon-t-0")')
  })
})

