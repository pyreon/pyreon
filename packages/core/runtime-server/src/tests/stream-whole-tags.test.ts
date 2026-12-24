/**
 * Three things are written into a stream at a place the shell does not choose: a
 * late `<Suspense>` boundary and the styles of the shell, wherever the render
 * waits, and the redirect of a component, behind the last chunk. So a tag has to go out in one string with
 * nothing awaited in it, and so does an element whose content is text.
 *
 * A compiled template has an opening tag in several pieces (each dynamic
 * attribute is one). With cached data a boundary resolves after a few
 * microtasks, which is while the elements beside it are written. The number of
 * awaits decides where, so every distance from 1 to 40 is rendered.
 */
import { type ComponentFn, h, type VNode } from '@pyreon/core'
import { _ssr, _ssrAttr, _ssrAttrGen, _ssrDeferred, _ssrNode, renderToString } from '../index'
import { _setStreamFlushBytes } from '../internal'
import { backends, chunks, dataAfter, elementsOf, endsBetweenTags, pageOf, read } from './stream-page'

const elements = Array.from(
  { length: 6 },
  (_, i) => `<article id={props.id + ${i}} title={props.title} lang={props.lang} dir={props.dir}>{props.title}</article>${i % 2 ? '<props.Mark />' : ''}`,
)

const source = `
import { Suspense } from '@pyreon/core'
export const Page = (props) => (
  <main>
    <Suspense fallback={<i>wait</i>}><props.Data /></Suspense>
    ${elements.join('\n    ')}
  </main>
)`

const articles = (html: string): string[][] =>
  elementsOf(html)
    .filter((el) => el.tagName === 'article')
    .map((el) => el.attrs.map((a) => `${a.name}=${a.value}`))

/** The shell alone: without the swap of the boundary. */
const withoutSwap = (html: string): string =>
  html.replace(/<template id="pyreon-t-0">.*?<\/template><script[^>]*>__NS\([^)]*\)<\/script>/s, '')

afterEach(() => {
  _setStreamFlushBytes(4096)
})

describe.each(backends)('a compiled page (%s backend)', (_name, compile) => {
  const Page = pageOf(source, compile)
  const Mark: ComponentFn = () => h('i', null, 'mark')
  const page = (awaits: number) =>
    h(Page, { Data: dataAfter(awaits), Mark, id: 'a', title: 'T', lang: 'en', dir: 'ltr' })

  it('a boundary that resolves while the shell is written lands between two tags', async () => {
    const whole = articles(await renderToString(page(1)))
    expect(whole).toHaveLength(elements.length)
    const late = withoutSwap(await read(page(40)))
    let among = 0
    for (let awaits = 1; awaits <= 40; awaits++) {
      const html = await read(page(awaits))
      const swap = html.indexOf('<template id="pyreon-t-0">')
      expect(swap, `awaits ${awaits}: the boundary was swapped in`).toBeGreaterThan(0)
      const before = html.slice(0, swap)
      expect(before.lastIndexOf('>'), `awaits ${awaits}: …${before.slice(-60)}`).toBeGreaterThan(before.lastIndexOf('<'))
      expect(articles(html), `awaits ${awaits}`).toEqual(whole)
      expect(elementsOf(html).filter((el) => el.attrs.some((attr) => attr.value === 'pyreon-t-0'))).toHaveLength(1)
      expect(withoutSwap(html), `awaits ${awaits}: the order of the page`).toBe(late)
      if (before.includes('<article') && html.slice(swap).includes('<article')) among++
    }
    // Otherwise no boundary resolved while the elements were written, and the loop proves nothing.
    expect(among).toBeGreaterThan(0)
  })

  it('the styles of the shell are written between two tags', async () => {
    const flush = globalThis as { __PYREON_STYLER_FLUSH__?: () => readonly [string, string] }
    const whole = articles(await renderToString(page(1)))
    // The shell waits once, so the page is there while the boundary goes on. It waits
    // again after some microtasks, and what waits then is the shell's.
    const wait = async () => {
      await new Promise((resolve) => setTimeout(resolve))

      return null
    }
    let among = 0
    try {
      for (let awaits = 1; awaits <= 40; awaits++) {
        let rules = 0
        // A new rule for every place where styles are written.
        flush.__PYREON_STYLER_FLUSH__ = () => ['', `.r${rules++}{}`]
        const Data = dataAfter(awaits, h(dataAfter(1), null))
        const html = await read(
          h('div', null, h(wait as unknown as ComponentFn, null), h(Page, { Data, Mark, id: 'a', title: 'T', lang: 'en', dir: 'ltr' })),
        )
        expect(articles(html), `awaits ${awaits}`).toEqual(whole)
        const styles = elementsOf(html).filter((el) => el.tagName === 'style')
        expect(styles, `awaits ${awaits}`).toHaveLength(html.split('<style').length - 1)
        if (/<\/article>.*<style.*<article/.test(html)) among++
      }
    } finally {
      delete flush.__PYREON_STYLER_FLUSH__
    }
    expect(among).toBeGreaterThan(0)
  })

  it('a chunk ends between two tags', async () => {
    const whole = await read(page(40))
    _setStreamFlushBytes(1) // each string is a chunk
    const parts = await chunks(page(40))
    expect(parts.length).toBeGreaterThan(3)
    endsBetweenTags(parts)
    expect(parts.join('')).toBe(whole)
  })
})

describe('a hole that throws', () => {
  // `<main><section class={…} title={…}><p>{data}</p></section><Mark /></main>` as the compiler writes it.
  const Page = (() =>
    _ssrDeferred(
      () =>
        _ssr(
          ['<main><section', '', '><p>', '</p></section>', '</main>'],
          _ssrAttr('section', 'class', 'big'),
          _ssrAttrGen('title', 'T'),
          Promise.reject(new Error('no data')),
          _ssrNode(h('i', null, 'mark')),
        ) as never,
    )) as unknown as ComponentFn

  it('leaves the tags before it on the page, each of them closed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = () => h('div', null, h(Page, null), h('b', null, 'after'))
    const whole = '<div><main><section class="big" title="T"><p></p></section></main><!--pyreon-error--><b>after</b></div>'
    expect(await read(page())).toBe(whole)
    _setStreamFlushBytes(1)
    const parts = await chunks(page())
    endsBetweenTags(parts)
    expect(parts.join('')).toBe(whole)
    error.mockRestore()
  })
})

describe('an element whose content is text', () => {
  const Name: ComponentFn = () => 'name'
  const Failing: ComponentFn = () => {
    throw new Error('no name')
  }
  const cases: [string, () => VNode][] = [
    ['title', () => h('title', null, 'a ', () => 'b', ' c')],
    ['title with a component', () => h('title', null, 'a ', h(Name, null))],
    ['title with an async component', () => h('title', null, 'a ', h(dataAfter(3), null))],
    ['textarea', () => h('textarea', { defaultValue: 'a <b>' })],
    ['script', () => h('script', { type: 'application/json', dangerouslySetInnerHTML: { __html: '{"a":1}' } })],
    ['style', () => h('style', null, 'b { top: 0 }')],
    ['noscript', () => h('noscript', null, h('p', null, 'a'), h('p', null, 'b'))],
  ]

  it.each(cases)('%s: goes out in one chunk, as in a string render', async (_name, element) => {
    const page = () => h('main', null, h('i', null, 'before'), element(), h('i', null, 'after'))
    const whole = await renderToString(page())
    _setStreamFlushBytes(1)
    const parts = await chunks(page())
    endsBetweenTags(parts)
    expect(parts.join('')).toBe(whole)
  })

  it('closes after a component that throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    _setStreamFlushBytes(1)
    const parts = await chunks(h('main', null, h('title', null, 'a ', h(Failing, null)), h('i', null, 'after')))
    endsBetweenTags(parts)
    expect(parts.join('')).toBe('<main><title>a </title><i>after</i></main>')
    error.mockRestore()
  })
})
