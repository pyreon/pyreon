/**
 * Real-Chromium proof of the custom-element rule (#5216) on both paths: the
 * compiled template (fixtures compiled by the REAL transform) and `h()`. A
 * property when the element has one or the value is an object; otherwise an
 * attribute the element's `observedAttributes` sees; a hyphenated name or
 * `tabindex` is always an attribute; an element defined after mount gets its
 * properties from the next update.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { AttrOnly, Late, PropOnly, Sequence } from './fixtures/custom-element-props.fixture'

type Rec = HTMLElement & Record<string, unknown>

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function render(vnode: ReturnType<typeof h>): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const unmount = mount(vnode, container)
  cleanups.push(() => {
    unmount()
    container.remove()
  })

  return container
}

const changes: string[] = []

customElements.define(
  'ce-attr-only',
  class extends HTMLElement {
    static observedAttributes = ['count', 'camera-orbit']

    attributeChangedCallback(attr: string, _old: string | null, next: string | null) {
      changes.push(`${attr}=${next}`)
    }
  },
)

const rendererWrites: unknown[] = []

customElements.define(
  'ce-prop-only',
  class extends HTMLElement {
    #renderer: unknown

    get renderer() {
      return this.#renderer
    }

    set renderer(v: unknown) {
      this.#renderer = v
      rendererWrites.push(v)
    }
  },
)

describe('custom elements in real Chromium, compiled and through h() (#5216)', () => {
  it('an attribute-only element gets attributes and attributeChangedCallback', () => {
    const n = signal(1)
    const l = signal('a')
    const els = [
      render(h(AttrOnly, { n, l })).querySelector<Rec>('ce-attr-only')!,
      render(h('section', null, h('ce-attr-only', { count: () => n(), 'camera-orbit': () => l(), tabindex: () => n() })))
        .querySelector<Rec>('ce-attr-only')!,
    ]
    changes.length = 0
    n.set(2)
    l.set('b')
    for (const el of els) {
      expect(el.getAttribute('count')).toBe('2')
      expect(el.getAttribute('camera-orbit')).toBe('b')
      expect(el.tabIndex).toBe(2)
      expect(Object.hasOwn(el, 'count')).toBe(false)
    }
    expect(changes.filter((c) => c === 'count=2').length).toBe(2)
  })

  it('a declared property and an object value are properties; null drops the object', () => {
    const renderer = { draw: () => 'x' }
    const config = signal<object | null>({ zoom: 2 })
    const first = config()
    rendererWrites.length = 0
    const els = [
      render(h(PropOnly, { renderer, config })).querySelector<Rec>('ce-prop-only')!,
      render(h('div', null, h('ce-prop-only', { renderer, config: () => config() }))).querySelector<Rec>('ce-prop-only')!,
    ]
    for (const el of els) {
      expect(el.renderer).toBe(renderer)
      expect(el.config).toBe(first)
      expect(el.hasAttribute('renderer')).toBe(false)
      expect(el.hasAttribute('config')).toBe(false)
    }
    expect(rendererWrites).toEqual([renderer, renderer])
    config.set(null)
    for (const el of els) expect(Object.hasOwn(el, 'config')).toBe(false)
  })

  it('an element defined after mount gets its property from the next update', () => {
    const n = signal(1)
    const els = [
      render(h(Late, { n })).querySelector<Rec>('ce-late')!,
      render(h('div', null, h('ce-late', { count: () => n() }))).querySelector<Rec>('ce-late')!,
    ]
    for (const el of els) expect(el.getAttribute('count')).toBe('1')
    const writes: unknown[] = []
    customElements.define(
      'ce-late',
      class extends HTMLElement {
        set count(v: unknown) {
          writes.push(v)
        }
      },
    )
    n.set(2)
    expect(writes).toEqual([2, 2])
  })

  it("'a' → {a:1} → null → 'b': the attribute keeps updating; a real property takes every value", () => {
    const v = signal<unknown>('a')
    const obj = { a: 1 }
    const roots = [
      render(h(Sequence, { v })),
      render(h('section', null, h('ce-attr-only', { count: () => v() }), h('ce-prop-only', { renderer: () => v() }))),
    ]
    const attrs = roots.map((r) => r.querySelector<Rec>('ce-attr-only')!)
    const props = roots.map((r) => r.querySelector<Rec>('ce-prop-only')!)
    changes.length = 0
    rendererWrites.length = 0
    v.set(obj)
    for (const el of attrs) expect(el.count).toBe(obj)
    v.set(null)
    for (const el of attrs) {
      expect(el.hasAttribute('count')).toBe(false)
      expect(Object.hasOwn(el, 'count')).toBe(false)
    }
    v.set('b')
    for (const el of attrs) expect(el.getAttribute('count')).toBe('b')
    expect(changes).toEqual(['count=null', 'count=null', 'count=b', 'count=b'])
    for (const el of props) {
      expect(el.renderer).toBe('b')
      expect(el.hasAttribute('renderer')).toBe(false)
    }
    expect(rendererWrites).toEqual([obj, obj, null, null, 'b', 'b'])
  })
})
