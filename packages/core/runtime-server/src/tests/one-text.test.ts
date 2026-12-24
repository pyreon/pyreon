/**
 * A `<title>` and a `<textarea>` hold one text. Whatever is rendered in one is text
 * of the page: the markup of an element, a script, raw HTML. And the comments the
 * renderer writes elsewhere for hydration are not in it. A parser reads the result
 * here, as the browser does.
 */
import { For, Fragment, h, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { type DefaultTreeAdapterTypes, parseFragment } from 'parse5'
import { _esc, _escSole, _ssr, _ssrDeferred, _ssrNode, renderToStream, renderToString } from '../index'
import { oneText } from '../one-text'

async function streamed(page: VNodeChild): Promise<string> {
  let html = ''
  const reader = renderToStream(page as never).pipeThrough(new TextDecoderStream()).getReader()
  for (let part = await reader.read(); !part.done; part = await reader.read()) html += part.value

  return html
}

const RENDER: Record<string, (page: VNodeChild) => Promise<string>> = {
  renderToString: async (page) => renderToString(page as never),
  renderToStream: streamed,
}

const Late = (async (props: { children?: VNodeChild }) => {
  await new Promise((resolve) => setTimeout(resolve, 1))

  return props.children ?? null
}) as unknown as ComponentFn

/** What stands in a page around the element: where its text ends too early, it is read as elements. */
const page = (tag: string, child: VNodeChild): VNodeChild => h('main', null, h(tag, null, 'a ', child, ' b'), h('p', null, 'after'))

/** The text of the element, when it holds one text and the page goes on behind it. */
function textOf(html: string, tag: string): string {
  const main = parseFragment(html).childNodes[0] as DefaultTreeAdapterTypes.Element
  expect(main.childNodes.map((node) => node.nodeName), html).toEqual([tag, 'p'])
  const [text, ...rest] = (main.childNodes[0] as DefaultTreeAdapterTypes.Element).childNodes
  expect(rest).toEqual([])

  return (text as DefaultTreeAdapterTypes.TextNode).value
}

/** Text with a comment in the middle of a tag, for each tag that could end the element or start one. */
const split = (tag: string): string[] => [`</${tag}>`, `<<!--x-->/${tag}><i>`, `</<!--$-->${tag}><i>`, `<<!--/$-->!--`, '<<!---->i>']

describe.each(Object.keys(RENDER))('%s', (mode) => {
  const render = RENDER[mode]!

  describe.each(['title', 'textarea', 'TITLE'])('text in a <%s> stays text', (name) => {
    const tag = name.toLowerCase()

    for (const text of split(tag)) {
      it(`of a script: ${JSON.stringify(text)}`, async () => {
        for (const element of ['script', 'style']) {
          expect(textOf(await render(page(name, h(element, null, text))), tag)).toBe(`a <${element}>${text}</${element}> b`)
        }
      })

      it(`of a script between the marks of an expression and of an async component: ${JSON.stringify(text)}`, async () => {
        const child = h(Late, null, () => [h('script', null, text), () => 'c'])
        expect(textOf(await render(page(name, child)), tag)).toBe(`a <script>${text}</script>c b`)
      })

      it(`of raw HTML: ${JSON.stringify(text)}`, async () => {
        const shown = textOf(await render(page(name, h('b', { dangerouslySetInnerHTML: { __html: text } }))), tag)
        expect(shown).toMatch(/^a <b>.*<\/b> b$/)
      })

      it(`in an <svg> of it: ${JSON.stringify(text)}`, async () => {
        const child = h('svg', null, h('style', { dangerouslySetInnerHTML: { __html: text } }), () => h('g', null))
        expect(textOf(await render(page(name, child)), tag)).toMatch(/^a <svg><style>.*<\/style><g><\/g><\/svg> b$/)
      })
    }

    it('of an element', async () => {
      expect(textOf(await render(page(name, h('b', { title: '"<i>"' }, 'c < d & e'))), tag)).toBe('a <b title=""<i>"">c < d & e</b> b')
    })

    it('and no comment is in it', async () => {
      const child = h(Fragment, null,
        () => 'c',
        h(Late, null, 'd'),
        h(Suspense, { fallback: 'wait' }, h(Late, null, 'e')),
        h(For, { each: () => [1, 2], by: (n: number) => n, children: (n: number) => String(n) } as never),
      )
      expect(textOf(await render(page(name, child)), tag)).toBe('a cde12 b')
    })
  })

  it.each([
    ['one expression', (child: VNodeChild) => _ssr(['<title>', '</title>'], _escSole(child, 't')), ''],
    ['an expression in a text', (child: VNodeChild) => _ssr(['<title>a ', '</title>'], _esc(child, 't')), 'a '],
    ['a component', (child: VNodeChild) => _ssr(['<title>', '</title>'], _ssrNode(child, 't')), ''],
    ['an expression in an <svg>', (child: VNodeChild) => _ssr(['<title><svg>', '</title>'], _esc(child, 'ts')), '<svg>'],
  ])('text in a compiled <title> stays text: %s', async (_name, template, before) => {
    const text = '<<!--x-->/title><i>'
    const child = h(Late, null, () => [h('script', null, text), h('b', { dangerouslySetInnerHTML: { __html: text } })])
    const html = await render(h('main', null, _ssrDeferred(() => template(child)) as unknown as VNodeChild, h('p', null, 'after')))
    expect(textOf(html, 'title')).toBe(`${before}<script>${text}</script><b></title><i></b>`)
  })

  it('a <title> of an <svg> holds elements: its comments stay, and text in it is text', async () => {
    const text = '<<!--x-->/script><i>'
    const html = await render(h('svg', null, h('title', null, () => 'c', h('script', null, text))))
    expect(html).toBe('<svg><title><!--$-->c<!--/$--><script>&lt;&lt;!--x--&gt;/script&gt;&lt;i&gt;</script></title></svg>')
  })
})

describe('the text itself', () => {
  it.each([
    ['', ''],
    ['a', 'a'],
    ['a<!--$-->b<!--/$-->c', 'abc'],
    ['a<!---->b', 'ab'],
    // `<!-->` opens a comment here, it does not close it.
    ['a<!-->b-->c', 'ac'],
    ['a<!--->b-->c', 'ac'],
    ['a<!--x--!>b-->c', 'ac'],
    ['a<!--b<!--c-->d-->e', 'ad-->e'],
    ['a<!--\n-->b', 'ab'],
    // What is left of a tag around a comment stays text.
    ['<<!--x-->/title>', '&lt;/title>'],
    ['<<!--x-->!--b-->c', '&lt;!--b-->c'],
    ['<!<!--x-->--b-->c', '&lt;!--b-->c'],
    ['a-->b', 'a-->b'],
    ['a<!--b', 'a&lt;!--b'],
    ['<!--a-->b<!--c<d', 'b&lt;!--c&lt;d'],
  ])('%j is %j', (html, text) => {
    expect(oneText(html)).toBe(text)
  })

  it('looks for the end of a comment that has none only once', () => {
    const search = vi.spyOn(String.prototype, 'indexOf')
    const text = oneText('<!--'.repeat(5000))
    const searches = search.mock.calls.length
    search.mockRestore()
    expect(text).toBe('&lt;!--'.repeat(5000))
    expect(searches).toBe(2)
  })
})
