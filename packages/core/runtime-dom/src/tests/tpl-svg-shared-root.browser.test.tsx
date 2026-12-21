/**
 * REAL-CHROMIUM lock for #5285: a tag HTML shares with SVG (`<a>`, `<title>`,
 * `<script>`, `<style>`, `<font>`) builds the namespace `h()` and the HTML
 * parser give it, through the real compiler (`fixtures/svg-shared-root.fixture.tsx`).
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _tpl, hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  Dot,
  HoleLink,
  HtmlContentLink,
  HtmlTextLink,
  NestedBreakout,
  ShowLink,
  SvgContent,
  SvgTextLink,
} from './fixtures/svg-shared-root.fixture'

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

function nsOf(root: ParentNode, testid: string): string | null | undefined {
  return root.querySelector(`[data-testid="${testid}"]`)?.namespaceURI
}

describe('a component rooted at a tag HTML shares with SVG (compiled, real Chromium)', () => {
  it('an SVG tooltip rooted at <title> inside <circle> is an SVG <title>', () => {
    const el = host()
    cleanups.push(mount(h(Dot, null), el))
    const tip = el.querySelector('[data-testid="tip"]')!
    expect(tip.namespaceURI).toBe(SVG_NS)
    expect(tip).toBeInstanceOf(SVGTitleElement)
    expect(tip.parentElement?.localName).toBe('circle')
  })

  it('hydrating the tooltip adopts the server <title> with no mismatch', () => {
    const el = host()
    el.innerHTML = '<svg data-testid="dot"><circle cx="5" cy="5" r="4"><title data-testid="tip">hello</title></circle></svg>'
    const serverTip = el.querySelector('[data-testid="tip"]')
    const mismatches: string[] = []
    cleanups.push(onHydrationMismatch((ctx) => mismatches.push(`${ctx.type}: ${String(ctx.expected)}`)))
    cleanups.push(hydrateRoot(el, h(Dot, null)))
    expect(mismatches).toEqual([])
    expect(el.querySelector('[data-testid="tip"]')).toBe(serverTip)
  })

  it('a text-only <a> root follows its parent: SVG inside <svg>, HTML inside <p>', () => {
    const s = host()
    cleanups.push(mount(h(SvgTextLink, null), s))
    expect(nsOf(s, 'text-link')).toBe(SVG_NS)
    const p = host()
    cleanups.push(mount(h(HtmlTextLink, null), p))
    expect(nsOf(p, 'text-link')).toBe(HTML_NS)
  })

  it('an <a> root whose content is SVG is SVG', () => {
    const el = host()
    cleanups.push(mount(h(SvgContent, null), el))
    expect(nsOf(el, 'svg-content-link')).toBe(SVG_NS)
    expect(el.querySelector('text')?.namespaceURI).toBe(SVG_NS)
  })

  it('an <a> root whose content is HTML is HTML', () => {
    const el = host()
    cleanups.push(mount(h(HtmlContentLink, null), el))
    expect(nsOf(el, 'html-content-link')).toBe(HTML_NS)
  })

  it('a shared-tag root built as a component child under <svg> is SVG', () => {
    const el = host()
    cleanups.push(mount(h(ShowLink, { on: () => true }), el))
    expect(nsOf(el, 'show-link')).toBe(SVG_NS)
  })

  it('a shared-tag root in a hole under an HTML element stays HTML', () => {
    const el = host()
    const on = signal(true)
    cleanups.push(mount(h(HoleLink, { on }), el))
    expect(nsOf(el, 'hole-link')).toBe(HTML_NS)
  })
})

describe('an HTML element under a shared tag inside <svg> (one template)', () => {
  it('stays inside the SVG <a>, as h() builds it', () => {
    const el = host()
    cleanups.push(mount(h(NestedBreakout, null), el))
    const a = el.querySelector('[data-testid="nb-a"]')!
    expect(a.namespaceURI).toBe(SVG_NS)
    expect(el.querySelector('[data-testid="nb-span"]')?.parentElement).toBe(a)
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

  it('a well-formed flagless template does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(_tpl('<svg><a href="#ok"><text>ok-svg-a</text></a></svg>', () => null)).toBeDefined()
      expect(_tpl('<div><p>ok-html</p><span>x</span></div>', () => null)).toBeDefined()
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
    expect(nsOf(el, 'tip')).toBe(SVG_NS)
  })

  it('an HTML <span> under an SVG <a> is kept in place', () => {
    const el = host()
    cleanups.push(mount(h('svg', null, h('a', { 'data-testid': 'a' }, h('span', { 'data-testid': 's' }, 'x'))), el))
    expect(el.querySelector('[data-testid="s"]')?.parentElement).toBe(el.querySelector('[data-testid="a"]'))
  })
})
