/**
 * #5182 — a FUNCTION held in a NAMED binding (`const f = () => size()`, a
 * helper param, an import, a function-valued prop) passed as an ATTRIBUTE,
 * `class`, `style` or `dangerouslySetInnerHTML` is an accessor, exactly as an
 * inline arrow is and exactly as the h() path treats it.
 *
 * Before the fix the compiled template path set it ONCE in static position
 * (`_setAttr(__e0, "title", f)` resolved the function and never re-ran), and
 * in reactive position `class` / `style` / `dangerouslySetInnerHTML` did not
 * resolve a function value at all (`cx(fn)` → `class=""`, a function style
 * was dropped).
 *
 * Everything here is compiled through the REAL `transformJSX` (vitest's own
 * JSX transform never emits `_tpl`, so it cannot reproduce this). Each spec
 * renders the same JSX through h() as the reference.
 */
import { transformJSX } from '@pyreon/compiler'
import { query } from '@pyreon/test-utils'
import { _fuse, For, Fragment, h, _wrapSpread } from '@pyreon/core'
import { NATIVE_MARK } from '@pyreon/core/internal'
import { _bind, renderEffect, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import { _dispose2, _dispose3, _dispose4, _disposeN } from '../dispose-helpers'
import {
  _applyProps,
  _bindDirect,
  _cond,
  _bindProp,
  _liveSpread,
  _bindText,
  _mountChild,
  _mountSlot,
  _setAttr,
  _setAttrStatic,
  _setChild,
  _setChildAt,
  _setClass,
  _setClassStatic,
  _setHtml,
  _setHtmlStatic,
  _setProp,
  _setPropStatic,
  _setStyle,
  _setStyleOnce,
  _setValue,
  _textSlot,
  _tpl,
  hydrateRoot,
  mount,
  trackVisitorChanges,
} from '../index'
import { disableHydrationWarnings } from '../hydration-debug'
import { bindPolymorphicText } from '../mount'

const RUNTIME_DEPS = {
  _$trackVisitorChanges: trackVisitorChanges,
  _tpl,
  _cond,
  _bind,
  renderEffect,
  _bindText,
  _bindProp,
  _bindDirect,
  _applyProps,
  _setStyle,
  _setStyleOnce,
  _setAttr,
  _setAttrStatic,
  _setClass,
  _setClassStatic,
  _liveSpread,
  _wrapSpread,
  _mountSlot,
  _textSlot,
  _setChild,
  _setChildAt,
  _mountChild,
  _setHtml,
  _setHtmlStatic,
  _setValue,
  _setProp,
  _setPropStatic,
  _fuse,
  _dispose2,
  _dispose3,
  _dispose4,
  _disposeN,
  bindPolymorphicText,
  h,
  Fragment,
  For,
  signal,
}

const DEP_NAMES = Object.keys(RUNTIME_DEPS)
const DEP_VALUES = Object.values(RUNTIME_DEPS)

function assertDepsCover(code: string): void {
  for (const m of code.matchAll(/^import\s*\{([^}]*)\}\s*from\s*["'][^"']+["']/gm)) {
    for (const raw of (m[1] ?? '').split(',')) {
      const name = raw
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim()
      if (name && !DEP_NAMES.includes(name))
        {throw new Error(`[harness] the emit imports "${name}" but RUNTIME_DEPS does not provide it`)}
    }
  }
}

const lowerResidualJsx = (code: string) =>
  transformSync(code, { loader: 'jsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' })
    .code

function build(
  source: string,
  globals: Record<string, unknown>,
  ssr = false,
): (props?: Record<string, unknown>) => unknown {
  const { code } = ssr
    ? transformJSX(source, 'test.tsx', { ssr: true })
    : transformJSX(source, 'test.tsx')
  assertDepsCover(code)
  const body = lowerResidualJsx(code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, ''))
  const fn = new Function(...DEP_NAMES, ...Object.keys(globals), `${body}\nreturn App`)

  return fn(...DEP_VALUES, ...Object.values(globals)) as () => unknown
}

const hosts: HTMLElement[] = []

function host(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  hosts.push(el)

  return el
}

afterEach(() => {
  for (const h of hosts.splice(0)) h.remove()
})

function mountApp(
  source: string,
  globals: Record<string, unknown>,
  props: Record<string, unknown> = {},
) {
  const el = host()
  const dispose = mount(h(build(source, globals) as never, props), el)
  return { el, dispose }
}


/** The h() reference: the same App, never compiled to a template. */
function buildH(source: string, globals: Record<string, unknown>): () => unknown {
  const body = lowerResidualJsx(source.replace(/^export\s+/gm, ''))
  const fn = new Function('h', 'Fragment', ...Object.keys(globals), `${body}\nreturn App`)
  return fn(h, Fragment, ...Object.values(globals)) as () => unknown
}

/** Mount `source` both compiled and through h(); return a reader of both. */
function mountBoth(source: string, globals: Record<string, unknown>, props: Record<string, unknown> = {}) {
  const compiled = mountApp(source, globals, props)
  const ref = host()
  const disposeRef = mount(h(buildH(source, globals) as never, props), ref)
  const html = (el: HTMLElement) => el.innerHTML.replace(/<!--[^>]*-->/g, '')

  return {
    el: compiled.el,
    dispose: () => {
      compiled.dispose()
      disposeRef()
    },
    compiled: () => html(compiled.el),
    reference: () => html(ref),
  }
}

describe('#5182 — named accessor as an ATTRIBUTE (static position)', () => {
  it('the issue repro: title={f} with a const arrow follows its signal', () => {
    const size = signal(21)
    const { el } = mountApp(
      'function App() { const f = () => size(); return <div><span id="a" title={f} /><span id="b" title={() => size()} /></div> }',
      { size },
    )
    expect(query(el, '#a').getAttribute('title')).toBe('21')
    size.set(25)
    expect(query(el, '#a').getAttribute('title')).toBe('25')
    expect(query(el, '#b').getAttribute('title')).toBe('25')
  })

  it('class, style and dangerouslySetInnerHTML held in named accessors follow their signals', () => {
    const on = signal(false)
    const src = `function App() {
      const cls = () => (on() ? 'on' : 'off')
      const sty = () => ({ color: on() ? 'red' : 'blue' })
      const html = () => ({ __html: on() ? '<b>on</b>' : '<i>off</i>' })
      return <div><span class={cls} style={sty} /><p dangerouslySetInnerHTML={html} /></div>
    }`
    const both = mountBoth(src, { on })
    expect(both.compiled()).toBe(both.reference())
    expect(query(both.el, 'span').className).toBe('off')
    expect(query(both.el, 'span').style.color).toBe('blue')
    expect(query(both.el, 'p').innerHTML).toBe('<i>off</i>')
    on.set(true)
    expect(both.compiled()).toBe(both.reference())
    expect(query(both.el, 'span').className).toBe('on')
    expect(query(both.el, 'span').style.color).toBe('red')
    expect(query(both.el, 'p').innerHTML).toBe('<b>on</b>')
  })

  it('a module-level accessor, a helper param and a conditional that picks one all stay live', () => {
    const n = signal(1)
    const label = () => `n=${n()}`
    const src = `const cell = (get) => <td title={get} />
      function App() { return <table><tbody><tr>{cell(label)}<td data-l={label} data-c={pick ? label : 'x'} /></tr></tbody></table> }`
    const both = mountBoth(src, { label, pick: true })
    expect(both.compiled()).toBe(both.reference())
    n.set(2)
    expect(both.compiled()).toBe(both.reference())
    expect(both.compiled()).toContain('title="n=2"')
    expect(both.compiled()).toContain('data-l="n=2"')
    expect(both.compiled()).toContain('data-c="n=2"')
  })

  it('a function that takes parameters is called with none, as on the h() path', () => {
    const seen: unknown[] = []
    const g = (e?: unknown) => {
      seen.push(e)
      return 'g'
    }
    const both = mountBoth('function App() { return <div><span title={g} /></div> }', { g })
    expect(both.compiled()).toBe(both.reference())
    expect(both.compiled()).toContain('title="g"')
    expect(seen).toEqual([undefined, undefined])
  })

  it('a lowercase on* attribute holding a function is refused and never called', () => {
    let calls = 0
    const f = () => {
      calls++
      return 'alert(1)'
    }
    const { el } = mountApp('function App() { return <div><span onclick={f} /></div> }', { f })
    expect(query(el, 'span').hasAttribute('onclick')).toBe(false)
    expect(calls).toBe(0)
  })

  it('non-function values are set once, unchanged', () => {
    const both = mountBoth(
      'function App() { return <div><span title={t} class={c} data-n={n} data-u={u} /></div> }',
      { t: 'x', c: ['a', { b: true }], n: 3, u: undefined },
    )
    expect(both.compiled()).toBe(both.reference())
    expect(both.compiled()).toBe('<div><span title="x" class="a b" data-n="3"></span></div>')
  })

  it('the static binding is disposed with its component', () => {
    const n = signal(1)
    const f = () => String(n())
    const { el, dispose } = mountApp(
      'function App() { return <div><span title={f} class={f} style={s} /></div> }',
      { f, s: () => `width: ${n()}px` },
    )
    const span = query(el, 'span')
    dispose()
    n.set(2)
    expect(span.getAttribute('title')).toBe('1')
    expect(span.className).toBe('1')
    expect(span.style.width).toBe('1px')
  })
})

describe('#5182 — function-valued PROP in a reactive class / style / innerHTML', () => {
  it('class={p.c}, style={p.s} and dangerouslySetInnerHTML={p.h} resolve and follow the accessor', () => {
    const on = signal(true)
    const src =
      'function App(p) { return <div><span class={p.c} style={p.s} title={p.t} /><p dangerouslySetInnerHTML={p.h} /></div> }'
    const props = {
      c: () => (on() ? 'on' : 'off'),
      s: () => (on() ? 'color: red;' : 'color: blue;'),
      t: () => (on() ? 'yes' : 'no'),
      h: () => ({ __html: on() ? '<b>1</b>' : '<b>0</b>' }),
    }
    const both = mountBoth(src, {}, props)
    expect(both.compiled()).toBe(both.reference())
    expect(query(both.el, 'span').className).toBe('on')
    on.set(false)
    expect(both.compiled()).toBe(both.reference())
    expect(query(both.el, 'span').className).toBe('off')
    expect(query(both.el, 'span').style.color).toBe('blue')
    expect(query(both.el, 'p').innerHTML).toBe('<b>0</b>')
  })
})

describe('#5182 — SSR → hydrate', () => {
  disableHydrationWarnings()

  it('title={f} and class={f} adopt the server markup and stay live', async () => {
    const size = signal(21)
    const src =
      'function App() { const f = () => String(size()); return <div><span title={f} class={f} /><b>x</b></div> }'
    const html = await renderToString(h(build(src, { size }, true) as never, null) as never)
    expect(html).toContain('title="21"')
    expect(html).toContain('class="21"')
    const el = host()
    el.innerHTML = html
    const span = query(el, 'span')
    hydrateRoot(el, h(build(src, { size }) as never, null))
    expect(query(el, 'span')).toBe(span)
    size.set(25)
    expect(span.getAttribute('title')).toBe('25')
    expect(span.className).toBe('25')
  })
})

describe('#5182 — the specs above exercise the COMPILED template path', () => {
  it('emits the static twins rather than h() or the one-shot setters', () => {
    const code = transformJSX(
      'function App() { const f = () => size(); return <div><span title={f} class={f} style={f} dangerouslySetInnerHTML={f} /></div> }',
      'test.tsx',
    ).code
    expect(code).toContain('_setAttrStatic(__e0, "title", f)')
    expect(code).toContain('_setClassStatic(__e0, f)')
    expect(code).toContain('_setStyleOnce(__e0, f)')
    expect(code).toContain('_setHtmlStatic(__e0, f)')
  })
})

// Review of #5203: a static twin's live binding is owned by the TEMPLATE, not
// by the ambient scope. A `_cond` arm or a `_mountSlot` re-run builds its
// template outside any component scope, so a binding registered with the scope
// was never disposed: each re-run left one behind on a detached node, and they
// all kept running after unmount. `_setPropStatic` (`checked={f}`) and
// `_setChild` / `_setChildAt` (`{f}` as a text child) had the same shape on
// main. Each case counts the accessor's calls after the region re-ran.
const SINKS: { name: string; jsx: string; body: string }[] = [
  { name: 'attribute (_setAttrStatic)', jsx: '<i title={f} />', body: 'String(size())' },
  { name: 'class (_setClassStatic)', jsx: '<i class={f} />', body: "'c' + size()" },
  { name: 'style (_setStyleOnce)', jsx: '<i style={f} />', body: "'width:' + size() + 'px'" },
  { name: 'innerHTML (_setHtmlStatic)', jsx: '<i dangerouslySetInnerHTML={f} />', body: "({ __html: String(size()) })" },
  { name: 'DOM property (_setPropStatic)', jsx: '<input checked={f} />', body: 'size() > 0' },
  { name: 'sole text child (_setChild)', jsx: '<i>{f}</i>', body: 'String(size())' },
  { name: 'mixed text child (_setChildAt)', jsx: '<i>a{f}b</i>', body: 'String(size())' },
]

describe.each(SINKS)('#5182 review — a static twin is disposed with its template: $name', ({ jsx, body }) => {
  it('a _cond arm toggled 10 times leaves one live binding, and none after unmount', () => {
    const size = signal(1)
    const show = signal(true)
    const calls = { n: 0 }
    const { dispose } = mountApp(
      `function App() { const f = () => { calls.n++; return ${body} }; return <div>{() => show() ? <p>${jsx}<b /></p> : <b />}</div> }`,
      { size, show, calls },
    )
    for (let i = 0; i < 10; i++) show.set(!show())
    calls.n = 0
    size.set(2)
    expect(calls.n).toBe(1)
    dispose()
    calls.n = 0
    size.set(3)
    expect(calls.n).toBe(0)
  })

  it('a _mountSlot list re-rendered 10 times leaves one binding per row, and none after unmount', () => {
    const size = signal(1)
    const items = signal([1, 2])
    const calls = { n: 0 }
    const { dispose } = mountApp(
      `function App() { const f = () => { calls.n++; return ${body} }; return <ul>{() => items().map((x) => <li>${jsx}{x}</li>)}</ul> }`,
      { size, items, calls },
    )
    for (let i = 0; i < 10; i++) items.set([1, 2])
    calls.n = 0
    size.set(2)
    expect(calls.n).toBe(2)
    dispose()
    calls.n = 0
    size.set(3)
    expect(calls.n).toBe(0)
  })
})

// Review of #5203: a static setter that bound nothing returns `_noopDispose`,
// and the dispose helpers drop those, so a template whose static values are
// never functions registers NO cleanup, exactly as before its setters
// returned disposers. A <For> row `<tr class={r.cls}><td title={r.label}>…`
// otherwise kept a `_disposeN` closure per row with no function anywhere.
describe('#5182 review — a template that binds nothing registers no cleanup', () => {
  type Item = { $$pyreon: symbol; cleanup: (() => void) | null }
  const item = (source: string, globals: Record<string, unknown>, props: Record<string, unknown> = {}) =>
    (build(source, globals) as (p: Record<string, unknown>) => Item)(props)

  it('only non-function static values: cleanup is null', () => {
    const r = { cls: 'row', label: 'Ada', id: 1 }
    const native = item(
      'function App(p) { const r = p.r; return <tr class={r.cls} id={r.id}><td title={r.label}>{r.label}</td><td>{r.id}</td></tr> }',
      {},
      { r },
    )
    expect(native.$$pyreon).toBe(NATIVE_MARK)
    expect(native.cleanup).toBeNull()
  })

  it('a CSS-module class and a const id/for: cleanup is null', () => {
    const styles = { box: 'box_x1' }
    const native = item(
      'const ID = "f1"; function App() { return <div class={styles.box}><label for={ID}>a</label><input id={ID} /></div> }',
      { styles },
    )
    expect(native.cleanup).toBeNull()
  })

  it('one reactive binding plus static values returns that binding itself, as without the statics', () => {
    const on = signal(1)
    const r = { cls: 'row', label: 'Ada' }
    const withStatics = item(
      'function App(p) { const r = p.r; return <tr class={r.cls}><td title={r.label}>{r.label}</td><td>{on()}</td></tr> }',
      { on },
      { r },
    )
    const without = item('function App() { return <tr><td>a</td><td>{on()}</td></tr> }', { on })
    expect(typeof withStatics.cleanup).toBe('function')
    // No `_dispose2` closure around it: the same kind of disposer main returned.
    expect(String(withStatics.cleanup)).toBe(String(without.cleanup))
    withStatics.cleanup?.()
    without.cleanup?.()
  })

  it('five disposers of which two are real retain what a two-disposer template retains', () => {
    // A <For> row with three static setters and two bindings compiles to
    // `_disposeN([...5])`. Measured retained heap per row was +68 B over main
    // while `_disposeN` kept a filtered array and a loop closure; with two to
    // four real disposers left it now returns the fixed-arity closure.
    const sel = signal(0)
    const r = { id: 1, title: 't', label: signal('a') }
    const row = item(
      'function App(p) { const r = p.r; return <tr class={() => (sel() === r.id ? "x" : "")}><td>{r.id}</td><td title={r.title}>Row {r.id}</td><td>{() => r.label()}</td></tr> }',
      { sel },
      { r },
    )
    const a = () => {}
    const b = () => {}
    expect(String(row.cleanup)).toBe(String(_dispose2(a, b)))
    const noop = _disposeN([])
    expect(_disposeN([noop, a, noop])).toBe(a)
    expect(String(_disposeN([noop, a, noop, b, noop]))).toBe(String(_dispose2(a, b)))
    expect(String(_disposeN([a, b, noop, a, noop]))).toBe(String(_dispose3(a, b, a)))
    expect(String(_disposeN([a, b, a, b, noop]))).toBe(String(_dispose4(a, b, a, b)))
    row.cleanup?.()
  })

  it('a function value still registers its binding', () => {
    const size = signal(1)
    const native = item('function App() { const f = () => String(size()); return <div><i title={f} /><b /></div> }', { size })
    expect(typeof native.cleanup).toBe('function')
    native.cleanup?.()
  })
})
