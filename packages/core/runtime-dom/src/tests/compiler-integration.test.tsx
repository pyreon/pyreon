/**
 * Compiler Integration Tests
 *
 * Full pipeline: source code -> transformJSX -> runtime mount -> signal change -> DOM verification.
 *
 * The compiler emits code referencing _tpl, _bind, _bindText, _bindDirect, _rp, h.
 * We strip the import lines from compiler output, inject dependencies via Function
 * constructor, execute, mount the result, and assert DOM state.
 */
import { transformJSX } from '@pyreon/compiler'
import { query } from '@pyreon/test-utils'
import { Fragment, h, _fuse, _rp, _rpd, cx } from '@pyreon/core'
import { _bind, signal, renderEffect } from '@pyreon/reactivity'
import { _tpl, _bindText, _bindDirect, _setChild, _setChildAt } from '../template'
import { _tplNs } from '../template-ns'
import { _dispose2, _dispose3, _dispose4, _disposeN } from '../dispose-helpers'
import {
  _applyProps,
  _setAttr,
  _setAttrStatic,
  _setClassStatic,
  _setHtmlStatic,
  _setClass,
  _setStyle,
  _setStyleOnce,
  _setValue,
  _setHtml,
  _setProp,
  _setText,
  bindPolymorphicText,
  mount,
  mountChild, _bindProp,
  trackVisitorChanges,
} from '../index'

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Strip import lines from compiler output — we pass deps via Function args. */
function stripImports(code: string): string {
  return code.replace(/^import\s+.*$/gm, '').trim()
}

/** Runtime deps that the compiler output references. */
const RUNTIME_DEPS = {
  _$trackVisitorChanges: trackVisitorChanges,
  _tpl,
  _tplNs,
  _dispose2,
  _dispose3,
  _dispose4,
  _disposeN,
  _bind,
  renderEffect,
  _bindText,
  _bindProp,
  _bindDirect,
  _setChild,
  _setChildAt,
  bindPolymorphicText,
  _applyProps,
  _setStyle,
  _setStyleOnce,
  _setClass,
  _setAttr,
  _setAttrStatic,
  _setClassStatic,
  _setHtmlStatic,
  _setValue,
  _setHtml,
  _setProp,
  _setText,
  _rp,
  _rpd,
  _fuse,
  _cx: cx,
  h,
  Fragment,
  signal,
  document,
} as const

const DEP_NAMES = Object.keys(RUNTIME_DEPS)
const DEP_VALUES = Object.values(RUNTIME_DEPS)

/**
 * Compile JSX source and execute it, returning the resulting NativeItem or VNode.
 * For component definitions, pass the component source and call it separately.
 */
function compileExpression(source: string) {
  const result = transformJSX(source, 'test.tsx')
  const body = stripImports(result.code)
  return { body, code: result.code }
}

/**
 * Compile a standalone JSX expression (not a component), execute it,
 * mount it into a container, and return { container, cleanup, code }.
 */
function compileAndMount(
  source: string,
  globals: Record<string, unknown> = {},
) {
  const { body, code } = compileExpression(source)

  const globalNames = Object.keys(globals)
  const globalValues = Object.values(globals)

  // The body is an expression (e.g. _tpl(...)) — wrap in return. A call the compiler
  // writes ahead of it for a form field returns undefined and is chained.
  const fn = new Function(
    ...DEP_NAMES,
    ...globalNames,
    `return ${body.replace(/^(_\$track\w+\(\));$/gm, '$1 ||')}`,
  )

  const result = fn(...DEP_VALUES, ...globalValues)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const cleanup = mountChild(result, container)

  return { container, cleanup, code }
}

/**
 * Compile a component definition, extract the component function,
 * mount it with given props, and return { container, cleanup, code }.
 */
function compileComponent(
  source: string,
  props: Record<string, unknown> = {},
  globals: Record<string, unknown> = {},
) {
  const { body, code } = compileExpression(source)

  const globalNames = Object.keys(globals)
  const globalValues = Object.values(globals)

  // Component defs are statements like `const Comp = (props) => _tpl(...)`.
  // We execute the body then return the named component.
  // Extract the component name from the source.
  const nameMatch = body.match(/^const\s+(\w+)\s*=/)
  if (!nameMatch) throw new Error('Could not find component name in compiled output')
  const compName = nameMatch[1]

  const fn = new Function(
    ...DEP_NAMES,
    ...globalNames,
    `${body}\nreturn ${compName}`,
  )

  const Component = fn(...DEP_VALUES, ...globalValues)

  // Build reactive props (same as what the runtime does when mounting h(Comp, props))
  const container = document.createElement('div')
  document.body.appendChild(container)

  const vnode = h(Component, props)
  const cleanup = mountChild(vnode, container)

  return { container, cleanup, code }
}

function createContainer(): HTMLDivElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('compiler integration — signal text reactivity', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('signal() in text — _bindText updates DOM on signal.set', () => {
    const count = signal(0)
    const { container } = compileAndMount(
      '<div>{count()}</div>',
      { count },
    )

    expect(container.querySelector('div')!.textContent).toBe('0')

    count.set(42)
    expect(container.querySelector('div')!.textContent).toBe('42')

    count.set(-1)
    expect(container.querySelector('div')!.textContent).toBe('-1')
  })

  it('two independent signals — changing one does not affect the other', () => {
    const a = signal('hello')
    const b = signal('world')
    const { container } = compileAndMount(
      '<div><span>{a()}</span><span>{b()}</span></div>',
      { a, b },
    )

    const spans = container.querySelectorAll('span')
    expect(spans[0]!.textContent).toBe('hello')
    expect(spans[1]!.textContent).toBe('world')

    a.set('changed')
    expect(spans[0]!.textContent).toBe('changed')
    expect(spans[1]!.textContent).toBe('world')

    b.set('updated')
    expect(spans[0]!.textContent).toBe('changed')
    expect(spans[1]!.textContent).toBe('updated')
  })
})

describe('compiler integration — props reactivity', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('props.name in text — reactive via _bind', () => {
    const name = signal('Alice')
    const { container } = compileComponent(
      'const Comp = (props) => <div>{props.name}</div>',
      { name: _rp(() => name()) },
    )

    expect(container.querySelector('div')!.textContent).toBe('Alice')

    name.set('Bob')
    expect(container.querySelector('div')!.textContent).toBe('Bob')
  })

  it('const x = props.y ?? "def" — compiler inlines props.y, reactive', () => {
    const y = signal<string | undefined>(undefined)
    const { container } = compileComponent(
      'const Comp = (props) => { const x = props.y ?? "def"; return <div>{x}</div> }',
      { y: _rp(() => y()) },
    )

    // Initially undefined, so ?? "def" should produce "def"
    expect(container.querySelector('div')!.textContent).toBe('def')

    y.set('custom')
    expect(container.querySelector('div')!.textContent).toBe('custom')

    y.set(undefined)
    expect(container.querySelector('div')!.textContent).toBe('def')
  })

  it('multiple uses of same const derived from props — both update', () => {
    const y = signal('A')
    const { container } = compileComponent(
      'const Comp = (props) => { const x = props.y; return <div><span>{x}</span><p>{x}</p></div> }',
      { y: _rp(() => y()) },
    )

    expect(container.querySelector('span')!.textContent).toBe('A')
    expect(container.querySelector('p')!.textContent).toBe('A')

    y.set('B')
    expect(container.querySelector('span')!.textContent).toBe('B')
    expect(container.querySelector('p')!.textContent).toBe('B')
  })

  it('let x = props.y — NOT reactive (let is mutable, unsafe to inline)', () => {
    const y = signal('initial')
    const { container } = compileComponent(
      'const Comp = (props) => { let x = props.y; return <div>{x}</div> }',
      { y: _rp(() => y()) },
    )

    // Initial value captured at component creation time
    expect(container.querySelector('div')!.textContent).toBe('initial')

    // Signal change should NOT update — let variables are not inlined
    y.set('changed')
    expect(container.querySelector('div')!.textContent).toBe('initial')
  })
})

describe('compiler integration — class attribute reactivity', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('class={cls()} — _bindDirect updates className on signal change', () => {
    const cls = signal('active')
    const { container } = compileAndMount(
      '<div class={cls()}></div>',
      { cls },
    )

    expect(container.querySelector('div')!.className).toBe('active')

    cls.set('inactive')
    expect(container.querySelector('div')!.className).toBe('inactive')

    cls.set('')
    expect(container.querySelector('div')!.className).toBe('')
  })
})

// Regression: the template fast-path attribute setter mirrors the runtime
// `applyStaticProp` null/undefined/boolean-aria normalization via `_setAttr`.
// Compiled through the REAL transformJSX (NOT the oxc auto-runtime, which
// masked the bug by routing through h()→applyProps). Bisect: revert the
// attrSetter fix (emit raw `setAttribute`) and the `undefined`/`false`
// branches render `="undefined"` / `="false"` (present) → these fail.
describe('compiler integration — _setAttr null/boolean-aria normalization', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('aria-disabled={cond ? "true" : undefined} — undefined branch is ABSENT (not "undefined")', () => {
    // The exact recommended-ARIA shape the ui-primitives ship. `cond` is a plain
    // (non-signal) var → the non-reactive one-time _setAttr path.
    const off = compileAndMount('<button aria-disabled={cond ? "true" : undefined}>x</button>', {
      cond: false,
    })
    const btnOff = off.container.querySelector('button')!
    expect(btnOff.hasAttribute('aria-disabled')).toBe(false)
    expect(btnOff.getAttribute('aria-disabled')).toBe(null)

    const on = compileAndMount('<button aria-disabled={cond ? "true" : undefined}>x</button>', {
      cond: true,
    })
    expect(on.container.querySelector('button')!.getAttribute('aria-disabled')).toBe('true')
  })

  it('aria-invalid={() => err() ? "true" : undefined} — toggles ABSENT↔"true" reactively', () => {
    const err = signal(false)
    // Wrapped in a parent so the single element templates (a standalone void
    // self-closing element stays raw JSX and never hits the fast path).
    const { container } = compileAndMount(
      '<div><input aria-invalid={() => err() ? "true" : undefined} /></div>',
      { err },
    )
    const input = container.querySelector('input')!
    expect(input.hasAttribute('aria-invalid')).toBe(false)

    err.set(true)
    expect(input.getAttribute('aria-invalid')).toBe('true')

    // The load-bearing assertion: flipping BACK to the undefined branch REMOVES
    // the attribute (a raw setAttribute would leave a stale "true"/"undefined").
    err.set(false)
    expect(input.hasAttribute('aria-invalid')).toBe(false)
  })

  // Regression (upstream report, 2026-07): a BARE IDENTIFIER holding an
  // accessor — `aria-selected={active}` where `active` is a function — reaches
  // `_setAttr` as the raw function (the compiler cannot prove it's callable;
  // only syntactically-visible functions/signal calls get wrapped). The h()
  // path (`applyProp`) and SSR (`renderProp`) both resolve callables; the
  // template path stringified the CLOSURE SOURCE into the attribute (also an
  // SSR↔client hydration mismatch). `applyAttrProp` now resolves function
  // values first. Bisect: revert its function branch → both specs below fail
  // with the attribute containing "() =>".
  it('aria-selected={accessor} — a bare identifier holding a function resolves to its value', () => {
    const accessor = () => 'true' as const
    const { container } = compileAndMount(
      '<div><button aria-selected={accessor}>x</button></div>',
      { accessor },
    )
    const btn = container.querySelector('button')!
    expect(btn.getAttribute('aria-selected')).toBe('true')
  })

  it('aria-selected={props.active} holding an accessor — tracks its signal through the _bind frame', () => {
    const on = signal(false)
    const active = () => (on() ? 'true' : undefined)
    const { container } = compileComponent(
      'const Probe = (props) => <div><button aria-selected={props.active}>x</button></div>',
      { active },
    )
    const btn = container.querySelector('button')!
    // undefined branch → attribute ABSENT (function resolves, then the null
    // branch removes — never the stringified closure).
    expect(btn.hasAttribute('aria-selected')).toBe(false)

    on.set(true)
    expect(btn.getAttribute('aria-selected')).toBe('true')

    on.set(false)
    expect(btn.hasAttribute('aria-selected')).toBe(false)
  })

  it('hidden={cond} — boolean false is ABSENT (not hidden="false"), true is present', () => {
    const off = compileAndMount('<div hidden={cond}>a</div>', { cond: false })
    const divOff = off.container.querySelector('div')!
    expect(divOff.hasAttribute('hidden')).toBe(false)

    const on = compileAndMount('<div hidden={cond}>a</div>', { cond: true })
    const divOn = on.container.querySelector('div')!
    expect(divOn.hasAttribute('hidden')).toBe(true)
    // HTML boolean attr: presence-only, empty string value.
    expect(divOn.getAttribute('hidden')).toBe('')
  })

  it('data-x={maybe} — nullish value is ABSENT (not data-x="undefined")', () => {
    const { container } = compileAndMount('<div data-x={maybe}>a</div>', { maybe: undefined })
    expect(container.querySelector('div')!.hasAttribute('data-x')).toBe(false)
  })

  it('emitted code routes the generic attr through _setAttr, not raw setAttribute', () => {
    const { code } = compileExpression('<button aria-disabled={cond ? "true" : undefined}>x</button>')
    expect(code).toContain('_setAttr(__root, "aria-disabled", __v0)')
    expect(code).toContain('cond ? "true" : undefined)')
    expect(code).not.toContain('__root.setAttribute("aria-disabled"')
  })
})

describe('compiler integration — static content', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('purely static JSX — no bindings, renders correctly', () => {
    const { container, code } = compileAndMount(
      '<div class="box"><span>hello</span></div>',
    )

    expect(container.querySelector('div')!.className).toBe('box')
    expect(container.querySelector('span')!.textContent).toBe('hello')
    // Verify the compiler output has no reactive bindings
    expect(code).toContain('() => null')
  })
})

describe('compiler integration — SVG', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('SVG element renders correctly via _tpl', () => {
    const { container } = compileAndMount(
      '<svg><circle cx="50" cy="50" r="40"></circle></svg>',
    )

    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    const circle = container.querySelector('circle')
    expect(circle).not.toBeNull()
    expect(circle!.getAttribute('cx')).toBe('50')
    expect(circle!.getAttribute('cy')).toBe('50')
    expect(circle!.getAttribute('r')).toBe('40')
  })

  // A template rooted at a BARE SVG child (`<g>`, `<path>`, …) — the shape the
  // compiler emits for an `@pyreon/flow` edge, whose `<svg>` container has
  // reactive `<For>` children so it is NOT fully templatized and each inner
  // edge `<g>` becomes its own `_tplNs("<g>…")`. Pre-fix this parsed as HTML and
  // rendered nothing (nodes visible, connecting lines gone). We assert the
  // NAMESPACE, not `querySelector('path')` — a CSS type selector matches by
  // localName even on a broken HTML-namespaced <path>, which is exactly what
  // masked this in the flow e2e (`page.locator('svg path').count()`).
  const SVG_NS = 'http://www.w3.org/2000/svg'

  it('a bare <g><path> template is SVG-namespaced (the flow edge shape)', () => {
    const { code, container } = compileAndMount(
      '<g><path fill="none" d="M0 0 L10 10"></path></g>',
    )
    // Lock that this shape really IS templatized as a bare <g> root — else the
    // namespace assertion below proves nothing.
    expect(code).toContain('_tplNs("<g>')
    const g = container.querySelector('g')!
    expect(g).not.toBeNull()
    expect(g.namespaceURI).toBe(SVG_NS)
    const path = g.firstElementChild!
    expect(path.namespaceURI).toBe(SVG_NS)
    expect(path instanceof (globalThis as unknown as { SVGElement: typeof Element }).SVGElement).toBe(
      true,
    )
    expect(path.getAttribute('d')).toBe('M0 0 L10 10')
  })

  it('a reactive attr on a bare-SVG-rooted template stays SVG + updates', () => {
    const d = signal('M0 0')
    const { container } = compileAndMount('<path fill="none" d={() => d()}></path>', { d })
    const path = container.querySelector('path')!
    expect(path.namespaceURI).toBe(SVG_NS)
    expect(path.getAttribute('d')).toBe('M0 0')
    d.set('M5 5 L9 9')
    expect(path.getAttribute('d')).toBe('M5 5 L9 9')
    expect(path.namespaceURI).toBe(SVG_NS) // still SVG after the reactive write
  })
})

describe('compiler integration — component element with _rp', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('component prop wrapped with _rp — reactive when signal changes', () => {
    const name = signal('Alice')
    let mountCount = 0

    const MyComponent = (props: { name: string }) => {
      mountCount++
      return h('span', null, () => props.name)
    }

    // The compiler emits: <MyComponent name={_rp(() => count())} />
    // which is equivalent to h(MyComponent, { name: _rp(() => name()) })
    const container = createContainer()
    mount(h(MyComponent, { name: _rp(() => name()) }), container)

    expect(mountCount).toBe(1)
    expect(container.querySelector('span')!.textContent).toBe('Alice')

    name.set('Bob')
    expect(mountCount).toBe(1) // no remount
    expect(container.querySelector('span')!.textContent).toBe('Bob')
  })
})

describe('compiler integration — compiler output structure', () => {
  it('signal in text emits _bindText import and call', () => {
    const { code } = transformJSX('<div>{count()}</div>', 'test.tsx')
    expect(code).toContain('import { _tpl, _bindText } from "@pyreon/runtime-dom"')
    expect(code).toContain('_bindText(count,')
  })

  it('props.name emits _bindProp from @pyreon/runtime-dom (descriptor-bound prop read)', () => {
    const { code } = transformJSX(
      'const Comp = (props) => <div>{props.name}</div>',
      'test.tsx',
    )
    // A prop read lowers to `_bindProp` — bound by descriptor so an `_rpd`
    // getter's direct tier is reachable; it falls back to bindPolymorphicText
    // internally for any other getter. Imported from runtime-dom (NOT the raw
    // _bind from reactivity, which was the pre-universal-mount emit).
    expect(code).toContain('_bindProp(props, "name"')
    expect(code).toContain('_bindProp(props, "name", __t0, __root)')
  })

  it('class={cls()} emits _bindDirect', () => {
    const { code } = transformJSX('<div class={cls()}></div>', 'test.tsx')
    expect(code).toContain('_bindDirect(cls,')
    expect(code).toContain('_setClass(__root, v)')
  })

  it('component reactive prop emits _rp wrapping', () => {
    const { code } = transformJSX('<Button label={getText()} />', 'test.tsx')
    expect(code).toContain('_rp(() => getText())')
  })

  it('const from props gets inlined back to props.y in JSX', () => {
    const { code } = transformJSX(
      'const Comp = (props) => { const x = props.y; return <div>{x}</div> }',
      'test.tsx',
    )
    // Compiler inlines: const x = props.y → uses props.y directly in the binding
    expect(code).toContain('bindPolymorphicText(() => ((props.y)), __t0, __root)')
  })

  it('let from props does NOT get inlined — uses captured value', () => {
    const { code } = transformJSX(
      'const Comp = (props) => { let x = props.y; return <div>{x}</div> }',
      'test.tsx',
    )
    // let is not inlined — the JSX binding uses the captured `x` (not props.y)
    // on the STATIC path (_setChild), never the reactive bindPolymorphicText.
    // (`props.y` still appears in the `let x = props.y` declaration itself — the
    // contract is that it isn't inlined into the binding.)
    expect(code).toContain('_setChild(__root, x)')
    expect(code).not.toContain('_setChild(__root, props.y)')
    expect(code).not.toContain('bindPolymorphicText')
  })

  it('static JSX emits _tpl with null bind function', () => {
    const { code } = transformJSX(
      '<div class="box"><span>hello</span></div>',
      'test.tsx',
    )
    expect(code).toContain('() => null')
    expect(code).not.toContain('_bind')
    expect(code).not.toContain('_bindText')
  })
})

// ─── Additional edge cases ──────────────────────────────────────────────────

describe('compiler integration — prop-derived with defaults', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('props.x ?? default — starts with default, updates when set', () => {
    const x = signal<string | undefined>(undefined)
    const { container } = compileComponent(
      'const Comp = (props) => { const label = props.x ?? "fallback"; return <span>{label}</span> }',
      { x: _rp(() => x()) },
    )
    expect(container.querySelector('span')!.textContent).toBe('fallback')
    x.set('real')
    expect(container.querySelector('span')!.textContent).toBe('real')
    x.set(undefined)
    expect(container.querySelector('span')!.textContent).toBe('fallback')
  })

  it('props.x || default — falsy fallback works', () => {
    const x = signal('')
    const { container } = compileComponent(
      'const Comp = (props) => { const v = props.x || "empty"; return <span>{v}</span> }',
      { x: _rp(() => x()) },
    )
    expect(container.querySelector('span')!.textContent).toBe('empty')
    x.set('filled')
    expect(container.querySelector('span')!.textContent).toBe('filled')
  })
})

describe('compiler integration — ternary and expressions', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('ternary with signal — updates on change', () => {
    const on = signal(true)
    const { container } = compileAndMount(
      '<div>{on() ? "yes" : "no"}</div>',
      { on },
    )
    expect(container.querySelector('div')!.textContent).toBe('yes')
    on.set(false)
    expect(container.querySelector('div')!.textContent).toBe('no')
  })

  it('template literal with signal', () => {
    const name = signal('world')
    const { container } = compileAndMount(
      '<div>{`hello ${name()}`}</div>',
      { name },
    )
    expect(container.querySelector('div')!.textContent).toBe('hello world')
    name.set('Pyreon')
    expect(container.querySelector('div')!.textContent).toBe('hello Pyreon')
  })

  it('arithmetic with signal', () => {
    const n = signal(5)
    const { container } = compileAndMount(
      '<div>{n() * 2 + 1}</div>',
      { n },
    )
    expect(container.querySelector('div')!.textContent).toBe('11')
    n.set(10)
    expect(container.querySelector('div')!.textContent).toBe('21')
  })
})

describe('compiler integration — multiple attributes', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('reactive class + static id', () => {
    const cls = signal('a')
    const { container } = compileAndMount(
      '<div id="fixed" class={cls()}></div>',
      { cls },
    )
    const div = container.querySelector('div')!
    expect(div.id).toBe('fixed')
    expect(div.className).toBe('a')
    cls.set('b')
    expect(div.id).toBe('fixed')
    expect(div.className).toBe('b')
  })

  it('reactive style string', () => {
    const color = signal('red')
    const { container } = compileAndMount(
      '<div style={`color: ${color()}`}></div>',
      { color },
    )
    expect(container.querySelector('div')!.style.color).toBe('red')
    color.set('blue')
    expect(container.querySelector('div')!.style.color).toBe('blue')
  })
})

describe('compiler integration — prop-derived in attributes', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('const cls = props.class ?? "default" on class attr', () => {
    const c = signal<string | undefined>(undefined)
    const { container } = compileComponent(
      'const Comp = (props) => { const cls = props.class ?? "default"; return <div class={cls}></div> }',
      { class: _rp(() => c()) },
    )
    expect(container.querySelector('div')!.className).toBe('default')
    c.set('custom')
    expect(container.querySelector('div')!.className).toBe('custom')
  })
})

describe('compiler integration — no false inlining', () => {
  it('.map callback param not treated as props', () => {
    const { code } = transformJSX(
      'function App(props) { return <div>{items.map((item) => { const name = item.name; return <span>{name}</span> })}</div> }',
      'test.tsx',
    )
    // item.name should NOT be inlined — item is a callback param, not props
    expect(code).not.toContain('(item.name)')
  })

  it('property access obj.x where x is also a prop-derived var', () => {
    const { code } = transformJSX(
      'const Comp = (props) => { const x = props.x; return <div>{other.x}</div> }',
      'test.tsx',
    )
    // other.x should stay as other.x — not replaced with (props.x)
    // sliceExpr only replaces standalone identifiers, not property access
    expect(code).not.toContain('other.(props.x)')
  })
})

// ─── class/style binding fidelity (end-to-end DOM) ──────────────────────────
// Regression for the compiler bug where the template fast path assigned raw
// values: `class={[…]}` → "a,b", `class={{…}}` → "[object Object]",
// `style={() => ({…})}` → cssText set to an object → no styles. The setter now
// mirrors the runtime applyProp path. Bisect: revert jsx.ts/lib.rs + rebuild
// native → these fail (className "hot,x", style.color "").
describe('Compiler integration — class/style binding fidelity', () => {
  test('reactive class array renders space-joined (not "a,b") and updates', () => {
    const klass = signal('hot')
    const { container } = compileAndMount(`<div class={[klass(), 'x']}>y</div>`, { klass })
    const div = container.querySelector('div')!
    expect(div.className).toBe('hot x')
    klass.set('cold')
    expect(div.className).toBe('cold x')
  })

  test('reactive class object renders via cx (not "[object Object]")', () => {
    const on = signal(true)
    const { container } = compileAndMount(`<div class={{ active: on(), hidden: false }}>y</div>`, { on })
    const div = container.querySelector('div')!
    expect(div.className).toBe('active')
    on.set(false)
    expect(div.className).toBe('')
  })

  test('object style thunk applies + reacts (was cssText = object → no styles)', () => {
    const color = signal('red')
    const { container } = compileAndMount(`<div style={() => ({ color: color() })}>y</div>`, { color })
    const div = query(container, 'div')
    expect(div.style.color).toBe('red')
    color.set('blue')
    expect(div.style.color).toBe('blue')
  })

  test('object style literal with a signal is reactive (was a one-shot Object.assign)', () => {
    const color = signal('red')
    const { container } = compileAndMount(`<div style={{ color: color() }}>y</div>`, { color })
    const div = query(container, 'div')
    expect(div.style.color).toBe('red')
    color.set('green')
    expect(div.style.color).toBe('green')
  })

  test('STRING style thunk re-emitting the same string skips the cssText write (template _setStyle = applyStyleProp guard)', () => {
    // The compiled template path emits `_setStyle(el, expr)` — the SAME
    // exported applyStyleProp the h() path uses — so the string
    // skip-if-equal guard MUST cover both. Count cssText setter calls via a
    // per-instance shadow of the prototype accessor.
    const tick = signal(0)
    const { container } = compileAndMount(
      `<div style={() => { tick(); return 'color: red; font-size: 14px' }}>y</div>`,
      { tick },
    )
    const div = query(container, 'div')
    let proto: object | null = Object.getPrototypeOf(div.style)
    let desc: PropertyDescriptor | undefined
    while (proto !== null) {
      desc = Object.getOwnPropertyDescriptor(proto, 'cssText')
      if (desc) break
      proto = Object.getPrototypeOf(proto)
    }
    const { get, set } = desc!
    let writes = 0
    Object.defineProperty(div.style, 'cssText', {
      configurable: true,
      get() {
        return get!.call(this)
      },
      set(v: string) {
        writes++
        set!.call(this, v)
      },
    })
    // Byte-identical re-emits after the initial (pre-spy) write: the first
    // writes once more to record the serialization, the rest are skipped.
    tick.set(1)
    tick.set(2)
    tick.set(3)
    expect(writes).toBe(1)
    expect(div.style.color).toBe('red')
    delete (div.style as unknown as Record<string, unknown>).cssText
  })
})

// Regression: a reactive/forwarded `dangerouslySetInnerHTML` on a TEMPLATE-ized
// element (a multi-element static tree → `_tpl`) was bound via a generic
// `setAttribute("dangerouslySetInnerHTML", value)` → `String({__html})` →
// `dangerouslysetinnerhtml="[object Object]"` on an EMPTY element. The SSR'd
// content (e.g. a Shiki `<pre>`) therefore vanished the moment the client
// re-rendered the template. The template path now mirrors the runtime
// applyStaticProp: `el.innerHTML = value.__html`. Both backends.
describe('compiler integration — dangerouslySetInnerHTML (template path)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('applies a forwarded dangerouslySetInnerHTML as innerHTML, not a stringified attribute', () => {
    const { container } = compileComponent(
      `const CodeBlock = (props) => (
        <div class="cb">
          <div class="body">
            <div class="pre" dangerouslySetInnerHTML={props.html} />
            <button class="copy">Copy</button>
          </div>
        </div>
      )`,
      { html: { __html: '<pre class="shiki"><code>npm install x</code></pre>' } },
    )
    const pre = container.querySelector('.pre')!
    // innerHTML applied — the <pre><code> is present …
    expect(pre.querySelector('pre.shiki code')?.textContent).toBe('npm install x')
    // … and NOT stringified into a literal attribute, and not empty.
    expect(pre.getAttribute('dangerouslysetinnerhtml')).toBeNull()
    expect(pre.innerHTML).not.toContain('[object Object]')
  })

  it('updates innerHTML reactively when the source signal changes', () => {
    const html = signal({ __html: '<pre>one</pre>' })
    const { container } = compileComponent(
      `const CB = (props) => (<div class="cb"><div class="pre" dangerouslySetInnerHTML={props.html()} /><span>x</span></div>)`,
      { html },
    )
    const pre = container.querySelector('.pre')!
    expect(pre.querySelector('pre')?.textContent).toBe('one')
    html.set({ __html: '<pre>two</pre>' })
    expect(pre.querySelector('pre')?.textContent).toBe('two')
  })
})

// ─── Universal VNode[] child mounting ─────────────────────────────────────────
// A `VNode[]` (or single VNode) interpolated as a bare `{value}` child MOUNTS as
// real elements regardless of its source — prop (reactive), param / const-from-
// call (static), literal, map. Historically only the array-literal + map-const
// shapes mounted; every other source stringified to "[object Object]". The
// compiler now emits `_setChild` (static sole), `_setChildAt` (static mixed),
// and `bindPolymorphicText` (general reactive) — each of which detects a
// VNode/VNode[] value at runtime and mounts it, else falls back to text.
describe('compiler integration — universal VNode[] child mounting', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('STATIC param {items} (VNode[]) mounts real elements, not [object Object]', () => {
    // `function C({ items }) { return <ul>{items}</ul> }` — `items` is a plain
    // param of unknown type → static sole child → `_setChild(__root, items)`.
    const { container, code } = compileComponent(
      `const C = ({ items }) => (<ul>{items}</ul>)`,
      { items: [h('li', null, 'a'), h('li', null, 'b'), h('li', null, 'c')] },
    )
    expect(code).toContain('_setChild(')
    const ul = container.querySelector('ul')!
    expect(ul.querySelectorAll('li').length).toBe(3)
    expect(ul.textContent).toBe('abc')
    expect(ul.textContent).not.toContain('[object Object]')
  })

  it('STATIC const-from-call {arr} (VNode[]) mounts real elements', () => {
    // `const arr = build(); return <div>{arr}</div>` — `arr` is a const bound to
    // a call result of unknown type → static sole child → `_setChild`.
    const build = () => [h('span', null, '1'), h('span', null, '2')]
    const { container, code } = compileComponent(
      `const C = () => { const arr = build(); return <div>{arr}</div> }`,
      {},
      { build },
    )
    expect(code).toContain('_setChild(')
    const div = container.querySelector('div')!
    expect(div.querySelectorAll('span').length).toBe(2)
    expect(div.textContent).toBe('12')
  })

  it('REACTIVE prop {props.items} (VNode[]) mounts + swaps on signal change', () => {
    // `<ul>{props.items}</ul>` — a prop read → `_bindProp`, whose fallback for
    // a getter without `.direct` is the polymorphic mount. A signal-driven
    // prop re-mounts on change.
    const items = signal([h('li', null, 'x'), h('li', null, 'y')])
    const { container, code } = compileComponent(
      `const C = (props) => (<ul>{props.items}</ul>)`,
      { items },
    )
    expect(code).toContain('_bindProp(') // prop read binds by descriptor; polymorphic mount is its fallback
    const ul = container.querySelector('ul')!
    expect(ul.querySelectorAll('li').length).toBe(2)
    expect(ul.textContent).toBe('xy')

    items.set([h('li', null, 'p'), h('li', null, 'q'), h('li', null, 'r')])
    expect(ul.querySelectorAll('li').length).toBe(3)
    expect(ul.textContent).toBe('pqr')
  })

  it('STATIC mixed child a{items}b (VNode[]) mounts between its text siblings', () => {
    const { container, code } = compileComponent(
      `const C = ({ items }) => (<div>before{items}after</div>)`,
      { items: [h('b', null, 'X'), h('b', null, 'Y')] },
    )
    // An all-static run fuses into one `_setChild(_fuse(...))`; `_fuse` returns
    // the parts ARRAY when one is a VNode[], which `_setChild` mounts in order.
    expect(code).toContain('_setChild(__root, _fuse("before", items, "after"))')
    const div = container.querySelector('div')!
    expect(div.querySelectorAll('b').length).toBe(2)
    expect(div.textContent).toBe('beforeXYafter')
  })

  it('STATIC fused run with a FUNCTION part mounts it as a live child, never its source text', () => {
    const n = signal(1)
    const { container, code } = compileComponent(
      `const C = ({ live }) => (<p>n={live}!</p>)`,
      { live: () => n() },
    )
    expect(code).toContain('_setChild(__root, _fuse("n=", live, "!"))')
    const p = container.querySelector('p')!
    expect(p.textContent).toBe('n=1!')
    n.set(2)
    expect(p.textContent).toBe('n=2!')
  })

  it('STATIC fused run of primitives is ONE text node (the row fast path)', () => {
    const { container } = compileComponent(`const C = ({ i }) => (<li>Row {i} of {i}</li>)`, { i: 7 })
    const li = container.querySelector('li')!
    expect(li.childNodes.length).toBe(1)
    expect(li.textContent).toBe('Row 7 of 7')
  })

  it('STATIC primitive param {label} still renders as text (fallback path intact)', () => {
    // The polymorphic helpers must NOT regress the common string case — a plain
    // string value text-sets exactly as before.
    const { container } = compileComponent(
      `const C = ({ label }) => (<span>{label}</span>)`,
      { label: 'hello' },
    )
    const span = container.querySelector('span')!
    expect(span.textContent).toBe('hello')
    expect(span.children.length).toBe(0)
  })

  it('REACTIVE primitive prop {props.name} still text-sets on change', () => {
    const name = signal('one')
    const { container } = compileComponent(
      `const C = (props) => (<span>{props.name}</span>)`,
      { name },
    )
    const span = container.querySelector('span')!
    expect(span.textContent).toBe('one')
    name.set('two')
    expect(span.textContent).toBe('two')
  })
})

// ── `<input value>` reset default through the COMPILED path ────────────────
// The compiler emit tests assert strings; this runs the real transform through
// a real mount, which is the only thing that proves `_setValue` is wired end to
// end (imported, called, and reaching the DOM). happy-dom models `defaultValue`
// reflection and `form.reset()` faithfully — verified against Chromium before
// relying on it here — while the DIRTY-value-flag half of the contract stays in
// `input-default-value.browser.test.tsx`, where a real browser can set it.
describe('compiled <input value> establishes the reset default', () => {
  it('a reactive value binding sets the property AND the first-time default', () => {
    const text = signal('hello')
    const { container } = compileAndMount('<form><input value={text()} /></form>', { text })
    const form = container.querySelector('form')!
    const input = container.querySelector('input')!

    expect(input.value).toBe('hello')
    expect(input.defaultValue).toBe('hello')

    // A later signal write moves the live value but must NOT move the default —
    // a controlled input writes its signal from onInput, so dragging the
    // default along would quietly make form.reset() a no-op.
    text.set('changed')
    expect(input.value).toBe('changed')
    expect(input.defaultValue).toBe('hello')

    form.reset()
    expect(input.value).toBe('hello')
  })

  it('a compiled textarea gets its default too (it lives in text content)', () => {
    const text = signal('body')
    const { container } = compileAndMount('<div><textarea value={text()} /></div>', { text })
    const ta = container.querySelector('textarea')!
    expect(ta.value).toBe('body')
    expect(ta.defaultValue).toBe('body')
  })

  it('a compiled non-input `value` keeps the plain property assignment (`_setProp`)', () => {
    const pct = signal(0.25)
    const { code, container } = compileAndMount('<div><progress value={pct()} max={1} /></div>', { pct })
    expect(code).not.toContain('_setValue')
    expect(code).toContain('_setProp(__e0, "value", v)')
    expect(container.querySelector('progress')!.value).toBe(0.25)
  })
})
