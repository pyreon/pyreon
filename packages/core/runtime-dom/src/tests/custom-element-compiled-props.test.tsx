/**
 * #5216: a custom element gets the same property-or-attribute rule through a
 * compiled template (`_setAttr` → `applyAttrProp`) as through `h()`
 * (`setStaticProp`). Both call `setCustomElementProp`: a property when the
 * element has one (`key in el`) or the value is an object or function; else
 * the attribute (removed for null/undefined/false), and always the attribute
 * for a hyphenated name or a lowercase global such as `tabindex`. Decided at
 * each write, so an element defined after mount is right from its next update.
 *
 * Each case runs twice: REAL JSX through `transformJSX` (vitest's JSX
 * transform never emits `_tpl`), and the same tree through `h()`.
 */
import { transformJSX, transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { h } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { renderToString } from '@pyreon/runtime-server'
import { expectCleanUpdate, query } from '@pyreon/test-utils'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = {}

for (const ns of [reactivity, core, server, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k)) RUNTIME[k] = v
}

function load(code: string, scope: Record<string, unknown>): () => unknown {
  const js = transformSync(code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
  }).code
  const deps = { ...RUNTIME, h, ...scope }

  return new Function(...Object.keys(deps), `${js}\nreturn App`)(
    ...Object.values(deps),
  ) as () => unknown
}

const compile = (source: string, scope: Record<string, unknown>) =>
  load(transformJSX(source, 'case.tsx').code, scope)

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function mountIn(vnode: unknown): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const dispose = dom.mount(vnode as never, host)
  cleanups.push(() => {
    dispose()
    host.remove()
  })

  return host
}

let seq = 0
/** A fresh tag per definition: the registry is global to the test file. */
const tag = (base: string) => `${base}-${++seq}`

type Rec = Record<string, unknown>

/** Reads only `observedAttributes`; declares no properties. */
function defineAttrOnly(name: string, observed: string[]): string[] {
  const changes: string[] = []
  customElements.define(
    name,
    class extends HTMLElement {
      static observedAttributes = observed

      attributeChangedCallback(attr: string, _old: string | null, next: string | null) {
        changes.push(`${attr}=${next}`)
      }
    },
  )

  return changes
}

/** Declares properties only (setters record what they get). */
function definePropOnly(name: string, props: string[]): unknown[][] {
  const writes: unknown[][] = []
  class PropOnly extends HTMLElement {}
  for (const p of props) {
    let v: unknown
    Object.defineProperty(PropOnly.prototype, p, {
      get: () => v,
      set(next: unknown) {
        v = next
        writes.push([p, next])
      },
      configurable: true,
    })
  }
  customElements.define(name, PropOnly)

  return writes
}

/** Mount the same tree compiled and through h(); returns [compiled, h()] elements. */
function both(
  t: string,
  source: string,
  scope: Record<string, unknown>,
  ref: () => unknown,
): [Rec & HTMLElement, Rec & HTMLElement] {
  const App = compile(source, scope)
  const compiled = query<Rec & HTMLElement>(mountIn(h(App as never, null)), t)
  const reference = query<Rec & HTMLElement>(mountIn(ref()), t)

  return [compiled, reference]
}

describe('a custom element gets the same property-or-attribute rule compiled and through h() (#5216)', () => {
  it('an attribute-only element gets attributes and attributeChangedCallback, on every change', () => {
    const t = tag('attr-only')
    const changes = defineAttrOnly(t, ['count', 'camera-orbit', 'tabindex'])
    const n = signal(1)
    const l = signal('a')
    const els = both(
      t,
      `function App() { return <section><${t} count={n()} camera-orbit={l()} tabindex={n()} /></section> }`,
      { n, l },
      () =>
        h(
          'section',
          null,
          h(t, { count: () => n(), 'camera-orbit': () => l(), tabindex: () => n() }),
        ),
    )
    for (const el of els) {
      expect(el.getAttribute('count')).toBe('1')
      expect(el.getAttribute('camera-orbit')).toBe('a')
      expect(el.getAttribute('tabindex')).toBe('1')
      expect(Object.hasOwn(el, 'count')).toBe(false)
    }
    changes.length = 0
    n.set(2)
    l.set('b')
    for (const el of els) {
      expect(el.getAttribute('count')).toBe('2')
      expect(el.getAttribute('camera-orbit')).toBe('b')
      expect(el.tabIndex).toBe(2)
    }
    expect(changes.filter((c) => c === 'count=2').length).toBe(2)
    expect(changes.filter((c) => c === 'camera-orbit=b').length).toBe(2)
  })

  it('a property-only element gets properties, primitives included', () => {
    const t = tag('prop-only')
    const writes = definePropOnly(t, ['renderer', 'size'])
    const renderer = { draw: () => 'x' }
    const n = signal(1)
    const els = both(
      t,
      `function App() { return <div><${t} renderer={renderer} size={n()} /></div> }`,
      { renderer, n },
      () => h('div', null, h(t, { renderer, size: () => n() })),
    )
    n.set(3)
    for (const el of els) {
      expect(el.renderer).toBe(renderer)
      expect(el.size).toBe(3)
      expect(el.hasAttribute('renderer')).toBe(false)
      expect(el.hasAttribute('size')).toBe(false)
    }
    expect(writes.filter(([p, v]) => p === 'size' && v === 3).length).toBe(2)
  })

  it('an element with both: the declared property and the observed attribute', () => {
    const t = tag('both-el')
    const changes = defineAttrOnly(t, ['label'])
    Object.defineProperty(customElements.get(t)!.prototype, 'items', {
      get(this: Rec) {
        return this._items
      },
      set(this: Rec, v: unknown) {
        this._items = v
      },
      configurable: true,
    })
    const items = ['a', 'b']
    const els = both(
      t,
      `function App() { return <div><${t} label={label} items={items} /></div> }`,
      { label: 'Fruit', items },
      () => h('div', null, h(t, { label: 'Fruit', items })),
    )
    for (const el of els) {
      expect(el.getAttribute('label')).toBe('Fruit')
      expect(el.items).toBe(items)
      expect(el.hasAttribute('items')).toBe(false)
    }
    expect(changes).toEqual(['label=Fruit', 'label=Fruit'])
  })

  it('an object value is a property even without a declared one; null afterwards clears it', () => {
    const t = tag('attr-only')
    defineAttrOnly(t, ['count'])
    const config = signal<object | null>({ zoom: 2 })
    const first = config()
    const els = both(
      t,
      `function App() { return <div><${t} config={config()} /></div> }`,
      { config },
      () => h('div', null, h(t, { config: () => config() })),
    )
    for (const el of els) {
      expect(el.config).toBe(first)
      expect(el.hasAttribute('config')).toBe(false)
    }
    config.set(null)
    for (const el of els) {
      expect(Object.hasOwn(el, 'config')).toBe(false)
      expect(el.hasAttribute('config')).toBe(false)
    }
  })

  it("an attribute keeps updating after the prop took an object: 'a' → {a:1} → null → 'b'", () => {
    const t = tag('attr-only')
    const changes = defineAttrOnly(t, ['count'])
    const v = signal<unknown>('a')
    const obj = { a: 1 }
    const els = both(
      t,
      `function App() { return <section><${t} count={v()} /></section> }`,
      { v },
      () => h('section', null, h(t, { count: () => v() })),
    )
    for (const el of els) expect(el.getAttribute('count')).toBe('a')
    v.set(obj)
    for (const el of els) expect(el.count).toBe(obj)
    v.set(null)
    for (const el of els) {
      expect(el.hasAttribute('count')).toBe(false)
      expect(Object.hasOwn(el, 'count')).toBe(false)
    }
    v.set('b')
    for (const el of els) {
      expect(el.getAttribute('count')).toBe('b')
      expect(Object.hasOwn(el, 'count')).toBe(false)
    }
    expect(changes).toEqual([
      'count=a',
      'count=a',
      'count=null',
      'count=null',
      'count=b',
      'count=b',
    ])
  })

  it('string → object → string: a real property takes all three; an attribute-only name returns to the attribute', () => {
    const t = tag('both-el')
    defineAttrOnly(t, ['label'])
    const writes: unknown[] = []
    Object.defineProperty(customElements.get(t)!.prototype, 'items', {
      get() {
        return writes.at(-1)
      },
      set(v: unknown) {
        writes.push(v)
      },
      configurable: true,
    })
    const v = signal<unknown>('x')
    const obj = { k: 1 }
    const els = both(
      t,
      `function App() { return <div><${t} label={v()} items={v()} /></div> }`,
      { v },
      () => h('div', null, h(t, { label: () => v(), items: () => v() })),
    )
    for (const el of els) expect(el.getAttribute('label')).toBe('x')
    v.set(obj)
    for (const el of els) expect(el.label).toBe(obj)
    v.set('y')
    for (const el of els) {
      expect(el.getAttribute('label')).toBe('y')
      expect(Object.hasOwn(el, 'label')).toBe(false)
      expect(el.hasAttribute('items')).toBe(false)
    }
    expect(writes).toEqual(['x', 'x', obj, obj, 'y', 'y'])
  })

  it('a primitive on an attribute-only element: false and null remove the attribute', () => {
    const t = tag('attr-only')
    defineAttrOnly(t, ['open'])
    const v = signal<string | boolean | null>('yes')
    const els = both(t, `function App() { return <div><${t} open={v()} /></div> }`, { v }, () =>
      h('div', null, h(t, { open: () => v() })),
    )
    for (const el of els) expect(el.getAttribute('open')).toBe('yes')
    v.set(false)
    for (const el of els) expect(el.hasAttribute('open')).toBe(false)
    v.set(true)
    for (const el of els) expect(el.getAttribute('open')).toBe('')
    v.set(null)
    for (const el of els) expect(el.hasAttribute('open')).toBe(false)
  })

  it('an element defined after mount: attributes until then, its properties from the next update', () => {
    const t = tag('late-el')
    const n = signal(1)
    const els = both(t, `function App() { return <div><${t} count={n()} /></div> }`, { n }, () =>
      h('div', null, h(t, { count: () => n() })),
    )
    for (const el of els) {
      expect(el.getAttribute('count')).toBe('1')
      expect(Object.hasOwn(el, 'count')).toBe(false)
    }
    const writes = definePropOnly(t, ['count'])
    n.set(2)
    for (const el of els) {
      expect(el.count).toBe(2)
      expect(el.getAttribute('count')).toBe('1')
    }
    expect(writes).toEqual([
      ['count', 2],
      ['count', 2],
    ])
  })

  // A property the element's CLASS made as an own property is real: it is
  // assigned on every write and never deleted. Only an own property the runtime
  // created itself (an object written to a name the element did not have) may
  // be deleted, so a primitive can go back to the attribute.
  const SEQUENCE_OBJ = { o: 1 }
  const SEQUENCE: unknown[] = ['a', SEQUENCE_OBJ, 5, null, 'b']

  function runSequence(t: string) {
    const v = signal<unknown>(SEQUENCE[0])
    const els = both(
      t,
      `function App() { return <section><${t} count={v()} /></section> }`,
      { v },
      () => h('section', null, h(t, { count: () => v() })),
    )
    for (const next of SEQUENCE.slice(1)) v.set(next)

    return els
  }

  for (const configurable of [false, true]) {
    it(`an own ${configurable ? 'configurable' : 'non-configurable'} accessor from the constructor takes every value: 'a' → {o:1} → 5 → null → 'b'`, () => {
      const t = tag('own-accessor')
      const writes: unknown[] = []
      customElements.define(
        t,
        class extends HTMLElement {
          constructor() {
            super()
            let v: unknown
            Object.defineProperty(this, 'count', {
              get: () => v,
              set: (next: unknown) => {
                v = next
                writes.push(next)
              },
              configurable,
            })
          }
        },
      )
      const els = runSequence(t)
      for (const el of els) {
        expect(el.count).toBe('b')
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.hasAttribute('count')).toBe(false)
      }
      expect(writes).toEqual(SEQUENCE.flatMap((x) => [x, x]))
    })
  }

  it("a class field takes every value and is never deleted: 'a' → {o:1} → 5 → null → 'b'", () => {
    const t = tag('class-field')
    customElements.define(
      t,
      class extends HTMLElement {
        count: unknown = 0
      },
    )
    const v = signal<unknown>(SEQUENCE[0])
    const els = both(
      t,
      `function App() { return <section><${t} count={v()} /></section> }`,
      { v },
      () => h('section', null, h(t, { count: () => v() })),
    )
    for (const next of SEQUENCE.slice(1)) {
      v.set(next)
      for (const el of els) {
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(next)
        expect(el.hasAttribute('count')).toBe(false)
      }
    }
  })

  it('an element upgraded after an object was written: the next write drops our own property and goes through the real one', () => {
    const t = tag('upgrade-el')
    const v = signal<unknown>({ o: 1 })
    const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
      h('div', null, h(t, { count: () => v() })),
    )
    for (const el of els) expect(Object.hasOwn(el, 'count')).toBe(true)
    const writes = definePropOnly(t, ['count'])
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
    expect(writes).toEqual([
      ['count', second],
      ['count', second],
      ['count', 3],
      ['count', 3],
    ])
  })

  // Defined AFTER an object write, the class makes the property itself in its
  // constructor (over the expando the runtime wrote): it is real from then on.
  const UPGRADE_OWN: Record<string, (writes: unknown[]) => CustomElementConstructor> = {
    'a class field': () =>
      class extends HTMLElement {
        count: unknown = 0
      },
    // The class keeps the SAME object the runtime wrote, as its own data property.
    'a class field that keeps the pre-upgrade value': () =>
      class extends HTMLElement {
        count: unknown = (this as unknown as Rec).count ?? 0
      },
    'the Lit upgrade pattern (delete, then set again) with no accessor': () =>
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
    'a configurable accessor': (writes) =>
      class extends HTMLElement {
        constructor() {
          super()
          let v: unknown
          Object.defineProperty(this, 'count', {
            get: () => v,
            set: (n: unknown) => {
              v = n
              writes.push(n)
            },
            configurable: true,
          })
        }
      },
    'a non-configurable accessor': (writes) =>
      class extends HTMLElement {
        constructor() {
          super()
          let v: unknown
          Object.defineProperty(this, 'count', {
            get: () => v,
            set: (n: unknown) => {
              v = n
              writes.push(n)
            },
            configurable: false,
          })
        }
      },
  }

  it.each(Object.entries(UPGRADE_OWN))(
    'defined after an object write, %s from the constructor is real: the next write goes to it',
    (label, make) => {
      const t = tag('upgrade-own')
      const v = signal<unknown>({ o: 1 })
      const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
        h('div', null, h(t, { count: () => v() })),
      )
      const writes: unknown[] = []
      customElements.define(t, make(writes))
      v.set(5)
      for (const el of els) {
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(5)
        expect(el.hasAttribute('count')).toBe(false)
      }
      if (label === 'a configurable accessor' || label === 'a non-configurable accessor') {
        expect(writes).toEqual([5, 5])
      }
    },
  )

  // After the runtime wrote an object (an own property it created), something
  // else takes the name over. The runtime may delete only its own data
  // property holding the value it wrote; anything else is assigned, never
  // deleted (a non-configurable one would throw on delete).
  const TAKEN_OVER: Record<
    string,
    (t: string, els: Array<Rec & HTMLElement>, writes: unknown[]) => void
  > = {
    'a non-configurable accessor defined by hand': (_t, els, writes) => {
      for (const el of els) {
        let v: unknown
        Object.defineProperty(el, 'count', {
          get: () => v,
          set: (n: unknown) => {
            v = n
            writes.push(n)
          },
          configurable: false,
        })
      }
    },
    'a configurable accessor defined by hand': (_t, els, writes) => {
      for (const el of els) {
        let v: unknown
        Object.defineProperty(el, 'count', {
          get: () => v,
          set: (n: unknown) => {
            v = n
            writes.push(n)
          },
          configurable: true,
        })
      }
    },
    'a value assigned by hand': (_t, els) => {
      for (const el of els) el.count = 'mine'
    },
    'an upgrade to a class with a prototype accessor and its own non-configurable property': (
      t,
    ) => {
      class Locked extends HTMLElement {
        constructor() {
          super()
          Object.defineProperty(this, 'count', { value: 0, writable: true, configurable: false })
        }
      }
      Object.defineProperty(Locked.prototype, 'count', {
        get: () => 'proto',
        set: () => {
          throw new Error('the prototype accessor is shadowed')
        },
        configurable: true,
      })
      customElements.define(t, Locked)
    },
    'an upgrade to a class whose field shadows a prototype accessor': (t) => {
      class Fielded extends HTMLElement {
        count: unknown = 0
      }
      Object.defineProperty(Fielded.prototype, 'count', {
        get: () => 'proto',
        set: () => {
          throw new Error('the prototype accessor is shadowed')
        },
        configurable: true,
      })
      customElements.define(t, Fielded)
    },
  }

  it.each(Object.entries(TAKEN_OVER))(
    'after an object write, %s is assigned, never deleted',
    (label, takeOver) => {
      const t = tag('taken-over')
      const v = signal<unknown>({ o: 1 })
      const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
        h('div', null, h(t, { count: () => v() })),
      )
      const writes: unknown[] = []
      takeOver(t, els, writes)
      expectCleanUpdate(() => v.set(5))
      for (const el of els) {
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(5)
        expect(el.hasAttribute('count')).toBe(false)
      }
      if (label.includes('accessor defined by hand')) expect(writes).toEqual([5, 5])
    },
  )

  // Our own property still holds our object, but it can no longer be deleted
  // (deleting would throw). It is kept, and the write is an assignment, or the
  // attribute when the property is read-only (as main's `key in el` catch does).
  // A frozen element is covered in Chromium only: happy-dom keeps its own state
  // on the element, so a frozen happy-dom element cannot take an attribute.
  const LOCKED: Record<string, [lock: (el: Rec & HTMLElement) => void, assigned: boolean]> = {
    'a sealed element': [(el) => Object.seal(el), true],
    'a non-configurable data property holding our object': [
      (el) =>
        Object.defineProperty(el, 'count', {
          value: el.count,
          writable: true,
          configurable: false,
        }),
      true,
    ],
  }

  it.each(Object.entries(LOCKED))(
    'after an object write, %s keeps our property: no throw',
    (_label, [lock, assigned]) => {
      const t = tag('locked')
      const first = { o: 1 }
      const v = signal<unknown>(first)
      const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
        h('div', null, h(t, { count: () => v() })),
      )
      for (const el of els) lock(el)
      expectCleanUpdate(() => v.set(5))
      for (const el of els) {
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(assigned ? 5 : first)
        expect(el.getAttribute('count')).toBe(assigned ? null : '5')
      }
    },
  )

  // Made non-extensible BEFORE the first object write: the element cannot take
  // a new property, so the object goes to the attribute (stringified), as on
  // main, and nothing is recorded.
  // (Frozen: Chromium only; a frozen happy-dom element cannot take an attribute.)
  const NON_EXTENSIBLE: Record<string, (el: Rec & HTMLElement) => void> = {
    'a sealed element': (el) => Object.seal(el),
    'a non-extensible element': (el) => Object.preventExtensions(el),
  }

  it.each(Object.entries(NON_EXTENSIBLE))(
    'an object written to %s goes to the attribute: no throw',
    (_label, lock) => {
      const t = tag('non-ext')
      const v = signal<unknown>('a')
      const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
        h('div', null, h(t, { count: () => v() })),
      )
      for (const el of els) lock(el)
      expectCleanUpdate(() => v.set({ o: 1 }))
      for (const el of els) {
        expect(Object.hasOwn(el, 'count')).toBe(false)
        expect(el.getAttribute('count')).toBe('[object Object]')
      }
    },
  )

  // Locked AFTER our object write: our own property must survive the next
  // object (a non-extensible element could not take it back after a delete).
  it.each([
    ['made non-extensible', (el: Rec & HTMLElement) => Object.preventExtensions(el), false],
    ['sealed', (el: Rec & HTMLElement) => Object.seal(el), true],
  ] as const)(
    'an element %s after an object write: the next object is assigned in place, then a primitive',
    (_label, lock, primitiveAssigned) => {
      const t = tag('lock-after')
      const v = signal<unknown>({ o: 1 })
      const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
        h('div', null, h(t, { count: () => v() })),
      )
      for (const el of els) lock(el)
      const second = { o: 2 }
      expectCleanUpdate(() => v.set(second))
      for (const el of els) {
        expect(Object.hasOwn(el, 'count')).toBe(true)
        expect(el.count).toBe(second)
        expect(el.hasAttribute('count')).toBe(false)
      }
      expectCleanUpdate(() => v.set(5))
      for (const el of els) {
        // non-extensible: ours is deleted and the attribute written; sealed: ours
        // is non-configurable, so it stays and is assigned (as main does)
        expect(Object.hasOwn(el, 'count')).toBe(primitiveAssigned)
        expect(el.count).toBe(primitiveAssigned ? 5 : undefined)
        expect(el.getAttribute('count')).toBe(primitiveAssigned ? null : '5')
      }
    },
  )

  it('a setter that throws runs once per write; the value goes to the attribute', () => {
    const t = tag('throwing-setter')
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
    customElements.define(t, Throwing)
    const v = signal<unknown>('a')
    const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
      h('div', null, h(t, { count: () => v() })),
    )
    expect(calls).toBe(2)
    for (const el of els) expect(el.getAttribute('count')).toBe('a')
    v.set('b')
    expect(calls).toBe(4)
    for (const el of els) expect(el.getAttribute('count')).toBe('b')
  })

  it('accepted: an attribute-only element defined after an object write keeps that name as a property', () => {
    const t = tag('late-attr')
    const v = signal<unknown>({ o: 1 })
    const els = both(t, `function App() { return <div><${t} count={v()} /></div> }`, { v }, () =>
      h('div', null, h(t, { count: () => v() })),
    )
    const changes = defineAttrOnly(t, ['count'])
    v.set(5)
    for (const el of els) {
      expect(el.count).toBe(5)
      expect(el.hasAttribute('count')).toBe(false)
    }
    expect(changes).toEqual([])
  })

  it('an ordinary element keeps the attribute', () => {
    const App = compile(`function App() { return <div><span title={t} /></div> }`, { t: 'hi' })
    expect(query(mountIn(h(App as never, null)), 'span').getAttribute('title')).toBe('hi')
  })
})

describe('server-rendered then hydrated, a custom element keeps its attributes on update (#5216)', () => {
  it('count and tabindex stay attributes; tabIndex follows', async () => {
    const t = tag('attr-only')
    const changes = defineAttrOnly(t, ['count'])
    const n = signal(1)
    const source = `function App() { return <section><${t} count={n()} tabindex={n()} /></section> }`
    const ssrApp = load(transformJSX_JS(source, 'ssr.tsx', { ssr: true }).code, { n })
    const html = await renderToString(h(ssrApp as never, null) as never)
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.appendChild(host)
    const el = query<Rec & HTMLElement>(host, t)
    expect(el.getAttribute('count')).toBe('1')
    const clientApp = load(transformJSX_JS(source, 'client.tsx').code, { n })
    const dispose = dom.hydrateRoot(host, h(clientApp as never, null))
    cleanups.push(() => {
      dispose()
      host.remove()
    })
    expect(query(host, t)).toBe(el)
    n.set(5)
    expect(el.getAttribute('count')).toBe('5')
    expect(el.getAttribute('tabindex')).toBe('5')
    expect(el.tabIndex).toBe(5)
    expect(changes).toContain('count=5')
  })
})
