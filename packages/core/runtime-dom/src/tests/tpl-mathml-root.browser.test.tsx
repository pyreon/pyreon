/**
 * REAL-CHROMIUM lock for #5279: a component whose root is a bare MathML element
 * (`<mi>`, `<mrow>`, …) builds MathML elements, through the real compiler
 * (`fixtures/mathml-root.fixture.tsx`) and through `h()`.
 *
 * `_tpl` parses its string with `innerHTML`, and the HTML parser enters MathML
 * only at a literal `<math>`, so a string rooted at `<mi>` parsed as HTML
 * (`HTMLUnknownElement`, XHTML namespace, no MathML layout). The compiler now
 * marks such a template (`_tpl` flag 4, from the root tag) and the runtime
 * parses it inside a `<math>` wrapper, as it does for SVG (flag 2, `<svg>`).
 * happy-dom does not implement MathML parsing, so this runs in Chromium.
 */
import { ErrorBoundary, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import {
  Annotated,
  Chart,
  CondMi,
  FallbackMi,
  ForVars,
  Formula,
  Guarded,
  Label,
  MathLink,
  Pending,
  Sum,
  Toggle,
  Vars,
} from './fixtures/mathml-root.fixture'
import { FORMULA_SSR, GUARDED_SSR } from './_mathml-root-cases'

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML'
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

function mathHost(): Element {
  const math = document.createElementNS(MATHML_NS, 'math')
  host().appendChild(math)
  return math
}

function nsOf(root: ParentNode, selector: string): (string | null)[] {
  return [...root.querySelectorAll(selector)].map((el) => el.namespaceURI)
}

describe('a component rooted at a bare MathML element (compiled, real Chromium)', () => {
  it('<mi> root mounted under <math> is MathML', () => {
    const math = mathHost()
    cleanups.push(mount(h(FallbackMi, null), math))
    const mi = math.querySelector('[data-testid="mi"]')!
    expect(mi.namespaceURI).toBe(MATHML_NS)
    expect(mi).toBeInstanceOf(MathMLElement)
  })

  it('<mrow> root keeps every descendant MathML', () => {
    const math = mathHost()
    cleanups.push(mount(h(Sum, null), math))
    const row = math.querySelector('[data-testid="sum"]')!
    expect(row.namespaceURI).toBe(MATHML_NS)
    expect(nsOf(row, '*')).toEqual([MATHML_NS, MATHML_NS, MATHML_NS])
  })

  it('a text integration point (<mtext>) keeps its HTML child HTML', () => {
    const math = mathHost()
    cleanups.push(mount(h(Label, null), math))
    const label = math.querySelector('[data-testid="label"]')!
    expect(label.namespaceURI).toBe(MATHML_NS)
    expect(label.querySelector('b')!.namespaceURI).toBe(HTML_NS)
  })

  it('an HTML-encoded <annotation-xml> keeps its HTML child HTML', () => {
    const math = mathHost()
    cleanups.push(mount(h(Annotated, null), math))
    const sem = math.querySelector('[data-testid="semantics"]')!
    expect(sem.namespaceURI).toBe(MATHML_NS)
    expect(sem.querySelector('annotation-xml')!.namespaceURI).toBe(MATHML_NS)
    expect(sem.querySelector('span')!.namespaceURI).toBe(HTML_NS)
  })

  it('components composed under a compiled <math> root are MathML', () => {
    const el = host()
    cleanups.push(mount(h(Formula, null), el))
    expect(nsOf(el, 'math, mrow, mi, mo, mn')).toEqual(Array(7).fill(MATHML_NS))
  })

  it('keyed .map() rows rooted at <mi> (the re-mountable item) are MathML, also after a change', () => {
    const names = signal(['a', 'b'])
    const el = host()
    cleanups.push(mount(h(Vars, { names }), el))
    expect(nsOf(el, 'mi')).toEqual([MATHML_NS, MATHML_NS])
    names.set(['b', 'c', 'a'])
    expect(el.querySelector('.vars')!.textContent).toBe('bca')
    expect(nsOf(el, 'mi')).toEqual([MATHML_NS, MATHML_NS, MATHML_NS])
  })

  it('a static <mi> arm of a compiled conditional is MathML, also after it flips back', () => {
    const on = signal(true)
    const el = host()
    cleanups.push(mount(h(CondMi, { on }), el))
    expect(nsOf(el, '[data-testid="cond-mi"]')).toEqual([MATHML_NS])
    on.set(false)
    on.set(true)
    expect(nsOf(el, '[data-testid="cond-mi"]')).toEqual([MATHML_NS])
  })

  it('an element built in a hole under a MathML-only root takes the parent namespace (an <a> is MathML there)', () => {
    const on = signal(true)
    const el = host()
    cleanups.push(mount(h(MathLink, { on }), el))
    expect(nsOf(el, '[data-testid="link-row"] > a')).toEqual([MATHML_NS])
  })

  it('<For> rows rooted at <mi> are MathML', () => {
    const names = signal(['a'])
    const el = host()
    cleanups.push(mount(h(ForVars, { names }), el))
    names.set(['a', 'b'])
    expect(nsOf(el, 'mi')).toEqual([MATHML_NS, MATHML_NS])
  })

  it('a <Show> that hides and re-shows a MathML-rooted component rebuilds it as MathML', async () => {
    const on = signal(true)
    const el = host()
    cleanups.push(mount(h(Toggle, { on }), el))
    expect(nsOf(el, 'mrow')).toEqual([MATHML_NS])
    on.set(false)
    await flush()
    expect(el.querySelector('mrow')).toBeNull()
    on.set(true)
    await flush()
    expect(nsOf(el, 'mrow, mi')).toEqual([MATHML_NS, MATHML_NS])
  })

  it('an ErrorBoundary fallback rooted at <mi> is MathML (the edge-runtimes e2e shape)', async () => {
    const el = host()
    cleanups.push(mount(h(Guarded, null), el))
    await flush()
    const mi = el.querySelector('[data-testid="mi"]')!
    expect(mi.namespaceURI).toBe(MATHML_NS)
  })

  it('a Suspense fallback rooted at <mi> is MathML', async () => {
    const el = host()
    cleanups.push(mount(h(Pending, null), el))
    await flush()
    expect(el.querySelector('[data-testid="mi"]')!.namespaceURI).toBe(MATHML_NS)
  })

  it('hydration adopts the server MathML and binds it (no mismatch)', () => {
    const el = host()
    el.innerHTML = FORMULA_SSR
    const before = [...el.querySelectorAll('*')]
    const mismatches: string[] = []
    cleanups.push(onHydrationMismatch((ctx) => mismatches.push(`${ctx.type}: ${String(ctx.expected)}`)))
    cleanups.push(hydrateRoot(el, h(Formula, null)))
    expect(mismatches).toEqual([])
    const after = [...el.querySelectorAll('*')]
    expect(after).toHaveLength(before.length)
    after.forEach((node, i) => expect(node).toBe(before[i]))
  })

  it('hydrating a server-rendered ErrorBoundary fallback keeps it MathML', async () => {
    const el = host()
    el.innerHTML = GUARDED_SSR
    cleanups.push(hydrateRoot(el, h(Guarded, null)))
    await flush()
    expect(nsOf(el, '[data-testid="mi"]')).toEqual([MATHML_NS])
  })
})

describe('the h() path, for parity', () => {
  const HMi = () => h('mi', { 'data-testid': 'mi' }, 'y')
  const HSum = () => h('mrow', { 'data-testid': 'sum' }, h('mi', null, 'x'), h('mo', null, '+'))

  it('a component rooted at <mi> under <math> is MathML', () => {
    const math = mathHost()
    cleanups.push(mount(h(HMi, null), math))
    expect(nsOf(math, '[data-testid="mi"]')).toEqual([MATHML_NS])
  })

  it('a component rooted at <mrow> under a compiled-free <math><mrow> tree is MathML', () => {
    const el = host()
    cleanups.push(mount(h('math', null, h('mrow', null, h(HSum, null))), el))
    expect(nsOf(el, 'mrow, mi, mo')).toEqual(Array(4).fill(MATHML_NS))
  })

  it('an ErrorBoundary fallback rooted at <mi> under <math> is MathML', async () => {
    const Throws = (): never => {
      throw new Error('boom')
    }
    const el = host()
    cleanups.push(mount(h('math', null, h(ErrorBoundary, { fallback: () => h(HMi, null) }, h(Throws, null))), el))
    await flush()
    expect(nsOf(el, '[data-testid="mi"]')).toEqual([MATHML_NS])
  })

  it('a bare <mi> under an HTML parent is HTML, as the HTML parser makes it', () => {
    const el = host()
    cleanups.push(mount(h(HMi, null), el))
    expect(nsOf(el, '[data-testid="mi"]')).toEqual([HTML_NS])
  })
})

describe('tags HTML shares with SVG (the namespace depends on where the component is used)', () => {
  it('compiled: a component rooted at <a> inside <svg> is an HTML <a> (open, #5285)', () => {
    const el = host()
    cleanups.push(mount(h(Chart, null), el))
    // The root tag alone cannot tell an SVG <a> from an HTML one, so the
    // template parses it as HTML. The h() path below follows the parent.
    expect(nsOf(el, '[data-testid="svg-a"]')).toEqual([HTML_NS])
  })

  it('h(): the same component inside <svg> is an SVG <a>', () => {
    const HLink = () => h('a', { href: '#x', 'data-testid': 'svg-a' }, h('text', null, 'link'))
    const el = host()
    cleanups.push(mount(h('svg', null, h(HLink, null)), el))
    expect(nsOf(el, '[data-testid="svg-a"]')).toEqual([SVG_NS])
  })
})
