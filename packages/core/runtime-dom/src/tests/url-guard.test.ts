/**
 * The URL and handler-name guard on the SERVER and on the client, from one
 * table (`@pyreon/test-utils/url-guard-cases`): both renderers, `h()` and
 * compiled output, write the same text or no attribute. The client half runs
 * again in Chromium, `url-guard.browser.test.tsx`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformJSX, transformJSX_JS } from '@pyreon/compiler'
import { Fragment, h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import {
  HANDLER_NAME_CASES,
  IMAGE_VALUE_CASES,
  LINK_URL_PARTS,
  NAME_SPELLINGS,
  SPELLING_SITES,
  URL_SITES,
  URL_VALUE_CASES,
} from '@pyreon/test-utils/url-guard-cases'
import type { UrlSite, UrlValueCase } from '@pyreon/test-utils/url-guard-cases'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _applyProps, _setAttr, mount } from '../index'
import { ELEMENT_REPLACING_PROPS, REPLACING_PROP_WRITES } from './replacing-prop-writes'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

const IMAGE_SITES: readonly UrlSite[] = [
  { tag: 'img', prop: 'src', attr: 'src' },
  { tag: 'video', prop: 'poster', attr: 'poster' },
]

/** `attr`'s text in `html`, or `null` when no tag has it. */
function attrIn(html: string, attr: string): string | null {
  const match = new RegExp(`\\s${attr}(?:="([^"]*)")?(?=[\\s/>])`).exec(html)

  return match === null
    ? null
    : (match[1] ?? '').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

const vnode = ({ tag, prop, svg }: UrlSite, value: unknown): VNodeChild => {
  const el = h(tag, { [prop]: value } as never)

  return svg ? h('svg', null, el) : el
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Each sink writes one value and reports the attribute's text. */
const SINKS: Record<string, (site: UrlSite, value: unknown) => string | null | Promise<string | null>> = {
  'server h()': async (site, value) => attrIn(await server.renderToString(vnode(site, value) as never), site.attr),
  'server compiled': ({ tag, prop, attr }, value) =>
    attrIn(`<${tag}${prop === attr ? server._ssrAttrUrl(tag, prop, value) : server._ssrAttr(tag, prop, value)}>`, attr),
  'client h()': ({ tag, ...site }, value) => {
    // Detached, so no element here loads anything.
    const container = document.createElement('div')
    mount(vnode({ tag, ...site }, value), container)

    return (container.querySelector(tag) as Element).getAttribute(site.attr)
  },
  'client compiled': ({ tag, prop, attr, svg }, value) => {
    const el = svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag)
    _setAttr(el, prop, value)

    return el.getAttribute(attr)
  },
}

async function runTable(sites: readonly UrlSite[], cases: readonly UrlValueCase[]): Promise<void> {
  for (const site of sites) {
    for (const { name, make, written } of cases) {
      for (const [sink, write] of Object.entries(SINKS)) {
        const { value, conversions } = make()
        const label = `${sink}: ${name} on <${site.tag} ${site.prop}>`
        expect(await write(site, value), label).toBe(written)
        if (conversions !== null) expect(conversions(), `${label}, conversions`).toBe(1)
      }
    }
  }
}

describe('one URL guard for the server and the client', () => {
  for (const site of URL_SITES) {
    it(`${site.svg ? 'svg ' : ''}<${site.tag} ${site.prop}> is written the same by every sink`, () =>
      runTable([site], URL_VALUE_CASES))
  }

  it('an image element may load a data image, and nothing else from a data URL', () =>
    runTable(IMAGE_SITES, IMAGE_VALUE_CASES))

  it('a value a function returns is judged like the value itself', () =>
    runTable(
      [{ tag: 'a', prop: 'href', attr: 'href' }],
      URL_VALUE_CASES.map((c) => ({
        ...c,
        make: () => {
          const { value, conversions } = c.make()

          return { value: () => value, conversions }
        },
      })),
    ))
})

describe('one handler-name guard for the server and the client', () => {
  for (const { name, written } of HANDLER_NAME_CASES) {
    it(`${name} is ${written ? 'an ordinary attribute' : 'never written'}`, async () => {
      const site: UrlSite = { tag: 'img', prop: name, attr: name.toLowerCase() }
      const expected = written ? 'x' : null
      expect(await SINKS['server h()']!(site, 'x')).toBe(expected)
      expect(attrIn(`<img${server._ssrAttrGen(name, 'x')}>`.toLowerCase(), site.attr)).toBe(expected)
      expect(SINKS['client h()']!(site, 'x')).toBe(expected)
      expect(SINKS['client compiled']!(site, 'x')).toBe(expected)
    })
  }
})

/** The names of the attributes on the first `<tag>` of `html`. */
function namesIn(html: string, tag: string): string[] {
  const attrs = new RegExp(`<${tag}((?:\\s+[^\\s=>]+(?:="[^"]*")?)*)`).exec(html)?.[1] ?? ''

  return [...attrs.matchAll(/([^\s=]+)(?:="[^"]*")?/g)].map(([, name]) => name as string)
}

describe('a name in another case is judged like the attribute, by every sink', () => {
  for (const { tag, svg } of SPELLING_SITES) {
    it.each(NAME_SPELLINGS)(`${svg ? 'svg ' : ''}<${tag} $name>`, async ({ name, attr, url }) => {
      const sinks: Record<string, (value: unknown) => string[] | Promise<string[]>> = {
        'server h()': async (value) => namesIn(await server.renderToString(vnode({ tag, prop: name, attr: '', ...(svg && { svg }) }, value) as never), tag),
        'server compiled': (value) => namesIn(`<${tag}${server._ssrAttr(tag, name, value)}>`, tag),
        'client h()': (value) => {
          const container = document.createElement('div')
          mount(vnode({ tag, prop: name, attr: '', ...(svg && { svg }) }, value), container)

          return (container.querySelector(tag) as Element).getAttributeNames()
        },
        'client compiled': (value) => {
          const el = svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag)
          _setAttr(el, name, value)

          return el.getAttributeNames()
        },
      }
      for (const [sink, write] of Object.entries(sinks)) {
        const written = await write('/ok')
        expect(written, sink).toEqual(attr === null ? [] : [attr])
        expect(await write('javascript:void 0'), sink).toEqual(url ? [] : written)
      }
    })
  }
})

describe('one state gives one result', () => {
  it('a URL that becomes a refused one is absent, like in the server markup for that state', async () => {
    const href = signal<unknown>('/before')
    const container = document.createElement('div')
    mount(h('a', { href: () => href() } as never), container)
    const direct = document.createElement('a')
    for (const { name, make } of URL_VALUE_CASES) {
      href.set('/before')
      _setAttr(direct, 'href', '/before')
      const { value } = make()
      href.set(value)
      _setAttr(direct, 'href', make().value)
      const html = attrIn(await server.renderToString(h('a', { href: make().value } as never)), 'href')
      expect(container.querySelector('a')!.getAttribute('href'), name).toBe(html)
      expect(direct.getAttribute('href'), name).toBe(html)
    }
  })

  it("a part of a link's URL is an attribute, and leaves href alone", async () => {
    for (const tag of ['a', 'area']) {
      for (const part of LINK_URL_PARTS) {
        const props = { href: 'x:1', [part]: '80' }
        const container = document.createElement('div')
        mount(h(tag, props as never), container)
        const el = container.firstElementChild as Element
        const html = await server.renderToString(h(tag, props as never))
        expect(el.getAttribute('href'), `${tag} ${part}`).toBe('x:1')
        expect(el.getAttribute(part), `${tag} ${part}`).toBe(attrIn(html, part))
        expect(attrIn(html, part)).toBe('80')
      }
    }
  })

  it('a function under a handler name is not called', async () => {
    const fn = vi.fn(() => 'x')
    const getter = Object.defineProperty({}, 'onclick', { get: () => fn, enumerable: true, configurable: true })
    for (const props of [{ onclick: fn }, { ONCLICK: fn }, getter]) {
      const container = document.createElement('div')
      mount(h('button', props as never), container)
      _applyProps(document.createElement('button'), props as never)
      expect(container.innerHTML).toBe('<button></button>')
      expect(await server.renderToString(h('button', props as never))).toBe('<button></button>')
    }
    expect(fn).not.toHaveBeenCalled()
  })

  it('a handler behind a getter is attached once and calls the current one', () => {
    const [first, second] = [vi.fn(), vi.fn()]
    let current: unknown = first
    const props = Object.defineProperty({}, 'onClick', { get: () => current, enumerable: true, configurable: true })
    const container = document.createElement('div')
    document.body.append(container)
    mount(h('button', props as never), container)
    const button = container.querySelector('button')!
    button.click()
    current = second
    button.click()
    current = undefined
    button.click()
    container.remove()
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1])
  })
})

describe('a TrustedScriptURL', () => {
  class TrustedScriptURL {
    constructor(private text: string) {}

    toString(): string {
      return this.text
    }
  }
  const scope = globalThis as { trustedTypes?: unknown }
  beforeEach(() => {
    scope.trustedTypes = { isScriptURL: (value: unknown) => value instanceof TrustedScriptURL }
  })
  afterEach(() => {
    delete scope.trustedTypes
  })

  it('is written as the object it is, when its text is allowed', () => {
    const setAttribute = vi.spyOn(Element.prototype, 'setAttribute')
    const trusted = new TrustedScriptURL('/ok.js')
    _setAttr(document.createElement('embed'), 'src', trusted)
    expect(setAttribute.mock.calls.at(-1)).toEqual(['src', trusted])
    expect(setAttribute.mock.calls.at(-1)![1]).toBe(trusted)
  })

  it('is refused by its text, like any value', () => {
    const el = document.createElement('embed')
    _setAttr(el, 'src', new TrustedScriptURL('javascript:void 0'))
    expect(el.hasAttribute('src')).toBe(false)
  })
})

describe('a prop never replaces the element it is on', () => {
  for (const name of ELEMENT_REPLACING_PROPS) {
    it(`${name}: the server leaves it out`, async () => {
      for (const value of ['<i>other</i>', () => '<i>other</i>', true]) {
        expect(await server.renderToString(h('p', { [name]: value } as never, 'text'))).toBe('<p>text</p>')
        expect(server._ssrAttr('p', name, value)).toBe('')
      }
    })

    for (const [label, write] of Object.entries(REPLACING_PROP_WRITES)) {
      it(`${name}: ${label} keeps the element`, () => {
        const container = document.createElement('div')
        write(container, name)
        expect(container.querySelector('#own')?.outerHTML).toBe('<p id="own">text</p>')
        expect(container.childElementCount).toBe(1)
      })
    }
  }
})

describe('compiled server output, from the source the browser test mounts', () => {
  const source = readFileSync(join(import.meta.dirname, 'fixtures/url-attrs.fixture.tsx'), 'utf8')
  const helpers = Object.entries(server).filter(([name]) => name.startsWith('_ssr') || name.startsWith('_esc'))

  for (const [backend, transform] of [
    ['JS backend', transformJSX_JS],
    // The native binary when it is built, which it is in CI.
    ['default backend', transformJSX],
  ] as const) {
    const { code } = transform(source, 'url-attrs.fixture.tsx', { ssr: true, ssrTemplate: true })
    const lowered = transformSync(code.replace(/^import\s+.*$/gm, '').replace(/^export const /gm, 'const '), {
      loader: 'tsx',
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
    }).code
    // oxlint-disable-next-line no-new-func
    const fixture = new Function(
      'h',
      'Fragment',
      ...helpers.map(([name]) => name),
      `${lowered}\nreturn { COMPILED_SITES, COMPILED_SPELLINGS, LITERALS, LITERALS_WRITTEN }`,
    )(h, Fragment, ...helpers.map(([, value]) => value)) as {
      COMPILED_SITES: Record<string, (props: { v: () => unknown }) => unknown>
      COMPILED_SPELLINGS: Record<string, (props: { v: () => unknown }) => unknown>
      LITERALS: Record<string, () => unknown>
      LITERALS_WRITTEN: Record<string, string | null>
    }

    it(`${backend}: every site`, async () => {
      for (const [site, component] of Object.entries(fixture.COMPILED_SITES)) {
        const attr = (site.split(' ').at(-1) as string).toLowerCase()
        for (const { name, make, written } of URL_VALUE_CASES) {
          const { value, conversions } = make()
          const html = await server.renderToString(h(component as never, { v: () => value } as never))
          expect(attrIn(html, attr), `${name} on ${site}`).toBe(written)
          if (conversions !== null) expect(conversions(), `${name} on ${site}, conversions`).toBe(1)
        }
      }
    })

    it(`${backend}: every spelling`, async () => {
      const attributes = NAME_SPELLINGS.flatMap(({ attr }) => attr ?? [])
      for (const [site, component] of Object.entries(fixture.COMPILED_SPELLINGS)) {
        const tag = site.split(' ').at(-1) as string
        const names = async (value: string): Promise<string[]> =>
          namesIn(await server.renderToString(h(component as never, { v: () => value } as never)), tag)
        expect(await names('/ok'), site).toEqual(attributes)
        expect(await names('javascript:void 0'), site).toEqual(['xlinkhref'])
      }
    })

    it(`${backend}: constants`, async () => {
      const got: Record<string, string | null> = {}
      for (const [id, component] of Object.entries(fixture.LITERALS)) {
        const html = await server.renderToString(h(component as never, null))
        got[id] = attrIn(html.toLowerCase(), 'onclick') ?? attrIn(html, 'href') ?? attrIn(html, 'src')
      }
      expect(got).toEqual(fixture.LITERALS_WRITTEN)
    })
  }
})
