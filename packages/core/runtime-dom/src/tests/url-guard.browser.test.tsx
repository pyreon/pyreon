/**
 * The client half of the URL and handler-name guard in a real browser, from
 * the table `url-guard.test.ts` runs against both renderers. Chromium parses
 * and reflects these attributes itself, and compiles a handler attribute,
 * which happy-dom does not; the compiled components come from the real
 * transform.
 */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import {
  HANDLER_NAME_CASES,
  IMAGE_VALUE_CASES,
  LINK_URL_PARTS,
  NAME_SPELLINGS,
  SPELLING_SITES,
  URL_SITES,
  URL_VALUE_CASES,
} from '@pyreon/test-utils/url-guard-cases'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _applyProps, _setAttr, hydrateRoot, mount } from '../index'
import { COMPILED_SITES, COMPILED_SPELLINGS, LITERALS, LITERALS_WRITTEN } from './fixtures/url-attrs.fixture'
import { ELEMENT_REPLACING_PROPS, REPLACING_PROP_WRITES } from './replacing-prop-writes'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Mounts into a detached element: nothing here navigates or loads. */
function mountDetached(node: VNodeChild): HTMLElement {
  const container = document.createElement('div')
  mount(node, container)

  return container
}

const SVG_NS = 'http://www.w3.org/2000/svg'

describe('the URL guard in Chromium', () => {
  for (const { tag, prop, attr, svg } of URL_SITES) {
    it(`h(): ${svg ? 'svg ' : ''}<${tag} ${prop}>`, () => {
      for (const { name, make, written } of URL_VALUE_CASES) {
        const { value, conversions } = make()
        const el = h(tag, { [prop]: value } as never)
        const container = mountDetached(svg ? h('svg', null, el) : el)
        expect((container.querySelector(tag) as Element).getAttribute(attr), name).toBe(written)
        if (conversions !== null) expect(conversions(), `${name}, conversions`).toBe(1)
      }
    })

    it(`_setAttr: ${svg ? 'svg ' : ''}<${tag} ${prop}>`, () => {
      for (const { name, make, written } of URL_VALUE_CASES) {
        const { value, conversions } = make()
        const el = svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag)
        _setAttr(el, prop, value)
        expect(el.getAttribute(attr), name).toBe(written)
        if (conversions !== null) expect(conversions(), `${name}, conversions`).toBe(1)
      }
    })
  }

  for (const [site, component] of Object.entries(COMPILED_SITES)) {
    const attr = (site.split(' ').at(-1) as string).toLowerCase()
    const tag = site.split(' ').at(-2) as string

    it(`compiled: ${site}, first value and update`, () => {
      for (const { name, make, written } of URL_VALUE_CASES) {
        const first = make()
        const initial = mountDetached(h(component as never, { v: () => first.value } as never))
        expect((initial.querySelector(tag) as Element).getAttribute(attr), name).toBe(written)

        // An update gives what a first write gives: a refused value removes the attribute.
        const { value, conversions } = make()
        const v = signal<{ value: unknown }>({ value: '/before' })
        const updated = mountDetached(h(component as never, { v: () => v().value } as never))
        v.set({ value })
        expect((updated.querySelector(tag) as Element).getAttribute(attr), `${name}, update`).toBe(written)
        if (conversions !== null) expect(conversions(), `${name}, conversions`).toBe(1)
      }
    })
  }

  it('compiled constants', () => {
    const got: Record<string, string | null> = {}
    for (const [id, component] of Object.entries(LITERALS)) {
      const el = mountDetached(h(component as never, null)).firstElementChild?.firstElementChild as Element
      got[id] = el.getAttribute('onclick') ?? el.getAttribute('href') ?? el.getAttribute('src')
    }
    expect(got).toEqual(LITERALS_WRITTEN)
  })

  it('an image element may load a data image, and nothing else from a data URL', () => {
    for (const { name, make, written } of IMAGE_VALUE_CASES) {
      const img = document.createElement('img')
      _setAttr(img, 'src', make().value)
      expect(img.getAttribute('src'), name).toBe(written)
      const container = mountDetached(h('img', { src: make().value } as never))
      expect((container.querySelector('img') as Element).getAttribute('src'), name).toBe(written)
    }
  })

  it('a link the guard let through points where the text says', () => {
    const container = mountDetached(h('a', { href: ['/a', '/b'] } as never))
    expect(query(container, 'a').href).toBe(`${location.origin}/a,/b`)
  })
})

describe("the parts of a link's URL in Chromium", () => {
  it.each(['a', 'area'])('<%s>: each is an attribute, and href stays what the guard allowed', (tag) => {
    for (const part of LINK_URL_PARTS) {
      const props = { href: 'x:1', [part]: '80' }
      const spread = document.createElement(tag)
      _applyProps(spread, props as never)
      const hydrated = document.createElement('div')
      hydrated.innerHTML = `<${tag} href="x:1" ${part}="80"></${tag}>`
      hydrateRoot(hydrated, h(tag, props as never))
      for (const el of [mountDetached(h(tag, props as never)).firstElementChild, spread, hydrated.firstElementChild]) {
        expect(el?.getAttribute('href'), part).toBe('x:1')
        expect(el?.getAttribute(part), part).toBe('80')
      }
    }
  })
})

// A page that enforces Trusted Types, in a frame: the rule follows the document an element belongs to.
describe.runIf('trustedTypes' in globalThis)('a TrustedScriptURL where Trusted Types are enforced', () => {
  let frame: HTMLIFrameElement
  let trusted: (url: string) => unknown
  beforeEach(async () => {
    frame = document.createElement('iframe')
    frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'">`
    await new Promise((loaded) => {
      frame.addEventListener('load', loaded, { once: true })
      document.body.append(frame)
    })
    const { trustedTypes } = frame.contentWindow as unknown as {
      trustedTypes: { createPolicy(name: string, rules: object): { createScriptURL(url: string): unknown } }
    }
    const policy = trustedTypes.createPolicy('test', { createScriptURL: (url: string) => url })
    trusted = (url) => policy.createScriptURL(url)
  })
  afterEach(() => frame.remove())

  it.each([
    ['a prop', _applyProps],
    ['_setAttr', (el: Element, { src }: { src: unknown }) => _setAttr(el, 'src', src)],
  ] as const)('%s sets it on a script, and a string is the browser’s to refuse', (_path, write) => {
    const script = (): HTMLScriptElement => (frame.contentDocument as Document).createElement('script')
    // Every engine words the error its own way; its type is the standard's.
    const text = script()
    expect(() => write(text, { src: '/ok.js' } as never)).toThrow(expect.objectContaining({ name: 'TypeError' }))
    expect(text.hasAttribute('src')).toBe(false)
    const allowed = script()
    write(allowed, { src: trusted('/ok.js') } as never)
    expect(allowed.getAttribute('src')).toBe('/ok.js')
    const refused = script()
    write(refused, { src: trusted('javascript:void 0') } as never)
    expect(refused.hasAttribute('src')).toBe(false)
  })
})

describe('custom elements in Chromium', () => {
  class UrlCard extends HTMLElement {
    received: unknown = 'none'

    set src(value: unknown) {
      this.received = value
    }

    get src(): unknown {
      return this.received
    }
  }
  if (!customElements.get('url-card')) customElements.define('url-card', UrlCard)

  const viaH = (value: unknown): UrlCard =>
    mountDetached(h('url-card', { src: value } as never)).firstElementChild as UrlCard
  const viaSetAttr = (value: unknown): UrlCard => {
    const el = document.createElement('url-card') as UrlCard
    _setAttr(el, 'src', value)

    return el
  }

  it.each([
    ['h()', viaH],
    ['_setAttr', viaSetAttr],
  ])('%s: a property gets the value itself, or null when its text is refused', (_path, write) => {
    const url = new URL('https://a.test/x')
    expect(write(url).received).toBe(url)
    expect(write(5).received).toBe(5)
    expect(write(['javascript:void 0']).received).toBeNull()
    expect(write('javascript:void 0').received).toBeNull()
  })
})

describe('the handler-name guard in Chromium', () => {
  for (const { name, written } of HANDLER_NAME_CASES) {
    it(`${name} is ${written ? 'an ordinary attribute' : 'never written'}`, () => {
      const attr = name.toLowerCase()
      const direct = document.createElement('img')
      _setAttr(direct, name, 'x')
      const viaH = mountDetached(h('img', { [name]: 'x' } as never)).firstElementChild as Element
      for (const el of [direct, viaH]) {
        expect(el.getAttribute(attr)).toBe(written ? 'x' : null)
        if (!written) expect((el as unknown as Record<string, unknown>)[attr] ?? null).toBeNull()
      }
    })
  }
})

describe('a name in another case is judged like the attribute, in Chromium', () => {
  for (const { tag, svg } of SPELLING_SITES) {
    const site = `${svg ? 'svg ' : ''}${tag}`
    const parse = (): HTMLElement => {
      const container = document.createElement('div')
      container.innerHTML = svg ? `<svg><${tag}></${tag}></svg>` : `<${tag}></${tag}>`

      return container
    }
    const node = (name: string, value: unknown): VNodeChild => {
      const el = h(tag, { [name]: value } as never)

      return svg ? h('svg', null, el) : el
    }
    const writes: Record<string, (name: string, value: unknown) => Element> = {
      'h()': (name, value) => mountDetached(node(name, value)),
      'h(), a function': (name, value) => mountDetached(node(name, name === 'onLoad' ? value : () => value)),
      _setAttr: (name, value) => {
        const container = parse()
        _setAttr(container.querySelector(tag) as Element, name, value)

        return container
      },
      spread: (name, value) => {
        const container = parse()
        _applyProps(container.querySelector(tag) as Element, { [name]: value } as never)

        return container
      },
      hydration: (name, value) => {
        const container = parse()
        hydrateRoot(container, node(name, value) as never)

        return container
      },
    }

    for (const [label, write] of Object.entries(writes)) {
      it(`<${site}>, ${label}`, () => {
        for (const { name, attr, url } of NAME_SPELLINGS) {
          const names = (value: unknown): string[] => (write(name, value).querySelector(tag) as Element).getAttributeNames()
          const written = attr === null ? [] : [attr]
          expect(names('/ok'), name).toEqual(written)
          expect(names('javascript:void 0'), name).toEqual(url ? [] : written)
        }
      })
    }

    it(`<${site}>, compiled, first value and update`, () => {
      const v = signal('/ok')
      const component = COMPILED_SPELLINGS[site as keyof typeof COMPILED_SPELLINGS]
      const el = mountDetached(h(component as never, { v } as never)).querySelector(tag) as Element
      const paths = NAME_SPELLINGS.flatMap(({ attr }) => attr ?? [])
      const texts = NAME_SPELLINGS.flatMap(({ attr, url }) => (attr === null || url ? [] : attr))
      expect(el.getAttributeNames().sort()).toEqual([...paths].sort())
      v.set('javascript:void 0')
      expect(el.getAttributeNames()).toEqual(texts)
      const refused = mountDetached(h(component as never, { v } as never)).querySelector(tag) as Element
      expect(refused.getAttributeNames()).toEqual(texts)
    })
  }

  it('an address in capitals works on an SVG link like the lower-case one', () => {
    const container = mountDetached(h('svg', null, h('a', { HREF: '/ok' } as never), h('a', { 'xlink:HREF': '/ok' } as never)))
    const links = [...container.querySelectorAll('a')] as unknown as SVGAElement[]
    expect(links.map((link) => link.href.baseVal)).toEqual(['/ok', '/ok'])
  })
})

describe('a prop never replaces the element it is on, in Chromium', () => {
  for (const name of ELEMENT_REPLACING_PROPS) {
    for (const [label, write] of Object.entries(REPLACING_PROP_WRITES)) {
      it(`${name}: ${label} keeps the element`, () => {
        const container = document.createElement('div')
        document.body.appendChild(container)
        write(container, name)
        expect(container.querySelector('#own')?.outerHTML).toBe('<p id="own">text</p>')
        expect(container.childElementCount).toBe(1)
        container.remove()
      })
    }
  }
})
