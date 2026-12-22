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
import { HANDLER_NAME_CASES, IMAGE_VALUE_CASES, URL_SITES, URL_VALUE_CASES } from '@pyreon/test-utils/url-guard-cases'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _setAttr, mount } from '../index'
import { COMPILED_SITES, Literals, LITERALS_WRITTEN } from './fixtures/url-attrs.fixture'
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

        // An update that is refused leaves the last value; a nullish or false one removes it.
        const { value, conversions } = make()
        const v = signal<{ value: unknown }>({ value: '/before' })
        const updated = mountDetached(h(component as never, { v: () => v().value } as never))
        v.set({ value })
        const refused = written === null && value != null && value !== false
        expect((updated.querySelector(tag) as Element).getAttribute(attr), `${name}, update`).toBe(
          refused ? '/before' : written,
        )
        if (conversions !== null) expect(conversions(), `${name}, conversions`).toBe(1)
      }
    })
  }

  it('compiled constants', () => {
    const container = mountDetached(h(Literals, null))
    const got: Record<string, string | null> = {}
    for (const id of Object.keys(LITERALS_WRITTEN)) {
      const el = container.querySelector(`#${id}`) as Element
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
    expect((container.querySelector('a') as HTMLAnchorElement).href).toBe(`${location.origin}/a,/b`)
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
  ])('%s: a property gets the value itself, unless its text is refused', (_path, write) => {
    const url = new URL('https://a.test/x')
    expect(write(url).received).toBe(url)
    expect(write(5).received).toBe(5)
    expect(write(['javascript:void 0']).received).toBe('none')
    expect(write('javascript:void 0').received).toBe('none')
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
