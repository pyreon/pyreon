import { h, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { renderToStream } from '../index'

async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    out += value
  }
  return out
}

async function Slow(): Promise<ReturnType<typeof h>> {
  await new Promise<void>((r) => setTimeout(r, 5))
  return h('p', null, 'done')
}

const tree = () =>
  h(Suspense, {
    fallback: h('p', null, 'loading'),
    children: h(Slow as unknown as ComponentFn, null),
  })

// Streaming emitted its inline scripts with no nonce, so a strict
// `script-src 'nonce-…'` policy blocked the Suspense swap and the page never
// showed the resolved content — pushing apps onto 'unsafe-inline'.
describe('renderToStream — CSP nonce', () => {
  it('puts the nonce on every inline script it emits', async () => {
    const html = await collect(renderToStream(tree(), { nonce: 'abc123' }))
    const scripts = html.match(/<script[^>]*>/g) ?? []
    expect(scripts.length).toBeGreaterThanOrEqual(2) // swap helper + swap call
    for (const tag of scripts) expect(tag).toContain('nonce="abc123"')
  })

  it('sanitizes the nonce so it cannot break out of the attribute', async () => {
    const html = await collect(renderToStream(tree(), { nonce: 'x" onload="evil' }))
    expect(html).not.toContain('onload="evil"')
  })

  it('emits no nonce attribute without one (byte-identical to before)', async () => {
    const html = await collect(renderToStream(tree()))
    expect(html).not.toContain('nonce=')
  })
})

// The helper is the one script a streamed page can carry for itself: it goes out
// before the first thing that needs it, and not on a page where nothing does.
describe('renderToStream — the script that places late parts', () => {
  const styles = globalThis as { __PYREON_STYLER_FLUSH__?: () => readonly [variables: string, rules: string] }
  const page = (child: VNodeChild) => h('main', null, h('h1', null, 'title'), child)

  afterEach(() => {
    delete styles.__PYREON_STYLER_FLUSH__
  })

  it('is not on a page without a boundary', async () => {
    const html = await collect(renderToStream(page(h(Slow as unknown as ComponentFn, null)), { nonce: 'abc123' }))

    expect(html).toBe('<main><h1>title</h1><!--$pas--><p>done</p><!--$pae--></main>')
  })

  it('is not on a page whose only boundary is inside a closed element', async () => {
    const html = await collect(renderToStream(page(h('noscript', null, tree())), { nonce: 'abc123' }))

    expect(html).toBe('<main><h1>title</h1><noscript><!--$--><!--$pas--><p>done</p><!--$pae--><!--/$--></noscript></main>')
  })

  it('is there once, with the nonce, when a page without a boundary has styles for the head', async () => {
    const rules = ['.one{color:red}']
    styles.__PYREON_STYLER_FLUSH__ = () => ['', rules.shift() ?? '']
    const html = await collect(renderToStream(page('text'), { nonce: 'abc123' }))
    const scripts = html.match(/<script[^>]*>/g) ?? []

    expect(scripts).toEqual(['<script nonce="abc123">'])
    expect(html).toContain('function __NS(')
  })

  it('is there once for two boundaries', async () => {
    const html = await collect(renderToStream(h('div', null, tree(), tree()), { nonce: 'abc123' }))

    expect(html.split('function __NS(')).toHaveLength(2)
    expect(html.match(/<script nonce="abc123">/g)).toHaveLength(3)
    expect(html.match(/<script/g)).toHaveLength(3)
  })
})
