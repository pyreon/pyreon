/**
 * REAL-CHROMIUM lock for #5285: a tag HTML shares with SVG (`<a>`, `<title>`,
 * `<script>`, `<style>`, `<font>`) builds in the namespace its real parent
 * gives it, as `h()` and the browser's parse of the server markup do, through
 * the real compiler (`fixtures/svg-shared-root.fixture.tsx`).
 *
 * The server markup is `fixtures/svg-shared-root.ssr.ts`, locked against
 * `renderToString` by `tpl-svg-shared-root-ssr.test.tsx`.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _tpl, _tplNs, hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as F from './fixtures/svg-shared-root.fixture'
import { SSR } from './fixtures/svg-shared-root.ssr'

const SVG_NS = 'http://www.w3.org/2000/svg'
const HTML_NS = 'http://www.w3.org/1999/xhtml'

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  document.body.innerHTML = ''
})

function host(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

/** The namespace of every element with this test id, in document order. */
function nsOf(root: ParentNode, testid: string): string[] {
  return [...root.querySelectorAll(`[data-testid="${testid}"]`)].map((e) => e.namespaceURI ?? 'null')
}

const svg = (n: number): string[] => Array.from({ length: n }, () => SVG_NS)
const html = (n: number): string[] => Array.from({ length: n }, () => HTML_NS)

const props = () => ({ rows: signal(['a', 'b']), on: signal(true), t: 'node' })

/** Each fixture component, the test ids it renders and the namespace each must have. */
const CASES: [keyof typeof SSR, Record<string, string[]>][] = [
  ['Dot', { tip: svg(1) }],
  ['GTitle', { 'g-title': svg(1) }],
  ['LinkBoth', { 'l-svg': svg(1), 'l-html': html(1) }],
  ['TextLinkBoth', { 'tl-svg': svg(1), 'tl-html': html(1) }],
  ['HtmlContentLink', { 'html-content-link': html(1) }],
  ['IconButton', { 'ib-title': svg(1) }],
  ['TitleProp', { 'tp-title': svg(1) }],
  ['IconLink', { 'il-a': svg(1) }],
  ['GroupLink', { 'group-a': svg(1) }],
  ['ShowLink', { 'show-a': svg(1) }],
  ['FOLink', { 'fo-a': html(1) }],
  ['Rows', { 'row-svg': svg(2), 'row-html': html(2) }],
  ['PlainRows', { 'prow-svg': svg(2), 'prow-html': html(2) }],
  ['Shows', { 'show-svg': svg(1), 'show-html': html(1) }],
  ['HoleLink', { 'hole-link': html(1) }],
]

function component(name: string): (p: object) => unknown {
  return (F as unknown as Record<string, (p: object) => unknown>)[name] as (p: object) => unknown
}

describe('a shared-tag root builds in its real parent\'s namespace (compiled, real Chromium)', () => {
  it.each(CASES)('%s: client mount', (name, expected) => {
    const el = host()
    cleanups.push(mount(h(component(name) as never, props()), el))
    for (const [id, ns] of Object.entries(expected)) expect(nsOf(el, id), id).toEqual(ns)
  })

  it.each(CASES)('%s: hydration adopts the server nodes with no mismatch', async (name, expected) => {
    const el = host()
    el.innerHTML = SSR[name] as string
    // The browser's parse of the server markup is the reference.
    for (const [id, ns] of Object.entries(expected)) expect(nsOf(el, id), `server ${id}`).toEqual(ns)
    const server = Object.keys(expected).flatMap((id) => [...el.querySelectorAll(`[data-testid="${id}"]`)])
    const mismatches: string[] = []
    cleanups.push(onHydrationMismatch((ctx) => mismatches.push(`${ctx.type}: ${String(ctx.expected)}/${String(ctx.actual)}`)))
    cleanups.push(hydrateRoot(el, h(component(name) as never, props())))
    await flush()
    expect(mismatches).toEqual([])
    const after = Object.keys(expected).flatMap((id) => [...el.querySelectorAll(`[data-testid="${id}"]`)])
    expect(after).toEqual(server)
    for (const [id, ns] of Object.entries(expected)) expect(nsOf(el, id), id).toEqual(ns)
  })

  it.each([
    ['GroupLink', 'group-a'],
    ['ShowLink', 'show-a'],
  ] as const)('%s: the link and its text have a size', async (name, id) => {
    const mounted = host()
    cleanups.push(mount(h(component(name) as never, null), mounted))
    const hydrated = host()
    hydrated.innerHTML = SSR[name] as string
    cleanups.push(hydrateRoot(hydrated, h(component(name) as never, null)))
    await flush()
    for (const el of [mounted, hydrated]) {
      const link = el.querySelector(`[data-testid="${id}"]`)
      expect(link?.firstElementChild).toBeInstanceOf(SVGTextElement)
      for (const node of [link, link?.firstElementChild]) {
        const box = node?.getBoundingClientRect()
        expect(box?.width).toBeGreaterThan(0)
        expect(box?.height).toBeGreaterThan(0)
      }
    }
  })

  it('the <title> tooltip is an SVGTitleElement inside <circle>', () => {
    const el = host()
    cleanups.push(mount(h(F.Dot, null), el))
    const tip = el.querySelector('[data-testid="tip"]')
    expect(tip).toBeInstanceOf(SVGTitleElement)
    expect(tip?.parentElement?.localName).toBe('circle')
  })
})

describe('placed rows and re-shown children keep their parent\'s namespace', () => {
  it('keyed rows under <svg> and <ul>, after an update and a reorder', async () => {
    const el = host()
    const p = props()
    cleanups.push(mount(h(F.Rows, p), el))
    p.rows.set(['b', 'c', 'a'])
    await flush()
    expect(nsOf(el, 'row-svg')).toEqual(svg(3))
    expect(nsOf(el, 'row-html')).toEqual(html(3))
    p.rows.set(['a', 'c'])
    await flush()
    expect([...el.querySelectorAll('[data-testid="row-svg"]')].map((e) => e.textContent)).toEqual(['a', 'c'])
    expect(nsOf(el, 'row-svg')).toEqual(svg(2))
    expect(nsOf(el, 'row-html')).toEqual(html(2))
  })

  it('keyed rows reordered after hydration', async () => {
    const el = host()
    el.innerHTML = SSR.Rows as string
    const p = props()
    cleanups.push(hydrateRoot(el, h(F.Rows, p)))
    await flush()
    p.rows.set(['c', 'b', 'a'])
    await flush()
    expect(nsOf(el, 'row-svg')).toEqual(svg(3))
    expect(nsOf(el, 'row-html')).toEqual(html(3))
  })

  const krows = (el: ParentNode, id: string) => [...el.querySelectorAll(`[data-testid="${id}"]`)].map((e) => [e.textContent, e.namespaceURI])
  const expectKeyed = (el: ParentNode, keys: string[]): void => {
    for (const id of ['krow', 'krow-group']) expect(krows(el, id), id).toEqual(keys.map((k) => [k, SVG_NS]))
  }

  it.each(['mount', 'hydrateRoot'] as const)('a keyed .map() under <svg>, updated and refilled: %s', async (how) => {
    const el = host()
    const p = props()
    const app = h(F.KeyedRows as never, p)
    if (how === 'hydrateRoot') el.innerHTML = SSR.KeyedRows as string
    const served = [...el.querySelectorAll('a')]
    cleanups.push(how === 'mount' ? mount(app, el) : hydrateRoot(el, app))
    await flush()
    expectKeyed(el, ['a', 'b'])
    if (how === 'hydrateRoot') expect([...el.querySelectorAll('a')]).toEqual(served)
    for (const keys of [['b', 'c', 'a'], [], ['z']]) {
      p.rows.set(keys)
      await flush()
      expectKeyed(el, keys)
    }
  })

  it('<Show> children re-shown under <svg> and <p>', async () => {
    const el = host()
    const p = props()
    cleanups.push(mount(h(F.Shows, p), el))
    p.on.set(false)
    await flush()
    expect(nsOf(el, 'show-svg')).toEqual([])
    p.on.set(true)
    await flush()
    expect(nsOf(el, 'show-svg')).toEqual(svg(1))
    expect(nsOf(el, 'show-html')).toEqual(html(1))
  })

  it('<Show> children re-shown after hydration', async () => {
    const el = host()
    el.innerHTML = SSR.Shows as string
    const p = props()
    cleanups.push(hydrateRoot(el, h(F.Shows, p)))
    await flush()
    p.on.set(false)
    await flush()
    p.on.set(true)
    await flush()
    expect(nsOf(el, 'show-svg')).toEqual(svg(1))
    expect(nsOf(el, 'show-html')).toEqual(html(1))
  })
})

describe('a placed root mounted outside a synchronous pass', () => {
  it('a late mount into an existing <svg> reads its namespace', () => {
    const el = host()
    const s = document.createElementNS(SVG_NS, 'svg')
    el.appendChild(s)
    cleanups.push(mount(h(F.Link, { id: 'late-svg', label: 'x' }), s))
    expect(nsOf(el, 'late-svg')).toEqual(svg(1))
  })

  it('a mount into a detached <svg>, attached afterwards', () => {
    const s = document.createElementNS(SVG_NS, 'svg')
    cleanups.push(mount(h(F.Link, { id: 'detached-svg', label: 'x' }), s))
    const el = host()
    el.appendChild(s)
    expect(nsOf(el, 'detached-svg')).toEqual(svg(1))
  })

  it('one component, one template string: HTML and SVG builds are cached apart', () => {
    const a = host()
    cleanups.push(mount(h(F.Link, { id: 'c-html-1', label: 'x' }), a))
    const s = document.createElementNS(SVG_NS, 'svg')
    a.appendChild(s)
    cleanups.push(mount(h(F.Link, { id: 'c-svg', label: 'x' }), s))
    const b = host()
    cleanups.push(mount(h(F.Link, { id: 'c-html-2', label: 'x' }), b))
    expect(nsOf(a, 'c-html-1')).toEqual(html(1))
    expect(nsOf(a, 'c-svg')).toEqual(svg(1))
    expect(nsOf(b, 'c-html-2')).toEqual(html(1))
  })
})

describe('an HTML element under a shared tag inside <svg> (one template)', () => {
  it('stays inside the SVG <a>, as h() builds it', () => {
    const el = host()
    cleanups.push(mount(h(F.NestedBreakout, null), el))
    const a = el.querySelector('[data-testid="nb-a"]')
    expect(a?.namespaceURI).toBe(SVG_NS)
    expect(el.querySelector('[data-testid="nb-span"]')?.parentElement).toBe(a)
  })
})

describe('a root that ends SVG content in the parser', () => {
  it('<font color> under <svg> is rendered as an HTML element, with the warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const el = host()
      cleanups.push(mount(h(F.FontInSvg, null), el))
      const font = el.querySelector('svg > [data-testid="font-color"]')
      expect(font?.textContent).toBe('x')
      expect(font?.namespaceURI).toBe(HTML_NS)
      expect(String(warn.mock.calls[0]?.[0])).toContain('ends foreign content')
    } finally {
      warn.mockRestore()
    }
  })
})

describe('_tpl warns in development when a literal <svg> / <math> root lost an HTML element', () => {
  it('a hand-written <svg><a><span> template warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // Parsed when `_tpl` first sees the string (one cache entry per string).
      expect(_tpl('<svg><a href="#w"><span>warn-svg-a</span></a></svg>', () => null)).toBeDefined()
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('[Pyreon] _tpl: an HTML element in this SVG template')
    } finally {
      warn.mockRestore()
    }
  })

  it('a well-formed template does not warn, a trailing space or comment included', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(_tpl('<svg><a href="#ok"><text>ok-svg-a</text></a></svg>', () => null)).toBeDefined()
      expect(_tpl('<div><p>ok-html</p><span>x</span></div>', () => null)).toBeDefined()
      expect(_tpl('<svg data-q="trailing-space"><circle></circle></svg> ', () => null)).toBeDefined()
      expect(_tpl('<math data-q="trailing-comment"><mi>x</mi></math><!--c-->', () => null)).toBeDefined()
      expect(_tplNs('<g data-q="wrapped-trailing"></g><!--c-->', () => null, 2)).toBeDefined()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })
})

describe('the h() path, for parity', () => {
  it('a component rooted at <title> inside <circle> is SVG', () => {
    const HTip = () => h('title', { 'data-testid': 'tip' }, 'hello')
    const el = host()
    cleanups.push(mount(h('svg', null, h('circle', null, h(HTip, null))), el))
    expect(nsOf(el, 'tip')).toEqual(svg(1))
  })

  it('an HTML <span> under an SVG <a> is kept in place', () => {
    const el = host()
    cleanups.push(mount(h('svg', null, h('a', { 'data-testid': 'a' }, h('span', { 'data-testid': 's' }, 'x'))), el))
    expect(el.querySelector('[data-testid="s"]')?.parentElement).toBe(el.querySelector('[data-testid="a"]'))
  })
})

/** Run `fn` and count the runtime's dev counters it hits. */
async function counted(fn: () => void): Promise<Record<string, number>> {
  const g = globalThis as { __pyreon_count__?: ((k: string, n?: number) => void) | undefined }
  const prev = g.__pyreon_count__
  const counts: Record<string, number> = {}
  g.__pyreon_count__ = (k, n = 1) => {
    counts[k] = (counts[k] ?? 0) + n
  }
  try {
    fn()
    await flush()
  } finally {
    g.__pyreon_count__ = prev
  }

  return counts
}

const FAST_PATH_KEYS = ['runtime.mountChild', 'runtime.tpl.adopt', 'runtime.tpl.adoptSameShape', 'runtime.mountFor.hydrateAdopt']

function pick(counts: Record<string, number>): Record<string, number> {
  return Object.fromEntries(FAST_PATH_KEYS.map((k) => [k, counts[k] ?? 0]))
}

describe('placed <For> rows stay on the keyed fast paths', () => {
  it('client mount: placed rows are inserted directly, as unflagged rows are', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => `r${i}`)
    const placed = await counted(() => {
      cleanups.push(mount(h(F.Rows, { rows: signal(rows) }), host()))
    })
    const plain = await counted(() => {
      cleanups.push(mount(h(F.PlainRows, { rows: signal(rows) }), host()))
    })
    // Falling off the direct insert sends every row through `mountChild`.
    expect(pick(placed)).toEqual(pick(plain))
    expect(nsOf(document.body, 'row-svg')).toEqual(svg(20))
    expect(nsOf(document.body, 'row-html')).toEqual(html(20))
  })

  it('hydration: placed rows consume the row arm and replay its plan, as unflagged rows do', async () => {
    const run = async (name: 'Rows' | 'PlainRows') => {
      const el = host()
      el.innerHTML = SSR[name] as string
      return counted(() => {
        cleanups.push(hydrateRoot(el, h(component(name) as never, props())))
      })
    }
    const placed = pick(await run('Rows'))
    const plain = pick(await run('PlainRows'))
    expect(placed).toEqual(plain)
    expect(placed['runtime.tpl.adopt']).toBeGreaterThan(0)
  })
})

describe('an element built for one parent and inserted into another', () => {
  it('stays what it is, with a warning in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      // Called where nothing is mounted: HTML.
      const item = _tplNs('<a href="#w">x</a>', () => null, 64)
      cleanups.push(mount(item as never, host()))
      expect(warn).not.toHaveBeenCalled()
      const s = document.createElementNS(SVG_NS, 'svg')
      host().appendChild(s)
      cleanups.push(mount(item as never, s))
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('Use the component as JSX')
      expect(item.el.namespaceURI).toBe(HTML_NS)
    } finally {
      warn.mockRestore()
    }
  })
})
