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
import * as server from '@pyreon/runtime-server'
import { HANDLER_NAME_CASES, IMAGE_VALUE_CASES, URL_SITES, URL_VALUE_CASES } from '@pyreon/test-utils/url-guard-cases'
import type { UrlSite, UrlValueCase } from '@pyreon/test-utils/url-guard-cases'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _setAttr, mount } from '../index'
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

  return match === null ? null : (match[1] ?? '').replaceAll('&quot;', '"').replaceAll('&amp;', '&')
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
      `${lowered}\nreturn { COMPILED_SITES, Literals, LITERALS_WRITTEN }`,
    )(h, Fragment, ...helpers.map(([, value]) => value)) as {
      COMPILED_SITES: Record<string, (props: { v: () => unknown }) => unknown>
      Literals: () => unknown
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

    it(`${backend}: constants`, async () => {
      const html = await server.renderToString(h(fixture.Literals as never, null))
      const got: Record<string, string | null> = {}
      for (const id of Object.keys(fixture.LITERALS_WRITTEN)) {
        const tag = (new RegExp(`<\\w+ [^>]*id="${id}"[^>]*>`).exec(html) as RegExpExecArray)[0]
        got[id] = attrIn(tag.toLowerCase(), 'onclick') ?? attrIn(tag, 'href') ?? attrIn(tag, 'src')
      }
      expect(got).toEqual(fixture.LITERALS_WRITTEN)
    })
  }
})
