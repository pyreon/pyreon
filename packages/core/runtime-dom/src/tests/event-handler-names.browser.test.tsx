/**
 * The client and the server agree on which attribute names they write, in a
 * real engine: `isEventHandlerAttr` goes by the form of a name, and this runs
 * every known handler name (`HANDLER_NAMES`) through every client path.
 *
 * Each name is first set with `setAttribute` and its event dispatched, so what
 * the engine compiles is measured and not assumed: engines differ. The server and
 * compiled halves are in `setx-superset-differential.test.tsx`. Runs in
 * Chromium, and in WebKit and Firefox through `test:browser:engines`.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { HANDLER_NAMES, ORDINARY_ON_NAMES } from '@pyreon/test-utils/url-guard-cases'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { _applyProps, _setAttr, _setAttrStatic, applyProps, hydrateRoot, mount } from '../index'

const SVG = 'http://www.w3.org/2000/svg'
const MATH = 'http://www.w3.org/1998/Math/MathML'
const W = window as unknown as { __ran: Set<number> }

/** Names whose event type is not the rest of the name. */
const TYPES: Record<string, string> = {
  onfocusin: 'DOMFocusIn',
  onfocusout: 'DOMFocusOut',
  onbegin: 'beginEvent',
  onend: 'endEvent',
  onrepeat: 'repeatEvent',
  onunload: 'SVGUnload',
  onzoom: 'SVGZoom',
  onwebkitanimationend: 'webkitAnimationEnd',
  onwebkitanimationiteration: 'webkitAnimationIteration',
  onwebkitanimationstart: 'webkitAnimationStart',
  onwebkittransitionend: 'webkitTransitionEnd',
}

let lastId = 0

/** A fresh attribute text, and whether the engine ran it for `el`. */
function probe(name: string): { text: string; ran: (el: Element) => boolean } {
  const id = ++lastId

  return {
    text: `window.__ran.add(${id})`,
    ran: (el) => {
      // `<body>` and `<frameset>` hand some of theirs to the window.
      for (const type of [name.slice(2), TYPES[name]]) {
        if (type === undefined) continue
        for (const target of [el, window]) if (!W.__ran.has(id)) target.dispatchEvent(new Event(type))
      }

      return W.__ran.has(id)
    },
  }
}

/** One element of each interface family that an engine gives names of its own. */
const TAGS: [ns: string | null, tag: string][] = [
  ...['div', 'button', 'input', 'video', 'canvas', 'dialog', 'body', 'frameset', 'x-names'].map(
    (tag): [null, string] => [null, tag],
  ),
  ...['svg', 'rect', 'a', 'animate'].map((tag): [string, string] => [SVG, tag]),
  [MATH, 'math'],
  [MATH, 'mi'],
]

const ROOTS: Record<string, string> = { [SVG]: 'svg', [MATH]: 'math' }
/** The element that has to sit around `tag`, if any. */
const parentOf = (ns: string | null, tag: string): string | null => (ns === null || ROOTS[ns] === tag ? null : ROOTS[ns]!)

const create = (ns: string | null, tag: string): Element =>
  ns === null ? document.createElement(tag) : document.createElementNS(ns, tag)

let host: HTMLElement

/** `tag` built with the DOM alone, inside `host`. */
function bare(ns: string | null, tag: string): Element {
  const el = create(ns, tag)
  const parent = parentOf(ns, tag)
  if (parent === null) host.append(el)
  else host.appendChild(create(ns, parent)).append(el)

  return el
}

const built = (ns: string | null, tag: string, props: Record<string, unknown>) => {
  const parent = parentOf(ns, tag)

  return parent === null ? h(tag, props) : h(parent, null, h(tag, props))
}

const found = (ns: string | null, tag: string): Element => (parentOf(ns, tag) === null ? host : host.firstElementChild!).firstElementChild!

type Write = (ns: string | null, tag: string, name: string, text: string) => Element

/** Every way a client writes an attribute whose name it does not know. */
const PATHS: Record<string, Write> = {
  'h()': (ns, tag, name, text) => {
    mount(built(ns, tag, { [name]: text }), host)

    return found(ns, tag)
  },
  'h() with an accessor': (ns, tag, name, text) => {
    mount(built(ns, tag, { [name]: () => text }), host)

    return found(ns, tag)
  },
  'h() with a signal that changes': (ns, tag, name, text) => {
    const value = signal<string | null>(null)
    mount(built(ns, tag, { [name]: value }), host)
    value.set(text)

    return found(ns, tag)
  },
  hydration: (ns, tag, name, text) => {
    const el = bare(ns, tag)
    hydrateRoot(host, built(ns, tag, { [name]: text }))
    expect(found(ns, tag), `${tag} was adopted`).toBe(el)

    return el
  },
  applyProps: (ns, tag, name, text) => {
    const el = bare(ns, tag)
    applyProps(el, { [name]: text } as never)

    return el
  },
  'a compiled spread': (ns, tag, name, text) => {
    const el = bare(ns, tag)
    _applyProps(el, { [name]: text } as never)

    return el
  },
  'a compiled attribute': (ns, tag, name, text) => {
    const el = bare(ns, tag)
    _setAttr(el, name, text)

    return el
  },
  'a compiled attribute that never changes': (ns, tag, name, text) => {
    const el = bare(ns, tag)
    _setAttrStatic(el, name, text)

    return el
  },
}

const warn = console.warn

beforeAll(() => {
  W.__ran = new Set()
  // Each refused name warns in development: about 20,000 lines here.
  console.warn = () => {}
  host = document.createElement('div')
  document.body.append(host)
})

afterAll(() => {
  console.warn = warn
  host.remove()
})

const has = (el: Element, name: string): boolean => el.getAttributeNames().some((n) => n.toLowerCase() === name.toLowerCase())

describe('the known handler names', () => {
  for (const [ns, tag] of TAGS) {
    it(`<${tag}>${ns === null ? '' : ` in ${ROOTS[ns]}`}: the client and the server agree`, () => {
      let compiled = 0
      for (const name of HANDLER_NAMES) {
        const el = bare(ns, tag)
        const { text, ran } = probe(name)
        el.setAttribute(name, text)
        if (ran(el)) compiled++
        el.removeAttribute(name)
        host.replaceChildren()
      }
      // The names were really run: Firefox has the fewest, 47 on <animate>.
      expect(compiled).toBeGreaterThan(40)

      const wrong: string[] = []
      for (const [path, write] of Object.entries(PATHS)) {
        for (const name of HANDLER_NAMES) {
          for (const spelling of [name, name.toUpperCase()]) {
            const { text, ran } = probe(name)
            const el = write(ns, tag, spelling, text)
            expect(el.localName).toBe(tag)
            if (ran(el)) wrong.push(`${path}: ${spelling} ran`)
            if (has(el, name)) wrong.push(`${path}: ${spelling} written`)
            host.replaceChildren()
          }
        }
      }
      expect(wrong).toEqual([])
    })
  }

  it('a custom element defined after the write: the client and the server agree', () => {
    const tag = 'x-names-later'
    const written = HANDLER_NAMES.map((name) => {
      const { text, ran } = probe(name)
      const el = document.createElement(tag)
      host.append(el)
      applyProps(el, { [name]: text } as never)

      return { name, el, ran }
    })
    customElements.define(tag, class extends HTMLElement {})
    expect(written.filter(({ name, el, ran }) => ran(el) || has(el, name))).toEqual([])
    host.replaceChildren()
  })
})

describe('an ordinary word that starts with "on"', () => {
  customElements.define('x-words', class extends HTMLElement {})

  for (const tag of ['div', 'x-words', 'x-words-later']) {
    it(`is written on <${tag}>`, () => {
      const missing: string[] = []
      for (const [path, write] of Object.entries(PATHS)) {
        for (const name of ORDINARY_ON_NAMES) {
          if (write(null, tag, name, 'yes').getAttribute(name) !== 'yes') missing.push(`${path}: ${name}`)
          host.replaceChildren()
        }
      }
      expect(missing).toEqual([])
    })
  }

  it('stays when the custom element is defined later', () => {
    const el = document.createElement('x-words-later')
    host.append(el)
    applyProps(el, Object.fromEntries(ORDINARY_ON_NAMES.map((name) => [name, 'yes'])) as never)
    customElements.define('x-words-later', class extends HTMLElement {})
    expect(el.getAttributeNames().sort()).toEqual([...ORDINARY_ON_NAMES].sort())
    host.replaceChildren()
  })
})

describe('a name of that form on a custom element', () => {
  it('is its property when the class defines one, and no attribute', () => {
    customElements.define(
      'x-own',
      class extends HTMLElement {
        onsale: unknown = false
        onsteps: unknown = 'one'
      },
    )
    for (const [path, write] of Object.entries(PATHS)) {
      for (const name of ['onsale', 'onsteps']) {
        const el = write(null, 'x-own', name, 'two')
        expect((el as unknown as Record<string, unknown>)[name], `${path}: ${name}`).toBe('two')
        expect(has(el, name), `${path}: ${name}`).toBe(false)
        host.replaceChildren()
      }
    }
  })

  it('is no attribute either when the class refuses the value', () => {
    customElements.define(
      'x-own-fixed',
      class extends HTMLElement {
        get onsale() {
          return 'fixed'
        }

        get plain() {
          return 'fixed'
        }
      },
    )
    for (const [path, write] of Object.entries(PATHS)) {
      expect(write(null, 'x-own-fixed', 'onsale', 'two').getAttributeNames(), path).toEqual([])
      host.replaceChildren()
      expect(write(null, 'x-own-fixed', 'plain', 'two').getAttribute('plain'), path).toBe('two')
      host.replaceChildren()
    }
  })

  it('is not written before the element is defined, as on the server, and the warning names a way out', () => {
    const warnings: string[] = []
    console.warn = (text: string) => warnings.push(text)
    const el = document.createElement('x-own-later')
    host.append(el)
    _setAttr(el, 'onsale', 'two')
    console.warn = () => {}
    expect(el.getAttributeNames()).toEqual([])
    expect('onsale' in el).toBe(false)
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain('data-*')
    expect(warnings[0]).toContain('<x-own-later>')
    host.replaceChildren()
  })
})

describe('only ASCII letters change their case', () => {
  // Each has a letter that `toLowerCase` changes and an HTML attribute name keeps.
  const NAMES = [
    ['on\u212Aeydown', 'onkeydown'],
    ['xlin\u212A:href', 'xlink:href'],
  ] as const

  for (const [ns, tag] of [[SVG, 'g'], [SVG, 'a'], [MATH, 'mi'], [null, 'div']] as const) {
    it(`<${tag}>: the name is written as it is given`, () => {
      const wrong: string[] = []
      for (const [path, write] of Object.entries(PATHS)) {
          for (const [name, ascii] of NAMES) {
          const { text, ran } = probe(ascii)
          const el = write(ns, tag, name, text)
          if (ran(el)) wrong.push(`${path}: ${ascii} ran`)
          if (el.getAttributeNames().join() !== name) wrong.push(`${path}: ${el.getAttributeNames().join()}`)
          if (el.hasAttributeNS('http://www.w3.org/1999/xlink', 'href')) wrong.push(`${path}: a link`)
          host.replaceChildren()
        }
      }
      expect(wrong).toEqual([])
    })
  }
})
