/**
 * A `<Suspense>` that a compiled page gets through an expression, such as the `{props.children}` of a layout (#5556),
 * streams like one that is written there: the page goes out with the fallback, and the content follows.
 */
import { createContext, ErrorBoundary, h, provide, Suspense, useContext } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToString } from '../index'
import { backends, chunks, elementsOf, pageOf, read } from './stream-page'

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const asPart = (part: () => Promise<VNodeChild>): ComponentFn => part as unknown as ComponentFn

const Never = asPart(() => new Promise(() => {}))

const Fails = asPart(async () => {
  await sleep(1)
  throw new Error('no data')
})

const FailsAtOnce: ComponentFn = () => {
  throw new Error('no data')
}

/** A part that waits until `open` is called. */
function gate(content: () => VNodeChild): { Part: ComponentFn; open: () => void } {
  const wait = Promise.withResolvers<void>()

  return {
    Part: asPart(async () => {
      await wait.promise

      return content()
    }),
    open: () => wait.resolve(),
  }
}

const boundary = (Part: ComponentFn, name = ''): VNodeChild => h(Suspense, { fallback: h('i', null, `loading${name}`) }, h(Part, null))

/** What a reader sees without the scripts: comments, scripts and styles left out. */
const seen = (html: string): string =>
  html.replace(/<!--(?!pyreon-error)[^>]*-->|<script[^]*?<\/script>|<style[^]*?<\/style>/g, '').replace(/<template id="pyreon-s-\d+"><\/template>/g, '')

/** The document when every late part is in its place, as the script puts it there. */
function inPlace(html: string): string {
  let page = html.replace(/<script[^]*?<\/script>|<style[^]*?<\/style>/g, '')
  for (let late = /<template id="pyreon-t-(\d+)">/.exec(page); late !== null; late = /<template id="pyreon-t-(\d+)">/.exec(page)) {
    const from = late.index
    let depth = 0
    let end = from
    for (const tag of page.slice(from).matchAll(/<(\/?)template[^>]*>/g)) {
      depth += tag[1] === '/' ? -1 : 1
      end = from + tag.index + tag[0].length
      if (depth === 0) break
    }
    const content = page.slice(from + late[0].length, end - '</template>'.length)
    page = page.slice(0, from) + page.slice(end)
    const mark = `<template id="pyreon-s-${late[1]}"></template>`
    const at = page.indexOf(mark)
    if (at < 0) continue
    let open = 0
    let close = at
    for (const comment of page.slice(at).matchAll(/<!--(\/?)\$-->/g)) {
      if (comment[1] === '/') open--
      else open++
      close = at + comment.index
      if (open < 0) break
    }
    page = page.slice(0, at) + content + page.slice(close)
  }

  return page
}

/** The same without comments. */
const settled = (html: string): string => inPlace(html).replace(/<!--[^>]*-->/g, '')

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => void vi.restoreAllMocks())

const SHAPES: [string, string][] = [
  ['the children of a layout', '<main><h1>top</h1><section>{props.children}</section></main>'],
  ['another prop', '<main><h1>top</h1><section>{props.sidebar}</section></main>'],
  ['a call', '<main><h1>top</h1><section>{props.render()}</section></main>'],
  ['an accessor', '<main><h1>top</h1><section>{() => props.render()}</section></main>'],
  ['text around it', '<main><h1>top</h1><section>{props.none}{props.children}{props.none}</section></main>'],
  ['a component beside it', '<main><Title /><section>{props.children}</section></main>'],
  ['a row of a list', '<main><h1>top</h1>{[1].map(() => <section>{props.children}</section>)}</main>'],
  ['a layout in a layout', '<main><h1>top</h1><Inner>{props.children}</Inner></main>'],
]

describe.each(backends)('a <Suspense> in an expression (%s)', (_, compile) => {
  const layout = (jsx: string): ComponentFn<Record<string, unknown>> =>
    pageOf(
      `const Title = () => <h1>top</h1>
      const Inner = (props) => <section>{props.children}</section>
      export const Page = (props) => ${jsx}`,
      compile,
    )
  const page = (jsx: string, held: VNodeChild): ReturnType<typeof h> =>
    h(layout(jsx), { children: held, sidebar: held, render: () => held } as never)
  const plain = SHAPES[0]![1]

  describe.each(SHAPES)('%s', (_name, jsx) => {
    it('sends the page and the fallback before the content is there', async () => {
      const { Part, open } = gate(() => h('b', null, 'content'))
      const out: string[] = []
      const { renderToStream } = await import('../index')
      const reader = renderToStream(page(jsx, boundary(Part))).pipeThrough(new TextDecoderStream()).getReader()
      while (!out.join('').includes('</main>')) out.push((await reader.read()).value as string)
      expect(seen(out.join(''))).toBe('<main><h1>top</h1><section><i>loading</i></section></main>')
      open()
      for (let part = await reader.read(); !part.done; part = await reader.read()) out.push(part.value)
      expect(settled(out.join(''))).toBe('<main><h1>top</h1><section><b>content</b></section></main>')
      // Then it is what a string has, comments too, so hydration finds what it knows.
      expect(inPlace(out.join(''))).toBe(await renderToString(page(jsx, boundary(Part))))
    })

    it.each([
      ['fails', Fails],
      ['fails at once', FailsAtOnce],
      ['never comes', Never],
    ])('keeps the page and the fallback when the content %s', async (_how, Part) => {
      const html = (await chunks(page(jsx, boundary(Part)), { suspenseTimeoutMs: 20 })).join('')
      expect(seen(html)).toBe('<main><h1>top</h1><section><i>loading</i></section></main>')
    })

    it('has content that waits for nothing in its place, as a string has it', async () => {
      const held = (): VNodeChild => boundary(() => h('b', null, 'content'))
      expect(await read(page(jsx, held()))).toBe(await renderToString(page(jsx, held())))
    })
  })

  it('two of them: each comes when it is ready', async () => {
    const [a, b] = [gate(() => h('b', null, 'a')), gate(() => h('b', null, 'b'))]
    setTimeout(b.open, 1)
    setTimeout(a.open, 20)
    const html = await read(page(plain, [boundary(a.Part, ' a'), boundary(b.Part, ' b')]))
    expect(seen(html)).toBe(
      '<main><h1>top</h1><section><i>loading a</i><i>loading b</i></section></main>' +
        '<template id="pyreon-t-1"><b>b</b></template><template id="pyreon-t-0"><b>a</b></template>',
    )
    expect(settled(html)).toBe('<main><h1>top</h1><section><b>a</b><b>b</b></section></main>')
  })

  it('one in the content of another, also when it is ready first', async () => {
    const Inner = layout('<p>{props.children}</p>')
    const inner = gate(() => h('b', null, 'inner'))
    const outer = gate(() => h(Inner, null, boundary(inner.Part, ' inner')))
    inner.open()
    setTimeout(outer.open, 5)
    const html = await read(page(plain, boundary(outer.Part)))
    expect(settled(html)).toBe('<main><h1>top</h1><section><p><b>inner</b></p></section></main>')
    const late = html.indexOf('<template id="pyreon-t-1">')
    expect(late === -1 || late > html.indexOf('<template id="pyreon-t-0">')).toBe(true)
  })

  it('one in the fallback of another', async () => {
    const [content, inFallback] = [gate(() => h('b', null, 'content')), gate(() => h('u', null, 'almost'))]
    setTimeout(inFallback.open, 1)
    setTimeout(content.open, 20)
    const held = h(Suspense, { fallback: h('i', null, boundary(inFallback.Part, ' too')) }, h(content.Part, null))
    expect(settled(await read(page(plain, held)))).toBe('<main><h1>top</h1><section><b>content</b></section></main>')
  })

  it('goes on while another part of the page waits', async () => {
    const [content, slow] = [gate(() => h('b', null, 'content')), gate(() => h('footer', null, 'end'))]
    const out: string[] = []
    const { renderToStream } = await import('../index')
    const reader = renderToStream(h('div', null, page(plain, boundary(content.Part)), h(slow.Part, null)))
      .pipeThrough(new TextDecoderStream())
      .getReader()
    content.open()
    while (!out.join('').includes('__NS("pyreon-s-0"')) out.push((await reader.read()).value as string)
    expect(out.join('')).not.toContain('<footer>')
    slow.open()
    for (let part = await reader.read(); !part.done; part = await reader.read()) out.push(part.value)
    expect(settled(out.join(''))).toBe('<div><main><h1>top</h1><section><b>content</b></section></main><footer>end</footer></div>')
  })

  it('reads the context around it, which another part of the page does not change', async () => {
    const Theme = createContext('none')
    const { Part, open } = gate(() => h(() => h('b', null, useContext(Theme)), null))
    const Provide: ComponentFn<{ value: string; children?: VNodeChild }> = (props) => {
      provide(Theme, props.value)

      return props.children
    }
    const Beside = asPart(async () => {
      provide(Theme, 'beside')
      open()
      await sleep(5)

      return null
    })
    const html = await read(h(Provide, { value: 'dark' }, page('<main>{props.children}</main>', [boundary(Part), h(Beside, null)])))
    expect(settled(html)).toBe('<main><b>dark</b></main>')
  })

  it('comes to a layout in an <ErrorBoundary>, also when the page around it waits', async () => {
    const Part = asPart(async () => {
      await sleep(5)

      return h('b', null, 'content')
    })
    const held = (): VNodeChild => h(ErrorBoundary, { fallback: () => 'sorry' }, page(plain, boundary(Part)))
    const Waits = asPart(async () => {
      await sleep(1)

      return held()
    })

    for (const root of [h('div', null, held()), h('div', null, h(Waits, null))]) {
      expect(settled(await read(root))).toBe('<div><main><h1>top</h1><section><b>content</b></section></main></div>')
    }
  })

  it('is not sent when the layout fails, and does not hold up the page', async () => {
    const both = layout('<main>{props.children}{props.sidebar}</main>')
    const ready = gate(() => h('b', null, 'content'))
    ready.open()
    for (const Part of [ready.Part, Never]) {
      const at = performance.now()
      const html = await read(h(both, { children: boundary(Part), sidebar: h(Fails, null) } as never))
      expect(seen(html)).toBe('<!--pyreon-error-->')
      expect(performance.now() - at).toBeLessThan(2000)
    }
  })

  it('is not sent when an <ErrorBoundary> has taken its place out', async () => {
    const Part = asPart(async () => {
      await sleep(5)

      return h('b', null, 'content')
    })
    const held = h(ErrorBoundary, { fallback: () => h('u', null, 'sorry') }, boundary(Part), h(Fails, null))
    expect(settled(await read(page(plain, held)))).toBe('<main><h1>top</h1><section><u>sorry</u></section></main>')
    expect(await read(page(plain, held))).not.toContain('<b>')
  })

  it.each(['title', 'textarea', 'template', 'iframe'])('waits in a <%s>, where nothing late finds its place', async (tag) => {
    const Part = asPart(async () => {
      await sleep(1)

      return 'content'
    })
    const html = await read(page(`<div><${tag}>{props.children}</${tag}></div>`, boundary(Part)))
    expect(html).not.toContain('pyreon-s-')
    expect(html).toContain('content')
    const inside = await read(page('<div>{props.children}</div>', h(tag, null, boundary(Part))))
    expect(inside).not.toContain('pyreon-s-')
    expect(inside).toContain('content')
  })

  it('keeps the namespace of an <svg>', async () => {
    const Part = asPart(async () => {
      await sleep(1)

      return h('circle', { r: '1' })
    })
    const html = await read(page('<div><svg><g>{props.children}</g></svg></div>', h(Suspense, { fallback: h('rect', null) }, h(Part, null))))
    expect(seen(html)).toContain('<template id="pyreon-t-0"><svg><circle r="1"></circle></svg></template>')
    expect(elementsOf(html).map((el) => el.tagName)).toContain('rect')
  })

  it('a string that a component of a streamed page renders has the content', async () => {
    const mails: string[] = []
    const Part = asPart(async () => {
      await sleep(1)

      return h('b', null, 'content')
    })
    const Sends = asPart(async () => {
      mails.push(await renderToString(page(plain, boundary(Part))))

      return h('p', null, 'sent')
    })
    expect(seen(await read(h('div', null, h(Sends, null))))).toBe('<div><p>sent</p></div>')
    expect(mails.map(seen)).toEqual(['<main><h1>top</h1><section><b>content</b></section></main>'])
  })
})
