/**
 * A late `<Suspense>` boundary, its styles and a redirect are elements of the
 * page wherever they are written. In some elements they would not be: `<title>`
 * holds text, `<svg>` holds SVG, a `<select>` drops a `<style>`. So such an element
 * goes out as one string, with everything in it.
 *
 * As in `stream-whole-tags.test.ts` the number of awaits decides where a boundary
 * lands, so every distance from 1 to 40 is rendered.
 */
import { type ComponentFn, ErrorBoundary, h, Suspense, type VNode, type VNodeChild } from '@pyreon/core'
import { type DefaultTreeAdapterTypes, parse } from 'parse5'
import { _ssr, _ssrDeferred, _ssrNode, renderToString } from '../index'
import { _setStreamFlushBytes } from '../internal'
import { backends, chunks, dataAfter, elementsOf, endsBetweenTags, pageOf, read } from './stream-page'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A component that has its content after a real wait. */
const later = (ms: number, content: VNodeChild = 'late'): ComponentFn =>
  (async () => {
    await wait(ms)

    return content
  }) as unknown as ComponentFn

const flush = globalThis as { __PYREON_STYLER_FLUSH__?: () => readonly [variables: string, rules: string] }

afterEach(() => {
  _setStreamFlushBytes(4096)
  delete flush.__PYREON_STYLER_FLUSH__
})

/** The elements that go out whole, each with something a component can put into it. */
const WHOLE: Record<string, VNodeChild> = {
  colgroup: h('col', null),
  iframe: 'text',
  math: h('mi', null, 'x'),
  noembed: 'text',
  noframes: 'text',
  noscript: h('p', null, 'text'),
  plaintext: 'text',
  script: 'text',
  select: h('option', null, 'text'),
  style: 'text',
  svg: h('path', { d: 'M0' }),
  template: h('p', null, 'text'),
  textarea: 'text',
  title: 'text',
  xmp: 'text',
}

describe('every element of HTML', () => {
  // The HTML standard, its obsolete elements too. Not the ones that are outside of the app
  // (`html`, `head`, `body`, `frameset`, `frame`), and not the void ones.
  const names = `a abbr acronym address applet article aside audio b bdi bdo big blink blockquote button canvas caption
    center cite code colgroup data datalist dd del details dfn dialog dir div dl dt em fieldset figcaption figure font
    footer form h1 h2 h3 h4 h5 h6 header hgroup i iframe ins kbd label legend li listing main map mark marquee menu
    meter nav nobr noembed noframes noscript object ol optgroup option output p picture plaintext pre progress q rb rp
    rt rtc ruby s samp script search section select selectedcontent slot small span strike strong style sub summary sup
    table tbody td template textarea tfoot th thead time title tr tt u ul var video xmp svg math my-element unknown`
    .split(/\s+/)
  const parents: Record<string, string[]> = {
    caption: ['table'],
    colgroup: ['table'],
    tbody: ['table'],
    thead: ['table'],
    tfoot: ['table'],
    tr: ['table', 'tbody'],
    td: ['table', 'tbody', 'tr'],
    th: ['table', 'tbody', 'tr'],
  }
  type Parent = DefaultTreeAdapterTypes.ParentNode

  const inside = (name: string, content: string): string => {
    const around = parents[name] ?? []

    return `${around.map((tag) => `<${tag}>`).join('')}<${name}>${content}</${name}>${around.map((tag) => `</${tag}>`).join('')}`
  }

  /** Whether a parser reads a boundary with its styles as elements there, and stays in the element. */
  const takesElements = (name: string): boolean => {
    const seen: string[] = []
    let stays = false
    const walk = (node: Parent): void => {
      for (const child of node.childNodes) {
        if (child.nodeName === '#comment') stays ||= 'tagName' in node && node.tagName === name
        if (!('tagName' in child)) continue
        if (child.namespaceURI === 'http://www.w3.org/1999/xhtml' && child.attrs.some((attr) => attr.name === 'late')) seen.push(child.tagName)
        walk(child)
      }
    }
    const landing = '<style late>b { top: 0 }</style><template late><p>text</p></template><script late>1</script><!--in-->'
    walk(parse(`<!DOCTYPE html><body><main>${inside(name, landing)}</main>`))

    return stays && seen.join() === 'style,template,script'
  }

  it('goes out as one string if a boundary cannot be written into it, and no other one does', async () => {
    _setStreamFlushBytes(1) // each string is a chunk
    const whole: string[] = []
    for (const name of names) {
      const parts = await chunks(h(name, null, h(dataAfter(1, 'text'), null)))
      const isOne = parts.some((part) => part.startsWith(`<${name}>`) && part.endsWith(`</${name}>`))
      expect(isOne, name).toBe(!takesElements(name))
      if (isOne) whole.push(name)
    }
    expect(whole.sort()).toEqual(Object.keys(WHOLE))
  })
})

// Nothing after a `<plaintext>` is markup, so there is no boundary to look at.
const { plaintext: _plaintext, ...CLOSED } = WHOLE

describe.each([...backends, ['h()', undefined]] as [string, (typeof backends)[number][1] | undefined][])('a page (%s)', (_name, compile) => {
  const source = (name: string, first: string): string => {
    const element = `<${name}><props.Part /><props.Part /><props.Part /></${name}>`

    return `
import { Suspense } from '@pyreon/core'
export const Page = (props) => (
  <main>
    ${first}
    ${(name === 'colgroup' ? `<table>${element}</table>` : element).repeat(2)}
    <p title="last">end</p>
  </main>
)`
  }
  /** What a browser builds: the name, the namespace and the attributes of each element. */
  const built = (html: string): string[] =>
    elementsOf(html).map((el) => `${el.tagName} ${el.namespaceURI} ${el.attrs.map((attr) => `${attr.name}=${attr.value}`).join()}`)
  // The styles are the ones of the shell when the boundary comes after it.
  const LANDING = /(?:<style data-pyreon-stream="0">.*?<\/style>)?<template id="pyreon-t-0">.*?<\/template><script>__NS\([^)]*\)<\/script>/s
  const CSS = 'b::after { content: "<i title=\'a\'>" }'

  it.each(Object.keys(CLOSED))('<%s>: a boundary and its styles land outside of it', async (name) => {
    const Page = pageOf(source(name, '<Suspense fallback={<i>wait</i>}><props.Data /></Suspense>'), compile)
    let css = ''
    const Styled = () => {
      css = CSS

      return h('b', null, 'data')
    }
    const page = (awaits: number) => h(Page, { Data: dataAfter(awaits, h(Styled, null)), Part: () => WHOLE[name] ?? null })
    let among = 0
    for (let awaits = 1; awaits <= 40; awaits++) {
      css = ''
      flush.__PYREON_STYLER_FLUSH__ = () => {
        const all = css
        css = ''

        return ['', all]
      }
      const html = await read(page(awaits))
      const [landing = ''] = LANDING.exec(html) ?? []
      expect(landing, `awaits ${awaits}: ${html}`).toContain('data')
      const [before, after] = html.split(landing) as [string, string]
      // The elements of the page, those of the landing between them, and nothing else.
      const all = built(html)
      const at = built(before).length
      const added = built(landing)
      expect(all.splice(at, added.length), `awaits ${awaits}: ${html}`).toEqual(added)
      expect(all, `awaits ${awaits}: ${html}`).toEqual(built(before + after))
      if (landing.startsWith('<style') && before.includes(`<${name}`) && after.includes(`<${name}`)) among++
    }
    // Otherwise no boundary resolved while the elements were written, and the loop proves nothing.
    expect(among).toBeGreaterThan(0)
  })

  it.each(Object.keys(CLOSED))('<%s>: a chunk ends outside of it, and the page is the one of a string render', async (name) => {
    const Page = pageOf(source(name, '<props.Part />'), compile)
    const page = () => h(Page, { Part: () => WHOLE[name] ?? null })
    const whole = await renderToString(page())
    _setStreamFlushBytes(1)
    const parts = await chunks(page())
    endsBetweenTags(parts)
    expect(parts.join('')).toBe(whole)
  })
})

describe('what is around such an element does not wait for it', () => {
  // As the compiler writes `<main><header><svg><path /></svg></header><p>text</p><Late /></main>`.
  const compiled = (statics: string[], ...holes: VNodeChild[]): VNode =>
    h((() => _ssrDeferred(() => _ssr(statics, ...holes.map((hole) => _ssrNode(hole))) as never)) as unknown as ComponentFn, null)

  it('an <svg> of the template goes out before a component behind it is ready', async () => {
    const [first] = await chunks(compiled(['<main><header><svg><path></path></svg></header><p>text</p>', '</main>'], h(later(5), null)))
    expect(first).toBe('<main><header><svg><path></path></svg></header><p>text</p><!--$pas-->')
  })

  it('what is before it goes out while it waits, and two of them do not wait for each other', async () => {
    const parts = await chunks(
      compiled(
        ['<main><p>text</p><svg><g>', '</g></svg><svg><g>', '</g></svg></main>'],
        h(later(5, h('path', null)), null),
        h(later(5, h('path', null)), null),
      ),
    )
    const svg = '<svg><g><!--$pas--><path></path><!--$pae--></g></svg>'
    expect(parts).toEqual(['<main><p>text</p>', svg, `${svg}</main>`])
  })

  it('a custom element whose name begins like one', async () => {
    const [first] = await chunks(compiled(['<main><svg-icon>', '</svg-icon></main>'], h(later(5), null)))
    expect(first).toBe('<main><svg-icon><!--$pas-->')
  })

  it('one that is written in capitals', async () => {
    _setStreamFlushBytes(1)
    const whole = '<SVG><path></path></SVG>'
    expect(await chunks(h('SVG', null, h('path', null)))).toEqual([whole])
    expect(await chunks(compiled(['<SVG>', '</SVG><p>end</p>'], h('path', null)))).toEqual([whole, '<p>end</p>'])
  })

  it('one that a component around it gives an attribute', async () => {
    type Decoratable = { withRootAttrs: (extra: Record<string, unknown>) => VNodeChild }
    const svg = _ssrDeferred(() => _ssr(['<svg>', '</svg>'], _ssrNode(h(later(1, h('path', null)), null), 's')) as never)
    const parts = await chunks(h('p', null, (svg as unknown as Decoratable).withRootAttrs({ class: 'big' })))
    expect(parts).toEqual(['<p>', '<svg class="big"><!--$pas--><path></path><!--$pae--></svg></p>'])
  })

  it('one in another one of the same name', async () => {
    const page = () =>
      compiled(['<main><svg><svg></svg>', '<svg><g>', '</g></svg></svg><p>', '</p></main>'], h('path', null), h('path', null), h('b', null))
    _setStreamFlushBytes(1)
    const parts = await chunks(page())
    endsBetweenTags(parts)
    expect(parts).toContain('<svg><svg></svg><path></path><svg><g><path></path></g></svg></svg>')
    expect(parts.join('')).toBe(await renderToString(page()))
  })
})

describe('a boundary in an <svg>', () => {
  const Data = later(1, h('p', null, 'data'))
  const boundary = (content: ComponentFn = Data) => h(Suspense, { fallback: h('i', null, 'wait') }, h(content, null))
  const cases: [string, (inner: VNodeChild) => VNode][] = [
    ['h()', (inner) => h('main', null, h('svg', null, h('foreignObject', null, inner), h(later(5, h('path', null)), null)), h('p', null, 'end'))],
    [
      'compiled',
      (inner) =>
        h((() =>
          _ssrDeferred(
            () =>
              _ssr(
                ['<main><svg><foreignObject>', '</foreignObject>', '</svg><p>end</p></main>'],
                _ssrNode(inner, 'sf'),
                _ssrNode(h(later(5, h('path', null)), null), 's'),
              ) as never,
          )) as unknown as ComponentFn, null),
    ],
  ]

  it.each(cases)('is swapped in once the <svg> is on the page (%s)', async (_name, page) => {
    const html = await read(page(boundary()))
    const target = html.indexOf('<!--$--><template id="pyreon-s-0"></template>')
    const end = html.indexOf('</svg>')
    expect(target).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(target)
    expect(html.indexOf('<template id="pyreon-t-0">')).toBeGreaterThan(end)
    expect(html.split('<p>data</p>')).toHaveLength(2)
  })

  it.each(cases)('that is never ready keeps its fallback, and the page ends (%s)', async (_name, page) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const Never = (() => new Promise(() => {})) as unknown as ComponentFn
    const html = (await chunks(page(boundary(Never)), { suspenseTimeoutMs: 20 })).join('')
    expect(html).toContain('<i>wait</i><!--/$-->')
    expect(html).toContain('</svg><p>end</p></main>')
    expect(html).not.toContain('pyreon-t-0')
    warn.mockRestore()
  })
})

// The parser reads their content as text, or keeps it out of the page: nothing late finds a place in there.
describe.each(['iframe', 'noscript', 'template', 'textarea', 'title'])('a boundary in a <%s>', (name) => {
  const page = (inner: VNodeChild): VNode => h('main', null, h(name, null, 'a ', inner, ' z'), h('p', null, 'end'))

  it('that is never ready shows its fallback there, and the page ends', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const Never = (() => new Promise(() => {})) as unknown as ComponentFn
    const html = (await chunks(page(h(Suspense, { fallback: 'wait' }, h(Never, null))), { suspenseTimeoutMs: 20 })).join('')
    expect(html).toBe(await renderToString(page(h(Suspense, { fallback: null }, 'wait'))))
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('that fails late (an <ErrorBoundary>) shows its fallback there', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const LateFailing = later(1, h(() => {
      throw new Error('no data')
    }, null))
    const failing = (): VNode => page(h(ErrorBoundary, { fallback: () => 'failed' }, 'b', h(LateFailing, null)))
    const html = await read(failing())
    expect(html).toContain('failed')
    expect(html).toBe(await renderToString(failing()))
    error.mockRestore()
  })
})

describe('the script that swaps a boundary in', () => {
  const boundary = () => h(Suspense, { fallback: h('i', null, 'wait') }, h(later(1), null))

  // A script in most of these elements is text, or no part of the page.
  it.each(Object.keys(CLOSED))('runs also when the first boundary is in a <%s>', async (name) => {
    const element = h(name, null, boundary())
    const html = await read(h('main', null, name === 'colgroup' ? h('table', null, element) : element, h('section', null, boundary())))
    const scripts = elementsOf(html)
      .filter((el) => el.tagName === 'script' && el.namespaceURI === 'http://www.w3.org/1999/xhtml')
      .map((el) => (el.childNodes[0] as DefaultTreeAdapterTypes.TextNode).value)
    const helper = scripts.findIndex((text) => text.startsWith('function __NS('))
    expect(helper).toBeGreaterThan(-1)
    expect(scripts.findLastIndex((text) => text.startsWith('__NS("pyreon-s-'))).toBeGreaterThan(helper)
    expect(html.split('function __NS(')).toHaveLength(2)
  })
})

describe('a component that throws in such an element', () => {
  const Failing: ComponentFn = () => {
    throw new Error('no data')
  }
  let error: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    error = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => error.mockRestore())

  it('leaves the element closed', async () => {
    // `<main><svg><g>{data}</g></svg><p>text</p></main>`: the hole itself rejects.
    const Page = (() =>
      _ssrDeferred(
        () =>
          _ssr(['<main><svg><g>', '', '</g></svg><p>text</p></main>'], _ssrNode(h('path', null), 's'), Promise.reject(new Error('no data'))) as never,
      )) as unknown as ComponentFn
    _setStreamFlushBytes(1)
    const parts = await chunks(h('div', null, h(Page, null), h('b', null, 'after')))
    endsBetweenTags(parts)
    expect(parts.join('')).toBe('<div><main><svg><g><path></path></g></svg></main><!--pyreon-error--><b>after</b></div>')
  })

  it('has the fallback of its boundary behind the element', async () => {
    const LateFailing = later(1, h(Failing, null))
    const node = h('svg', null, h(ErrorBoundary, { fallback: () => h('text', null, 'failed') }, h(LateFailing, null)))
    const parts = await chunks(h('main', null, node, h('p', null, 'end')))
    const html = parts.join('')
    expect(html).toMatch(/<\/svg><template><svg>.*failed.*<\/svg><\/template><script>/)
    expect(elementsOf(html).map((el) => el.tagName)).toEqual(['main', 'svg', 'template', 'script', 'p'])
  })
})
