/**
 * Real-Chromium proof of the custom-element rule (#5216) on both paths: the
 * compiled template (fixtures compiled by the REAL transform) and `h()`. A
 * property when the element has one or the value is an object; otherwise an
 * attribute the element's `observedAttributes` sees; a hyphenated name or
 * `tabindex` is always an attribute; an element defined after mount gets its
 * properties from the next update. A name that every HTML element has (`title`,
 * `hidden`) is the element's property only when its class defines it.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { expectCleanUpdate } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AttrOnly,
  Globals,
  Late,
  LateGlobals,
  LockAfter,
  Locked,
  NonExtensible,
  OwnAccessor,
  PropOnly,
  Sequence,
  TakenOver,
  Upgrade,
  UpgradeKept,
  UpgradeOwn,
} from './fixtures/custom-element-props.fixture'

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

// Own properties the element's class makes: real, so assigned on every write
// and never deleted (the runtime deletes only an own property it created).
const ownWrites: Record<string, unknown[]> = { 'ce-own-accessor': [], 'ce-own-accessor-c': [] }

for (const [name, configurable] of [
  ['ce-own-accessor', false],
  ['ce-own-accessor-c', true],
] as const) {
  customElements.define(
    name,
    class extends HTMLElement {
      constructor() {
        super()
        let v: unknown
        Object.defineProperty(this, 'count', {
          get: () => v,
          set: (next: unknown) => {
            v = next
            ownWrites[name]!.push(next)
          },
          configurable,
        })
      }
    },
  )
}

customElements.define(
  'ce-class-field',
  class extends HTMLElement {
    count: unknown = 0
  },
)

describe('custom elements in real Chromium, compiled and through h() (#5216)', () => {
  it('an attribute-only element gets attributes and attributeChangedCallback', () => {
    const n = signal(1)
    const l = signal('a')
    const els = [
      render(h(AttrOnly, { n, l })).querySelector<Rec>('ce-attr-only')!,
      render(
        h(
          'section',
          null,
          h('ce-attr-only', { count: () => n(), 'camera-orbit': () => l(), tabindex: () => n() }),
        ),
      ).querySelector<Rec>('ce-attr-only')!,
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
      render(
        h('div', null, h('ce-prop-only', { renderer, config: () => config() })),
      ).querySelector<Rec>('ce-prop-only')!,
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
      render(
        h(
          'section',
          null,
          h('ce-attr-only', { count: () => v() }),
          h('ce-prop-only', { renderer: () => v() }),
        ),
      ),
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

  it("own accessors and a class field take every value and are never deleted: 'a' → {o:1} → 5 → null → 'b'", () => {
    const obj = { o: 1 }
    const sequence: unknown[] = ['a', obj, 5, null, 'b']
    const v = signal<unknown>(sequence[0])
    for (const list of Object.values(ownWrites)) list.length = 0
    const tags = ['ce-own-accessor', 'ce-own-accessor-c', 'ce-class-field']
    const roots = [
      render(h(OwnAccessor, { v })),
      render(h('section', null, ...tags.map((t) => h(t, { count: () => v() })))),
    ]
    for (const next of sequence.slice(1)) {
      v.set(next)
      for (const root of roots) {
        for (const t of tags) {
          const el = root.querySelector<Rec>(t)!
          expect(Object.hasOwn(el, 'count')).toBe(true)
          expect(el.count).toBe(next)
          expect(el.hasAttribute('count')).toBe(false)
        }
      }
    }
    for (const list of Object.values(ownWrites)) {
      expect(list).toEqual(sequence.flatMap((x) => [x, x]))
    }
  })

  it('an element upgraded after an object was written: the next write drops our own property and goes through the real one', () => {
    const v = signal<unknown>({ o: 1 })
    const els = [
      render(h(Upgrade, { v })).querySelector<Rec>('ce-upgrade')!,
      render(h('div', null, h('ce-upgrade', { count: () => v() }))).querySelector<Rec>(
        'ce-upgrade',
      )!,
    ]
    for (const el of els) expect(Object.hasOwn(el, 'count')).toBe(true)
    const writes: unknown[] = []
    customElements.define(
      'ce-upgrade',
      class extends HTMLElement {
        #count: unknown

        get count() {
          return this.#count
        }

        set count(next: unknown) {
          this.#count = next
          writes.push(next)
        }
      },
    )
    const second = { o: 2 }
    v.set(second)
    for (const el of els) {
      expect(Object.hasOwn(el, 'count')).toBe(false)
      expect(el.count).toBe(second)
    }
    v.set(3)
    for (const el of els) {
      expect(el.count).toBe(3)
      expect(el.hasAttribute('count')).toBe(false)
    }
    expect(writes).toEqual([second, second, 3, 3])
  })

  it('defined after an object write, a class field or constructor accessor is real: the next write goes to it', () => {
    const v = signal<unknown>({ o: 1 })
    const tags = ['ce-up-field', 'ce-up-acc-c', 'ce-up-acc-n']
    const roots = [
      render(h(UpgradeOwn, { v })),
      render(h('div', null, ...tags.map((t) => h(t, { count: () => v() })))),
    ]
    const writes: Record<string, unknown[]> = { 'ce-up-acc-c': [], 'ce-up-acc-n': [] }
    customElements.define(
      'ce-up-field',
      class extends HTMLElement {
        count: unknown = 0
      },
    )
    for (const [name, configurable] of [
      ['ce-up-acc-c', true],
      ['ce-up-acc-n', false],
    ] as const) {
      customElements.define(
        name,
        class extends HTMLElement {
          constructor() {
            super()
            let c: unknown
            Object.defineProperty(this, 'count', {
              get: () => c,
              set: (n: unknown) => {
                c = n
                writes[name]!.push(n)
              },
              configurable,
            })
          }
        },
      )
    }
    v.set(5)
    for (const root of roots) {
      for (const t of tags) {
        const el = root.querySelector<Rec>(t)!
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(5)
        expect(el.hasAttribute('count')).toBe(false)
      }
    }
    for (const list of Object.values(writes)) expect(list).toEqual([5, 5])
  })

  it('defined after an object write, a class that keeps that same object as its own property: the next write is assigned', () => {
    const v = signal<unknown>({ o: 1 })
    const tags = ['ce-kept-field', 'ce-kept-lit']
    const roots = [
      render(h(UpgradeKept, { v })),
      render(h('div', null, ...tags.map((t) => h(t, { count: () => v() })))),
    ]
    customElements.define(
      'ce-kept-field',
      class extends HTMLElement {
        count: unknown = (this as unknown as Rec).count ?? 0
      },
    )
    customElements.define(
      'ce-kept-lit',
      class extends HTMLElement {
        constructor() {
          super()
          const self = this as unknown as Rec
          if (Object.hasOwn(this, 'count')) {
            const saved = self.count
            delete self.count
            self.count = saved
          }
        }
      },
    )
    v.set(5)
    for (const root of roots) {
      for (const t of tags) {
        const el = root.querySelector<Rec>(t)!
        expect(el.count).toBe(5)
        expect(el.hasAttribute('count')).toBe(false)
      }
    }
  })

  it('after an object write, a property something else took over is assigned, never deleted (both paths)', () => {
    const v = signal<unknown>({ o: 1 })
    const tags = ['ce-to-acc-n', 'ce-to-acc-c', 'ce-to-value', 'ce-to-locked', 'ce-to-field']
    const roots = [
      render(h(TakenOver, { v })),
      render(h('div', null, ...tags.map((t) => h(t, { count: () => v() })))),
    ]
    const writes: Record<string, unknown[]> = { 'ce-to-acc-n': [], 'ce-to-acc-c': [] }
    for (const root of roots) {
      for (const [t, configurable] of [
        ['ce-to-acc-n', false],
        ['ce-to-acc-c', true],
      ] as const) {
        let stored: unknown
        Object.defineProperty(root.querySelector(t)!, 'count', {
          get: () => stored,
          set: (n: unknown) => {
            stored = n
            writes[t]!.push(n)
          },
          configurable,
        })
      }
      root.querySelector<Rec>('ce-to-value')!.count = 'mine'
    }
    const shadowed = {
      get: () => 'proto',
      set: () => {
        throw new Error('the prototype accessor is shadowed')
      },
      configurable: true,
    }
    class Locked extends HTMLElement {
      constructor() {
        super()
        Object.defineProperty(this, 'count', { value: 0, writable: true, configurable: false })
      }
    }
    Object.defineProperty(Locked.prototype, 'count', shadowed)
    customElements.define('ce-to-locked', Locked)
    class Fielded extends HTMLElement {
      count: unknown = 0
    }
    Object.defineProperty(Fielded.prototype, 'count', shadowed)
    customElements.define('ce-to-field', Fielded)

    expectCleanUpdate(() => v.set(5))
    for (const root of roots) {
      for (const t of tags) {
        const el = root.querySelector<Rec>(t)!
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(5)
        expect(el.hasAttribute('count')).toBe(false)
      }
    }
    expect(writes).toEqual({ 'ce-to-acc-n': [5, 5], 'ce-to-acc-c': [5, 5] })
  })

  it('after an object write, a frozen or sealed element or a non-configurable property keeps ours: no throw (both paths)', () => {
    const first = { o: 1 }
    const v = signal<unknown>(first)
    const tags = ['ce-lock-frozen', 'ce-lock-sealed', 'ce-lock-data']
    const roots = [
      render(h(Locked, { v })),
      render(h('div', null, ...tags.map((t) => h(t, { count: () => v() })))),
    ]
    for (const root of roots) {
      Object.freeze(root.querySelector('ce-lock-frozen'))
      Object.seal(root.querySelector('ce-lock-sealed'))
      const data = root.querySelector<Rec>('ce-lock-data')!
      Object.defineProperty(data, 'count', {
        value: data.count,
        writable: true,
        configurable: false,
      })
    }
    expectCleanUpdate(() => v.set(5))
    for (const root of roots) {
      const frozen = root.querySelector<Rec>('ce-lock-frozen')!
      expect(frozen.count).toBe(first)
      expect(frozen.getAttribute('count')).toBe('5')
      for (const t of ['ce-lock-sealed', 'ce-lock-data']) {
        const el = root.querySelector<Rec>(t)!
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(5)
        expect(el.hasAttribute('count')).toBe(false)
      }
    }
  })

  it('an object written to a frozen, sealed or non-extensible element goes to the attribute: no throw (both paths)', () => {
    const v = signal<unknown>('a')
    const tags = ['ce-nx-frozen', 'ce-nx-sealed', 'ce-nx-prevented']
    const roots = [
      render(h(NonExtensible, { v })),
      render(h('div', null, ...tags.map((t) => h(t, { count: () => v() })))),
    ]
    for (const root of roots) {
      Object.freeze(root.querySelector('ce-nx-frozen'))
      Object.seal(root.querySelector('ce-nx-sealed'))
      Object.preventExtensions(root.querySelector('ce-nx-prevented'))
    }
    expectCleanUpdate(() => v.set({ o: 1 }))
    for (const root of roots) {
      for (const t of tags) {
        const el = root.querySelector<Rec>(t)!
        expect(Object.hasOwn(el, 'count')).toBe(false)
        expect(el.getAttribute('count')).toBe('[object Object]')
      }
    }
    v.set('b')
    for (const root of roots) {
      for (const t of tags) expect(root.querySelector(t)!.getAttribute('count')).toBe('b')
    }
  })

  it('locked after our object write: the next object is assigned in place; a throwing setter runs once (both paths)', () => {
    let calls = 0
    class Throwing extends HTMLElement {}
    Object.defineProperty(Throwing.prototype, 'count', {
      get: () => undefined,
      set: () => {
        calls++
        throw new Error('rejected')
      },
      configurable: true,
    })
    customElements.define('ce-throwing', Throwing)
    const v = signal<unknown>({ o: 1 })
    const s = signal<unknown>('a')
    const roots = [
      render(h(LockAfter, { v, s })),
      render(
        h(
          'div',
          null,
          h('ce-la-prevented', { count: () => v() }),
          h('ce-la-sealed', { count: () => v() }),
          h('ce-throwing', { count: () => s() }),
        ),
      ),
    ]
    expect(calls).toBe(2)
    for (const root of roots) {
      Object.preventExtensions(root.querySelector('ce-la-prevented'))
      Object.seal(root.querySelector('ce-la-sealed'))
      expect(root.querySelector('ce-throwing')!.getAttribute('count')).toBe('a')
    }
    const second = { o: 2 }
    expectCleanUpdate(() => v.set(second))
    for (const root of roots) {
      for (const t of ['ce-la-prevented', 'ce-la-sealed']) {
        const el = root.querySelector<Rec>(t)!
        expect(el.count).toBe(second)
        expect(el.hasAttribute('count')).toBe(false)
      }
    }
    expectCleanUpdate(() => v.set(5))
    for (const root of roots) {
      const prevented = root.querySelector<Rec>('ce-la-prevented')!
      expect(Object.hasOwn(prevented, 'count')).toBe(false)
      expect(prevented.getAttribute('count')).toBe('5')
      const sealed = root.querySelector<Rec>('ce-la-sealed')!
      expect(sealed.count).toBe(5)
      expect(sealed.hasAttribute('count')).toBe(false)
    }
    s.set('b')
    expect(calls).toBe(4)
    for (const root of roots) {
      expect(root.querySelector('ce-throwing')!.getAttribute('count')).toBe('b')
    }
  })
})

const GLOBALS = ['title', 'hidden', 'draggable', 'lang', 'translate'] as const

type Writes = Record<(typeof GLOBALS)[number], unknown[]>

const noWrites = (): Writes => ({ title: [], hidden: [], draggable: [], lang: [], translate: [] })

/** Accessors for all of `GLOBALS` that report each value as they got it. */
function defineGlobals(on: object, writes: () => Writes): void {
  for (const name of GLOBALS) {
    Object.defineProperty(on, name, {
      get: () => writes()[name].at(-1),
      set: (value: unknown) => {
        writes()[name].push(value)
      },
      configurable: true,
    })
  }
}

const globalProps = (v: () => unknown) => Object.fromEntries(GLOBALS.map((name) => [name, () => v()]))

const attributesOf = (el: Element) => Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]))

/** What `'no'`, `false`, `undefined` and `''` leave on an element whose class defines none of `GLOBALS`. */
const AS_ATTRIBUTES: [unknown, Record<string, string>][] = [
  ['no', { title: 'no', hidden: 'no', draggable: 'no', lang: 'no', translate: 'no' }],
  [false, { draggable: 'false' }],
  [undefined, {}],
  ['', { title: '', hidden: '', draggable: '', lang: '', translate: '' }],
]

describe('a global attribute (`title`, `hidden`, …) on a custom element', () => {
  let writes = { class: noWrites(), own: noWrites() }
  const onClass = class extends HTMLElement {}
  defineGlobals(onClass.prototype, () => writes.class)
  customElements.define('ce-globals-class', onClass)
  customElements.define(
    'ce-globals-own',
    class extends HTMLElement {
      constructor() {
        super()
        defineGlobals(this, () => writes.own)
      }
    },
  )
  customElements.define('ce-globals-none', class extends HTMLElement {})

  const tags = ['ce-globals-class', 'ce-globals-own', 'ce-globals-none']

  it.each<[string, (v: Signal<unknown>) => HTMLElement]>([
    ['compiled', (v) => render(h(Globals, { v: v as Signal<never> }))],
    ['h()', (v) => render(h('div', null, ...tags.map((tag) => h(tag, globalProps(v)))))],
  ])('is a property when the class defines it, with every value as it is, and else an attribute: %s', (_, make) => {
    writes = { class: noWrites(), own: noWrites() }
    const object = { o: 1 }
    const v = signal<unknown>('no')
    const container = make(v)
    const none = container.querySelector('ce-globals-none')!
    for (const [value, attributes] of AS_ATTRIBUTES) {
      v.set(value)
      expect(attributesOf(none), String(value)).toEqual(attributes)
    }
    v.set(object)

    const all = ['no', false, undefined, '', object]
    const every = { title: all, hidden: all, draggable: all, lang: all, translate: all }
    expect(writes).toStrictEqual({ class: every, own: every })
    expect(writes.class.title.at(-1)).toBe(object)
    for (const tag of tags.slice(0, 2)) expect(attributesOf(container.querySelector(tag)!), tag).toEqual({})
  })

  it('an element defined after mount: attributes until then, and from the next update what its class says', () => {
    const v = signal<unknown>('no')
    const lateTags = ['ce-late-globals-class', 'ce-late-globals-none']
    const containers = [render(h(LateGlobals, { v: v as Signal<never> })), render(h('div', null, ...lateTags.map((tag) => h(tag, globalProps(v)))))]
    const late = (tag: string) => containers.map((c) => attributesOf(c.querySelector(tag)!))
    const first = AS_ATTRIBUTES[0]![1]
    for (const tag of lateTags) expect(late(tag), tag).toEqual([first, first])

    const seen = noWrites()
    const lateClass = class extends HTMLElement {}
    defineGlobals(lateClass.prototype, () => seen)
    customElements.define('ce-late-globals-class', lateClass)
    customElements.define('ce-late-globals-none', class extends HTMLElement {})

    const object = { o: 1 }
    v.set(false)
    expect(late('ce-late-globals-none')).toEqual([{ draggable: 'false' }, { draggable: 'false' }])
    v.set(object)
    // Twice: the compiled element and the one from h().
    const all = [false, false, object, object]
    expect(seen).toStrictEqual({ title: all, hidden: all, draggable: all, lang: all, translate: all })
    expect(seen.title.at(-1)).toBe(object)
  })
})
