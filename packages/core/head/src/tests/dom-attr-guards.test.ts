/**
 * The client twin of `ssr-attr-guards`. `syncDom` writes the same tags the
 * serializer refuses, through three paths — a newly created tag, a patched
 * existing tag, and the `<html>`/`<body>` attribute sync — and each one calls
 * `headAttrs` for its own reason: an unsafe name reaches `setAttribute`,
 * which THROWS on a structurally-invalid name and takes the whole head sync
 * down, and a handler name would install a live listener rather than merely
 * printing a byte the server had refused.
 */
import { HANDLER_NAMES, ORDINARY_ON_NAMES } from '@pyreon/test-utils/url-guard-cases'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeadContextValue, HeadTag } from '../context'
import { syncDom } from '../dom'
import { serializeHead } from '../ssr'

const tag = (t: string, props: Record<string, string>, key = `${t}:1`): HeadTag =>
  ({ tag: t, props, key }) as unknown as HeadTag

const ctx = (tags: HeadTag[], htmlAttrs?: Record<string, string>): HeadContextValue =>
  ({
    resolve: () => tags,
    resolveTitleTemplate: () => undefined,
    resolveHtmlAttrs: () => htmlAttrs ?? {},
    resolveBodyAttrs: () => ({}),
  }) as unknown as HeadContextValue

describe('syncDom attribute guard', () => {
  beforeEach(() => {
    document.head.innerHTML = ''
    for (const a of [...document.documentElement.attributes]) {
      document.documentElement.removeAttribute(a.name)
    }
  })

  it('refuses an unsafe attribute on a NEWLY created tag', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => syncDom(ctx([tag('meta', { name: 'ok', onclick: 'alert(1)' })]))).not.toThrow()
    const el = document.head.querySelector('meta')
    expect(el?.getAttribute('name')).toBe('ok')
    expect(el?.hasAttribute('onclick')).toBe(false)
    warn.mockRestore()
  })

  it('writes the same names as the server on a tag and on <html>', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const attrs = Object.fromEntries([...HANDLER_NAMES, ...ORDINARY_ON_NAMES].map((name) => [name, 'x']))
    const meta = tag('meta', { name: 'ok', ...attrs })
    syncDom(ctx([meta], attrs))
    for (const el of [document.head.querySelector('meta')!, document.documentElement]) {
      expect(el.getAttributeNames().filter((n) => n.startsWith('on')).sort()).toEqual([...ORDINARY_ON_NAMES].sort())
    }
    const html = serializeHead([meta])
    expect([...html.matchAll(/ (on[a-z]+)=/g)].map((m) => m[1]).sort()).toEqual([...ORDINARY_ON_NAMES].sort())
    warn.mockRestore()
  })

  it('refuses an unsafe attribute when PATCHING an existing tag', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    syncDom(ctx([tag('meta', { name: 'ok' })]))
    syncDom(ctx([tag('meta', { name: 'ok', onerror: 'alert(1)' })]))
    const el = document.head.querySelector('meta')
    expect(el?.getAttribute('name')).toBe('ok')
    expect(el?.hasAttribute('onerror')).toBe(false)
    warn.mockRestore()
  })

  it('REMOVES a URL whose new value is refused, as a fresh render of the same tag writes it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    syncDom(ctx([tag('link', { rel: 'x', href: '/a.css' })]))
    syncDom(ctx([tag('link', { rel: 'x', href: 'javascript:void 0' })]))
    const el = document.head.querySelector('link')
    expect(el?.getAttribute('rel')).toBe('x')
    expect(el?.hasAttribute('href')).toBe(false)
    warn.mockRestore()
  })

  it('writes attributes only: a DOM property name never replaces the tag', () => {
    syncDom(ctx([tag('meta', { name: 'ok' })]))
    const el = document.head.querySelector('meta')
    for (const name of ['outerHTML', 'outerText', 'innerHTML']) syncDom(ctx([tag('meta', { name: 'ok', [name]: '<i>x</i>' })]))
    expect(document.head.querySelector('meta')).toBe(el)
    expect(document.head.childElementCount).toBe(1)
    expect(el?.childElementCount).toBe(0)
  })

  it('refuses an unsafe attribute in the <html> attribute sync', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => syncDom(ctx([], { lang: 'en', onclick: 'alert(1)' }))).not.toThrow()
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    expect(document.documentElement.hasAttribute('onclick')).toBe(false)
    warn.mockRestore()
  })
})
