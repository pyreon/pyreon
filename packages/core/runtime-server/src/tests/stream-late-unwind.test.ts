/**
 * #5185 review: what a throw leaves behind in a stream.
 *  - A throw from a JSX expression inside elements that already went out
 *    closes them, the accessor ranges, a `<For>` and a compiled template's
 *    statics, so the markup stays balanced (a released boundary's range can
 *    then be swapped; the shell around a component left out stays parseable).
 *  - The late swap inside `<svg>`/`<math>` waits for HTML content, and that
 *    queue belongs to its stream: nothing of it reaches the next request.
 *  - An async template hole that is never reached (a part before it threw)
 *    is not an unhandled rejection.
 * The real-Chromium half (byte equality with string mode, hydration) is
 * runtime-dom's `hydrate-error-boundary-late-swap.browser.test.tsx`.
 */
import { ErrorBoundary, h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import { _ssr, _ssrDeferred, _ssrNode, renderToStream } from '../index'

/** What the router's `redirect()` and `notFound()` throw, as far as this package sees it (it cannot import the router). */
const flowControl = (message: string): Error => {
  const err = new Error(message)
  _markFlowControl(err)

  return err
}

async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let html = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return html
    html += value
  }
}

const boom = (): never => {
  throw new Error('boom')
}

const Wait = (async () => {
  await new Promise((r) => setTimeout(r, 1))
  return h('i', null, 'w')
}) as unknown as ComponentFn

const fallback = (err: unknown): VNodeChild => h('p', null, `fallback: ${(err as Error).message}`)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a throw inside elements that went out closes them', () => {
  it('in the shell (a component left out): elements and the accessor range are closed before the marker', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken: ComponentFn = () => h('div', null, h('span', null, 'a', () => boom()))
    const html = await collect(renderToStream(h('main', null, h(Wait, null), h(Broken, null), h('p', null, 'next')) as never))
    expect(html).toBe('<main><!--$pas--><i>w</i><!--$pae--><div><span>a<!--$--><!--/$--></span></div><!--pyreon-error--><p>next</p></main>')
  })

  it('a <For> whose row throws writes its closing marker', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { For } = await import('@pyreon/core')
    const List: ComponentFn = () =>
      h(
        'ul',
        null,
        h(For, { each: () => [1, 2], by: (n: number) => n, children: (n: number) => h('li', null, () => (n === 2 ? boom() : 'one')) }),
      )
    const html = await collect(renderToStream(h('main', null, h(Wait, null), h(List, null)) as never))
    expect(html).toContain('<ul><!--pyreon-for--><li>one</li><li></li><!--/pyreon-for:1 2--><!--pyreon-error--></ul>')
  })

  it("a compiled template's statics before a failing hole are closed", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Page: ComponentFn = () =>
      _ssrDeferred(() =>
        _ssr(['<div class="a>b"><ul><li><img src="x"><b title="t">', '</b></li></ul></div>'], _ssrNode(() => boom())),
      ) as unknown as VNodeChild
    const html = await collect(renderToStream(h('main', null, h(Wait, null), h(Page, null)) as never))
    expect(html).toBe(
      '<main><!--$pas--><i>w</i><!--$pae--><div class="a>b"><ul><li><img src="x"><b title="t"><!--$--><!--/$--></b></li></ul></div><!--pyreon-error--></main>',
    )
  })

  it('the statics scanner skips what they closed themselves: comments (either end), ranges, closed elements, self-closing and void tags', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = '<!--<p>--!><div class="a>b"><!--$--><!--/$--><i>x</i><svg><path d="m"/></svg><p><!--$--><br><b title="t">'
    const Page: ComponentFn = () =>
      _ssrDeferred(() => _ssr([before, '</b><!--/$--></p></div>'], _ssrNode(() => boom()))) as unknown as VNodeChild
    const html = await collect(renderToStream(h('main', null, h(Wait, null), h(Page, null)) as never))
    expect(html).toBe(`<main><!--$pas--><i>w</i><!--$pae-->${before}<!--$--><!--/$--></b><!--/$--></p></div><!--pyreon-error--></main>`)
  })
})

describe('what a released boundary takes', () => {
  it('only its first late failure: the fallback is for that one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fails =
      (message: string): ComponentFn =>
      () => {
        throw new Error(message)
      }
    const html = await collect(
      renderToStream(h('main', null, h(ErrorBoundary, { fallback }, h(Wait, null), h(fails('first'), null), h(fails('second'), null))) as never),
    )
    expect(html).toContain('<!--pyreon-error--><!--pyreon-error--><!--/$--><!--pyreon-l:')
    expect(html).toContain('fallback: first')
    expect(html).not.toContain('fallback: second')
  })

  it('a redirect() that reaches the boundary itself is passed on, not swapped', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = flowControl('redirect')
    const seen: unknown[] = []
    // A throw from the boundary's own child expression (not a component), after
    // the release: it reaches the boundary, which does not take a redirect.
    const html = await collect(
      renderToStream(
        h(
          'main',
          null,
          h(ErrorBoundary, { fallback }, h(Wait, null), () => {
            throw r
          }),
        ) as never,
        { onFlowControl: (thrown) => void seen.push(thrown) },
      ),
    )
    expect(seen).toEqual([r])
    expect(html).not.toContain('pyreon-l:')
    expect(html).not.toContain('fallback')
  })
})

describe('the late swap inside <svg>/<math>', () => {
  const svgPage = (): VNodeChild =>
    h(
      'main',
      null,
      h(
        'svg',
        null,
        h(ErrorBoundary, { fallback: () => h('text', null, 'fb') }, h(Wait, null), h('g', null, () => boom())),
      ),
      h('p', null, 'after'),
    )

  it('is written right after the foreign root closes, in HTML content', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = await collect(renderToStream(svgPage() as never))
    expect(html).toMatch(/<!--\/\$--><!--pyreon-l:0--><\/svg><template><svg><!--\$-->.*<text>fb<\/text><!--\/\$--><\/svg><\/template><script>\(function\(i,k,s\)\{.*\}\)\(0,1,document\.currentScript\)<\/script><p>after/)
    expect(html.endsWith('</script><p>after</p></main>')).toBe(true)
  })

  it('belongs to its stream: the next request, and one running beside it, get none of it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const plain = () => h('main', null, h(Wait, null), h('svg', null, h('g', null)), h('p', null, 'plain'))
    const [late, beside] = await Promise.all([collect(renderToStream(svgPage() as never)), collect(renderToStream(plain() as never))])
    expect(late).toContain('<script>')
    expect(beside).not.toContain('<script>')
    const next = await collect(renderToStream(plain() as never))
    expect(next).toBe(beside)
  })
})

describe('an async template hole that is never reached', () => {
  it('is not an unhandled rejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => void unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      const later = Promise.reject(new Error('later'))
      const Page: ComponentFn = () =>
        _ssrDeferred(() => _ssr(['<div>', '', '</div>'], _ssrNode(() => boom()), later)) as unknown as VNodeChild
      const html = await collect(renderToStream(h(ErrorBoundary, { fallback }, h(Page, null)) as never))
      expect(html).toContain('fallback: boom')
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
    expect(unhandled).toEqual([])
  })
})

describe('how the fallback travels', () => {
  const lateWith = (raw: string): VNodeChild =>
    h(
      'main',
      null,
      h(ErrorBoundary, { fallback: () => h('div', { dangerouslySetInnerHTML: { __html: raw } }) }, h(Wait, null), h('section', null, () => boom())),
    )

  it('as markup in the <template>: the parser builds it, no HTML string reaches a DOM sink', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = await collect(renderToStream(lateWith('<b>a</b>') as never))
    expect(html).toContain('<template><!--$--><!--pyreon-eb:Error:boom--><div><b>a</b></div><!--/$--></template><script>')
    expect(html).toMatch(/\}\)\(0,0,document\.currentScript\)<\/script><\/main>$/)
  })

  // Every spelling the tokenizer takes as that end tag would end the <template>
  // early. In content it means nothing (string mode's parser drops it), so it gets
  // a name that means nothing in a <template> either.
  for (const end of ['</template>', '</template >', '</template/>', '</TEMPLATE\n>', '</Template\t/>']) {
    it(`as markup too when raw HTML holds ${JSON.stringify(end)}`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const html = await collect(renderToStream(lateWith(`<b>a</b>${end}<i>x</i>`) as never))
      const harmless = end.replace(/template/i, 'template-')
      expect(html).toContain(`<template><!--$--><!--pyreon-eb:Error:boom--><div><b>a</b>${harmless}<i>x</i></div><!--/$--></template><script>`)
      expect(html).toMatch(/\}\)\(0,0,document\.currentScript\)<\/script><\/main>$/)
    })
  }
})
