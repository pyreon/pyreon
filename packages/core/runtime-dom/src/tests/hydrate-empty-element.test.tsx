/**
 * An element that the browser renders without children is empty after hydration. What
 * stood in it (the server rendered something else, or a script filled it) goes and is
 * reported, `h()` as in a compiled template. It stays where it is not the page's: in a
 * custom element, a `<textarea>`, a `contenteditable`, an element whose content a prop
 * writes, and in `<html>`, `<head>` and `<body>`. In Chromium: `hydrate-empty-element.browser.test.tsx`.
 */
import { For, Fragment, h, onMount, Portal, type Props } from '@pyreon/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount, onHydrationMismatch } from '../index'
import { backends, evalApp } from './_compiled-app'

const open: (() => void)[] = []

const closeAll = () => {
  for (const close of open.splice(0).toReversed()) close()
}

afterEach(() => {
  closeAll()
  vi.restoreAllMocks()
})

/** Hydrate `html` with `App`: what the page is after it, what was reported, and which elements are still the server's. */
function hydrate(html: string, App: () => unknown) {
  const warned: string[] = []
  vi.spyOn(console, 'warn').mockImplementation((message: string) => void warned.push(message))
  const host = document.createElement('div')
  document.body.append(host)
  host.innerHTML = html
  const sent = [...host.querySelectorAll('*')]
  let reports = 0
  const off = onHydrationMismatch(() => reports++)
  open.push(off, () => host.remove(), hydrateRoot(host, h(App as never, null)))

  return { host, warned, reports: () => reports, page: () => host.innerHTML.replace(/<!--.*?-->/g, ''), kept: () => sent.filter((el) => host.contains(el)).map((el) => el.localName) }
}

const around = (box: string): string => `<main><b>a</b>${box}<b>z</b></main>`
const page = (tag: string, props: Props | null = null) => () => h('main', null, h('b', null, 'a'), h(tag, props), h('b', null, 'z'))

/** `body` as the component `App` of each compiler backend. */
const compiled = (body: string, scope: object = {}): [string, () => unknown][] =>
  backends.map(([name, compile]) => [name, evalApp(compile(`const App = () => ${body}`, 'client'), scope as never)])

describe('an element that the browser renders empty', () => {
  it.each(['div', 'button', 'style', 'script', 'noscript', 'select', 'option', 'title', 'canvas'])('<%s> loses a text', (tag) => {
    const r = hydrate(around(`<${tag}>sent</${tag}>`), page(tag))
    expect(r.page()).toBe(around(`<${tag}></${tag}>`))
    expect(r.kept()).toEqual(['main', 'b', tag, 'b'])
    expect(r.reports()).toBe(1)
  })

  it.each(['div', 'button', 'select', 'canvas'])('<%s> loses an element', (tag) => {
    const sent = around(`<${tag}><i>sent</i>and <i>more</i></${tag}>`)
    for (const App of [page(tag), ...compiled(around(`<${tag}></${tag}>`)).map(([, app]) => app)]) {
      const r = hydrate(sent, App)
      expect(r.page()).toBe(around(`<${tag}></${tag}>`))
      expect(r.kept()).toEqual(['main', 'b', tag, 'b'])
      expect(r.reports()).toBe(1)
    }
  })

  it('one that nobody can write in: `contenteditable="false"`', () => {
    const sent = around('<div contenteditable="false">sent<i>i</i></div>')
    const jsx = around('<div contenteditable="false"></div>')
    for (const App of [page('div', { contenteditable: 'false' }), ...compiled(jsx).map(([, app]) => app)]) {
      const r = hydrate(sent, App)
      expect(r.page()).toBe(jsx)
      expect(r.reports()).toBe(1)
    }
  })

  it('in one row of a list', () => {
    const App = () => h('ul', null, h(For, { each: [1, 2, 3], by: (n: number) => n, children: (n: number) => h('li', null, h('div', null), `${n}`) } as never))
    const row = (n: number, box = '') => `<li><div>${box}</div>${n}</li>`
    const r = hydrate(`<ul><!--pyreon-for-->${row(1)}${row(2, '<i>sent</i>')}${row(3)}<!--/pyreon-for:1 2 3--></ul>`, App)
    expect(r.page()).toBe(`<ul>${row(1)}${row(2)}${row(3)}</ul>`)
    expect(r.kept()).toEqual(['ul', 'li', 'div', 'li', 'div', 'li', 'div'])
    expect(r.reports()).toBe(1)
  })

  it('the report names the element and says how a script can fill it', () => {
    for (const App of [page('div', { id: 'map', class: 'wide' }), ...compiled(around('<div id="map" class="wide"></div>')).map(([, app]) => app)]) {
      const { warned } = hydrate(around('<div id="map" class="wide"><i>tiles</i></div>'), App)
      expect(warned).toHaveLength(1)
      expect(warned[0]).toContain('expected nothing, got')
      expect(warned[0]).toContain('The browser renders <div id="map" class="wide"> empty, so what it held was removed.')
      expect(warned[0]).toContain('onMount')
      expect(warned[0]).toContain("dangerouslySetInnerHTML={{ __html: '' }}")
    }
  })

  it('is not reported when nothing but white space or a comment stands in it', () => {
    const r = hydrate(around('<div>\n  <!-- note --></div>'), page('div'))
    expect(r.reports()).toBe(0)
    expect(r.kept()).toEqual(['main', 'b', 'div', 'b'])
  })

  it('is not reported when an accessor that shows nothing had nothing but white space', () => {
    for (const box of [' ', '\n  ', '<!-- note -->', ' <!-- note --> ']) {
      const r = hydrate(around(`<!--$-->${box}<!--/$-->`), () => h('main', null, h('b', null, 'a'), () => null, h('b', null, 'z')))
      expect(r.page()).toBe(around(''))
      expect(r.reports()).toBe(0)
      expect(r.kept()).toEqual(['main', 'b', 'b'])
    }
  })
})

describe('a box that a script fills', () => {
  const fill = (el: Element | null) => void el?.append(document.createElement('hr'))
  const filled = around('<div id="box"><hr></div>')

  it('in a ref', () => {
    for (const App of [page('div', { id: 'box', ref: fill }), ...compiled(around('<div id="box" ref={fill}></div>'), { fill }).map(([, app]) => app)]) {
      const r = hydrate(around('<div id="box"></div>'), App)
      expect(r.page()).toBe(filled)
      expect(r.reports()).toBe(0)
    }
  })

  it('in onMount', () => {
    const inMount = (App: () => unknown) => () => {
      onMount(() => fill(document.getElementById('box')))

      return h(App as never, null)
    }
    for (const App of [page('div', { id: 'box' }), ...compiled(around('<div id="box"></div>')).map(([, app]) => app)]) {
      const r = hydrate(around('<div id="box"></div>'), inMount(App))
      expect(r.page()).toBe(filled)
      expect(r.reports()).toBe(0)
      closeAll()
    }
  })

  // Emptied first, then the ref, then `onMount`: each finds the element as a fresh mount has it, and what it puts in stays.
  it('finds nothing of the server in it: in a ref, and in onMount', () => {
    const found: number[] = []
    const fill = (name: string) => (el: Element | null) => {
      if (el === null) return
      found.push(el.childNodes.length)
      el.append(document.createElement(name))
    }
    const jsx = around('<div id="box" ref={first}></div>')
    for (const App of [page('div', { id: 'box', ref: fill('hr') }), ...compiled(jsx, { first: fill('hr') }).map(([, app]) => app)]) {
      const r = hydrate(around('<div id="box"><i>of the server</i>text</div>'), () => {
        onMount(() => fill('br')(document.getElementById('box')))

        return h(App as never, null)
      })
      expect(r.page()).toBe(around('<div id="box"><hr><br></div>'))
      expect(found.splice(0)).toEqual([0, 1])
      expect(r.reports()).toBe(1)
      closeAll()
    }
  })

  it('with a page of its own, which opens in a ref or in onMount', () => {
    const start = (el: Element | null) => {
      if (el) hydrateRoot(el, h('u', null, () => 'its own'))
    }
    const server = around('<div id="box"><u>of the server</u></div>')
    const inMount = (App: () => unknown) => () => {
      onMount(() => start(document.getElementById('box')))

      return h(App as never, null)
    }
    for (const App of [
      page('div', { id: 'box', ref: start }),
      ...compiled(around('<div id="box" ref={start}></div>'), { start }).map(([, app]) => app),
      inMount(page('div', { id: 'box' })),
      ...compiled(around('<div id="box"></div>')).map(([, app]) => inMount(app)),
    ]) {
      expect(hydrate(server, App).page()).toBe(around('<div id="box"><u>its own</u></div>'))
      closeAll()
    }
    // Two pages, two reports: the outer one has nothing where the server's `<u>` is, and the inner one then has no `<u>`.
    const reports: string[] = []
    open.push(onHydrationMismatch(({ actual, expected }) => reports.push(`${expected || 'nothing'} <- ${actual}`)))
    expect(hydrate(server, page('div', { id: 'box', ref: start })).page()).toBe(around('<div id="box"><u>its own</u></div>'))
    expect(reports).toEqual(['nothing <- u', 'u <- null'])
    closeAll()
    // Told that the page does not know what is in it, its element stays for the page inside.
    const html = `dangerouslySetInnerHTML={{ __html: '' }}`
    for (const App of [
      page('div', { id: 'box', ref: start, dangerouslySetInnerHTML: { __html: '' } }),
      ...compiled(around(`<div id="box" ref={start} ${html}></div>`), { start }).map(([, app]) => app),
    ]) {
      const r = hydrate(server, App)
      expect(r.page()).toBe(around('<div id="box"><u>its own</u></div>'))
      expect(r.kept()).toEqual(['main', 'b', 'div', 'u', 'b'])
      closeAll()
    }
  })

  it('before hydration, with `dangerouslySetInnerHTML` of an empty text', () => {
    for (const App of [
      page('div', { id: 'box', dangerouslySetInnerHTML: { __html: '' } }),
      ...compiled(around(`<div id="box" dangerouslySetInnerHTML={{ __html: '' }}></div>`)).map(([, app]) => app),
    ]) {
      const r = hydrate(filled, App)
      expect(r.page()).toBe(filled)
      expect(r.kept()).toEqual(['main', 'b', 'div', 'hr', 'b'])
      expect(r.reports()).toBe(0)
    }
  })
})

describe('what an element without children keeps', () => {
  it.each(['x-box', 'pyreon-island'])('a custom element its content: <%s>', (tag) => {
    const sent = around(`<${tag}><i>own</i>text</${tag}>`)
    for (const App of [
      page(tag),
      page(tag, { ref: () => {} }),
      ...compiled(around(`<${tag}></${tag}>`)).map(([, app]) => app),
      ...compiled(around(`<${tag} ref={seen}></${tag}>`), { seen: () => {} }).map(([, app]) => app),
    ]) {
      const r = hydrate(sent, App)
      expect(r.page()).toBe(sent)
      expect(r.kept()).toEqual(['main', 'b', tag, 'i', 'b'])
      expect(r.reports()).toBe(0)
    }
  })

  it('a <textarea> its text', () => {
    const r = hydrate(around('<textarea>draft</textarea>'), page('textarea'))
    expect(r.host.querySelector('textarea')?.value).toBe('draft')
    expect(r.reports()).toBe(0)
  })

  it.each(['true', '', 'plaintext-only'])('what a visitor wrote in `contenteditable="%s"`, and in an element in it', (value) => {
    const wrote = 'typed <i>text</i>'
    const editable = (inside: string) => around(`<div contenteditable="${value}">${inside}</div>`)
    const attribute = { contenteditable: value }
    for (const [html, jsx, App] of [
      [editable(wrote), editable(''), page('div', attribute)],
      [editable(`<p>${wrote}</p>`), editable('<p></p>'), () => h('main', null, h('b', null, 'a'), h('div', attribute, h('p', null)), h('b', null, 'z'))],
    ] as const) {
      const withRef = jsx.replace('<div ', '<div ref={() => {}} ')
      for (const each of [App, ...compiled(jsx).map(([, app]) => app), ...compiled(withRef).map(([, app]) => app)]) {
        const r = hydrate(html, each)
        expect(r.page()).toBe(html)
        expect(r.kept()).toContain('i')
        expect(r.reports()).toBe(0)
      }
    }
  })

  it.each([
    ['textContent', 'text'],
    ['innerText', 'text'],
    ['dangerouslySetInnerHTML', { __html: 'text' }],
  ])('the content of `%s`', (key, value) => {
    const r = hydrate(around('<p>text</p>'), page('p', { [key]: value }))
    expect(r.page()).toBe(around('<p>text</p>'))
    expect(r.reports()).toBe(0)
  })

  it('what a Portal put into it', () => {
    const target = () => document.getElementById('layer') as Element
    const App = () => h(Fragment, null, h(Portal, { target: target() }, h('u', null, 'open')), h('div', { id: 'layer' }), h('b', null, 'z'))
    const r = hydrate('<!--portal--><div id="layer"></div><b>z</b>', App)
    expect(r.page()).toBe('<div id="layer"><u>open</u></div><b>z</b>')
    expect(r.reports()).toBe(0)

    closeAll()
    const other = hydrate('<!--portal--><div id="layer"><i>sent</i></div><b>z</b>', App)
    expect(other.page()).toBe('<div id="layer"><u>open</u></div><b>z</b>')
    expect(other.reports()).toBe(1)
  })

  it('<head> and <body> of the page', () => {
    const doc = document.implementation.createHTMLDocument('Title')
    doc.head.innerHTML = '<title>Title</title><meta name="a">'
    doc.body.innerHTML = '<script>1</script>'
    const head = doc.head.innerHTML
    let reports = 0
    open.push(onHydrationMismatch(() => reports++), hydrateRoot(doc.documentElement, h(Fragment, null, h('head', null), h('body', null))))
    expect(doc.head.innerHTML).toBe(head)
    expect(doc.body.innerHTML).toBe('<script>1</script>')
    expect(reports).toBe(0)
  })

  it('the container of the page', () => {
    const r = hydrate('<b>sent</b>', () => null)
    expect(r.page()).toBe('<b>sent</b>')
  })
})

it('is what a fresh mount is', () => {
  const App = page('div', { id: 'box' })
  const r = hydrate(around('<div id="box"><i>sent</i></div>'), App)
  const fresh = document.createElement('div')
  open.push(mount(h(App as never, null), fresh))
  expect(r.page()).toBe(fresh.innerHTML)
})
