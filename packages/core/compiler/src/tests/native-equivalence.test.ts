/**
 * Curated JavaScript syntax corpus with optional Rust byte-equivalence.
 * Syntax assertions run without the optional binary; parity additionally runs
 * when it is installed. Native-only warning comparisons skip loudly.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { rocketstyleCollapseKey, serializeStaticChildren, transformJSX_JS } from '../jsx'
import type { ReactivitySpan } from '../jsx'

// Load native if available
type NativeTransform = (
  code: string,
  filename: string,
  ssr: boolean,
  knownSignals: string[] | null,
  reactivityLens?: boolean,
  collapse?: unknown,
  ssrTemplate?: boolean,
  templatizeComponentChildren?: boolean,
) => {
  code: string
  usesTemplates?: boolean | null
  warnings: Array<{ message: string; line: number; column: number; code: string }>
  reactivityLens?: ReactivitySpan[] | null
  mapMappings?: string | null
}

let nativeTransform: NativeTransform | null = null

try {
  // A napi `.node` addon cannot be loaded through `await import()`, so this
  // is the legitimate `createRequire` case: the CJS-only globals are not
  // defined in a real-Node ESM run (bun defines them, which is why a
  // bun-run suite never caught it).
  const requireAddon = createRequire(import.meta.url)
  const here = dirname(fileURLToPath(import.meta.url))
  const native = requireAddon(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as {
    transformJsx: NativeTransform
  }
  nativeTransform = native.transformJsx
} catch {
  // Native not available — skip tests
}

const describeNative = nativeTransform ? describe : describe.skip

function assertJavaScript(code: string, filename = 'test.tsx') {
  expect(code).not.toBe('')
  expect(parseSync(filename, code).errors, code).toEqual([])
}

/**
 * The source map is part of the backend contract (#4418): the native binary
 * returns its `mappings` string and the JS wrapper builds the rest of the map
 * from fixed inputs, so equal `mappings` means equal maps. Checked wherever
 * the emitted code is.
 */
function expectSameMap(rs: { mapMappings?: string | null }, js: { map?: { mappings: string } }) {
  expect(rs.mapMappings ?? undefined).toBe(js.map?.mappings)
}

function compare(input: string, filename = 'test.tsx') {
  const js = transformJSX_JS(input, filename)
  assertJavaScript(js.code)
  if (!nativeTransform) return
  const rs = nativeTransform(input, filename, false, null)
  expect(rs.code).toBe(js.code)
  expectSameMap(rs, js)
}

function compareWithSignals(input: string, knownSignals: string[]) {
  const js = transformJSX_JS(input, 'test.tsx', { knownSignals })
  assertJavaScript(js.code)
  if (!nativeTransform) return
  const rs = nativeTransform(input, 'test.tsx', false, knownSignals)
  expect(rs.code).toBe(js.code)
  expectSameMap(rs, js)
}

function compareSsr(input: string) {
  const js = transformJSX_JS(input, 'test.tsx', { ssr: true })
  assertJavaScript(js.code)
  if (!nativeTransform) return
  const rs = nativeTransform(input, 'test.tsx', true, null)
  expect(rs.code).toBe(js.code)
  expectSameMap(rs, js)
}

// Compile-to-string SSR fast path (`ssrTemplate`) parity. The native backend
// must emit the SAME `_ssr(...)` string template the JS oracle does — the
// blocker that kept `ssrTemplate` JS-only until native parity landed.
function compareSsrTemplate(input: string) {
  const js = transformJSX_JS(input, 'test.tsx', { ssr: true, ssrTemplate: true })
  assertJavaScript(js.code)
  if (!nativeTransform) return
  const rs = nativeTransform(input, 'test.tsx', true, null, false, undefined, true)
  expect(rs.code).toBe(js.code)
  expectSameMap(rs, js)
}

// `templatizeComponentChildren` parity — absorbing COMPONENT children into the
// enclosing `_tpl()`. The native backend must emit the SAME template + mount
// lines the JS oracle does; this was the blocker that kept the option JS-only.
function compareTplComponents(input: string) {
  const js = transformJSX_JS(input, 'test.tsx', { templatizeComponentChildren: true })
  assertJavaScript(js.code)
  if (!nativeTransform) return
  const rs = nativeTransform(input, 'test.tsx', false, null, false, undefined, false, true)
  expect(rs.code).toBe(js.code)
  expectSameMap(rs, js)
}

function compareTplComponentsWithSignals(input: string, knownSignals: string[]) {
  const js = transformJSX_JS(input, 'test.tsx', {
    knownSignals,
    templatizeComponentChildren: true,
  })
  assertJavaScript(js.code)
  if (!nativeTransform) return
  const rs = nativeTransform(input, 'test.tsx', false, knownSignals, false, undefined, false, true)
  expect(rs.code).toBe(js.code)
  expectSameMap(rs, js)
}

// Reactivity-lens cross-backend gate (Phase 3). Asserts the Rust binary
// emits the SAME sidecar the JS oracle does. Two contracts:
//   1. ADDITIVE — `code` is byte-identical with the lens collected vs
//      not, on BOTH backends (the option never affects codegen).
//   2. PARITY — the SET of recorded spans is identical JS↔Rust.
// Spans are compared order-independently: the LSP consumer sorts before
// rendering, so traversal order is NOT part of the contract — the SET of
// codegen decisions is. Sorting by (start,end,kind,detail) makes a
// missing/extra/wrong span fail loudly while ignoring walk order.
function canon(spans: ReactivitySpan[] | null | undefined): string[] {
  return (spans ?? [])
    .map(
      (s) =>
        `${s.start}|${s.end}|${s.line}|${s.column}|${s.endLine}|${s.endColumn}|${s.kind}|${s.detail}`,
    )
    .sort()
}

function compareLens(input: string, filename = 'test.tsx') {
  const jsOff = transformJSX_JS(input, filename)
  const jsOn = transformJSX_JS(input, filename, { reactivityLens: true })
  assertJavaScript(jsOn.code, filename)
  expect(jsOn.code).toBe(jsOff.code)
  expect(jsOff.reactivityLens == null).toBe(true)
  const j = canon(jsOn.reactivityLens)
  expect(j.length).toBeGreaterThan(0)
  if (!nativeTransform) return
  const rsOff = nativeTransform(input, filename, false, null, false)
  const rsOn = nativeTransform(input, filename, false, null, true)
  expect(rsOn.code).toBe(rsOff.code)
  expect(rsOn.code).toBe(jsOn.code)
  expectSameMap(rsOn, jsOn)
  expect(rsOff.reactivityLens == null).toBe(true)
  expect(canon(rsOn.reactivityLens)).toEqual(j)
}

// ─── Cross-backend equivalence ──────────────────────────────────────────────

describe('JS syntax and optional native parity — class/style binding fidelity', () => {
  const sig = `import { signal } from '@pyreon/reactivity'\nconst c = signal(0); const a = signal(true); const t = signal('x')\n`
  // class — cx-normalizing form (array/object → cx, string passthrough)
  test('class array', () => compare(`${sig}export const X = () => <div class={[t(), 'x']}>y</div>`))
  test('class object', () =>
    compare(`${sig}export const X = () => <div class={{ active: a() }}>y</div>`))
  test('class string ternary', () =>
    compare(`${sig}export const X = () => <div class={c() > 10 ? 'hot' : 'cold'}>y</div>`))
  test('class non-reactive', () => compare(`export const X = () => <div class={someVar}>y</div>`))
  test('style non-reactive → _setStyleOnce, reactive sibling keeps _setStyle', () =>
    compare(
      `${sig}export const X = (p) => <ul><For each={() => xs()} by={(it) => it.id}>{(it) => <li style={\`top:\${it.y}px\`}><b style={t}>y</b></li>}</For></ul>`,
    ))
  test('class direct signal ref', () =>
    compare(`${sig}export const X = () => <div class={t}>y</div>`))
  // single-disposer fast path: `return __d0` (no wrapper closure) — JS + Rust
  // must agree byte-for-byte on both the fast path and the multi-disposer wrapper.
  test('single-disposer template', () =>
    compare(`${sig}export const X = () => <div class="row"><span>{t()}</span></div>`))
  test('multi-disposer template', () =>
    compare(
      `${sig}export const X = () => <div class="row"><span>{t()}</span><span>{c()}</span></div>`,
    ))
  // dangerouslySetInnerHTML — must mirror the runtime (innerHTML = value.__html),
  // not a generic setAttribute (which stringifies the object to "[object Object]").
  // The wrapper div forces template-ization so the attr binding goes through attr_setter.
  test('dangerouslySetInnerHTML forwarded prop', () =>
    compare(
      `export const X = (props) => <div class="cb"><div dangerouslySetInnerHTML={props.html} /></div>`,
    ))
  test('dangerouslySetInnerHTML direct signal ref', () =>
    compare(
      `${sig}export const X = () => <div class="cb"><div dangerouslySetInnerHTML={t} /></div>`,
    ))
  // Both halves of the data-pyreon-html declaration: the empty element gets it
  // (adoption-eligible), the children-bearing one does NOT (the marker is baked
  // only for a template-empty element) — locked in BOTH backends byte-identically.
  test('dangerouslySetInnerHTML static-object payload (declaration baked)', () =>
    compare(
      `export const X = () => <div class="cb"><div dangerouslySetInnerHTML={{ __html: '<b>x</b>' }} /></div>`,
    ))
  test('dangerouslySetInnerHTML with children (declaration suppressed)', () =>
    compare(
      `export const X = (props) => <div class="cb"><div dangerouslySetInnerHTML={props.html}><span>kid</span></div></div>`,
    ))
  // style — object-aware form (object → Object.assign, string → cssText)
  test('style object literal (reactive)', () =>
    compare(`${sig}export const X = () => <div style={{ color: t() }}>y</div>`))
  test('style object thunk (reactive)', () =>
    compare(`${sig}export const X = () => <div style={() => ({ color: t() })}>y</div>`))
  test('style string template', () =>
    compare(`${sig}export const X = () => <div style={\`color: \${t()}\`}>y</div>`))
  test('style static object (one-shot)', () =>
    compare(`export const X = () => <div style={{ color: 'red' }}>y</div>`))
})

describe('JS syntax and optional native parity — basic', () => {
  test('simple signal child', () => compare('<div>{count()}</div>'))
  test('static string child', () => compare('<div>{"static"}</div>'))
  test('numeric child', () => compare('<div>{42}</div>'))
  test('null child', () => compare('<div>{null}</div>'))
  test('boolean true child', () => compare('<div>{true}</div>'))
  test('boolean false child', () => compare('<div>{false}</div>'))
  test('undefined child', () => compare('<div>{undefined}</div>'))
  test('arrow function child', () => compare('<div>{() => count()}</div>'))
  test('ternary with call', () => compare('<div>{a() ? b : c}</div>'))
  test('ternary without call', () => compare('<div>{a ? b : c}</div>'))
  test('logical AND with JSX', () => compare('<div>{show() && <span />}</div>'))
  test('template literal with call', () => compare('<div>{`hello ${name()}`}</div>'))
  test('template literal static', () => compare('<div>{`hello`}</div>'))
  test('tagged template', () => compare('<div>{css`color: red`}</div>'))
  test('binary with call', () => compare('<div>{count() + 1}</div>'))
  test('binary without call', () => compare('<div>{a + b}</div>'))
  test('member call', () => compare('<div>{obj.getValue()}</div>'))
  test('chained method', () => compare('<div>{items().map(x => x)}</div>'))
  test('empty expression', () => compare('<div>{/* comment */}</div>'))
  test('plain text', () => compare('<div>hello world</div>'))
  test('no JSX', () => compare('const x = 1 + 2'))
  test('empty element', () => compare('<div></div>'))
  test('self-closing', () => compare('<br />'))
})

describe('JS syntax and optional native parity — props', () => {
  test('dynamic class', () => compare('<div class={activeClass()} />'))
  test('dynamic style', () => compare('<div style={styles()} />'))
  test('string class', () => compare('<div class="foo" />'))
  test('expression string class', () => compare('<div class={"foo"} />'))
  test('onClick handler', () => compare('<button onClick={handleClick} />'))
  test('onInput handler', () => compare('<input onInput={handler} />'))
  test('key prop', () => compare('<div key={id} />'))
  test('ref prop', () => compare('<div ref={myRef} />'))
  test('already wrapped', () => compare('<div class={() => cls()} />'))
  test('object style', () => compare('<div style={{ color: "red" }} />'))
  test('object style with call', () => compare('<div style={{ color: theme() }} />'))
  test('boolean shorthand', () => compare('<input disabled />'))
  test('data attribute', () => compare('<div data-id={getId()} />'))
  test('conditional prop', () => compare("<div title={isActive() ? 'yes' : 'no'} />"))
})

describe('JS syntax and optional native parity — components', () => {
  test('reactive prop with _rp', () => compare('<MyComponent value={count()} />'))
  test('_rp import', () => compare('<Button label={getText()} />'))
  test('static prop', () => compare('<Button size={12} />'))
  test('event handler on component', () => compare('<Button onClick={handleClick} />'))
  test('arrow prop', () => compare('<Button render={() => "hello"} />'))
  test('children expression', () => compare('<MyComponent>{count()}</MyComponent>'))
  test('multiple reactive props', () => compare('<Comp a={x()} b={y()} c={12} />'))
  test('children prop', () => compare('<Comp children={items()} />'))
  test('spread on component', () => compare('<Comp {...getProps()} label="hi" />'))
  test('ternary in component prop', () => compare("<Comp x={a() ? 'yes' : 'no'} />"))
  test('template literal in component prop', () => compare('<Comp label={`${count()} items`} />'))
  // #4368: one rule for every component form — a member tag is a component,
  // and an identifier is a DOM element only when it starts with [a-z].
  test('member-tag component props', () =>
    compare('function A(props) { return <div><m.X a={props.b} /><UI.Btn a={props.b + 1} {...props} /><a.b.C>{props.x}</a.b.C></div> }'))
  test('lowercase member tag is a component', () =>
    compare('function A(props) { return <motion.div a={props.b} {...props} /> }'))
  test('a template as the only child of a member tag', () =>
    compare('function A(props) { return <Ctx.Provider value={1}><div class={props.c}>x</div></Ctx.Provider> }'))
  test('underscore / dollar identifiers are components', () =>
    compare('function A(props) { return <section><_Foo a={props.b}>{props.x}</_Foo><$Bar {...props} /></section> }'))
  test('member-tag component child under SSR template', () => {
    compareSsrTemplate('function A(props) { return <section><m.X a={props.b} /><b>{props.c}</b></section> }')
  })
})

describe('JS syntax and optional native parity — template emission', () => {
  test('nested elements', () => compare('<div><span>hello</span></div>'))
  test('single element with text', () => compare('<div>hello</div>'))
  test('component child bails', () => compare('<div><MyComponent /></div>'))
  test('root spread with _applyProps', () => compare('<div {...props}><span /></div>'))
  test('inner spread bails', () => compare('<div><span {...innerProps} /></div>'))
  // A keyed root is templated, its key verbatim as `_tpl`'s fourth argument
  // (flag 1: the item builds at its mount). Every shape that keeps h() is here
  // too, so the two backends cannot drift on the eligibility rule.
  test('keyed root templates with its key', () => compare('<div key={id}><span /></div>'))
  test('keyed root in a keyed .map hole', () =>
    compare('<table><tbody>{rows().map((r) => <tr key={r.id}><td>{r.id}</td><td>{r.label()}</td><td>{r.done() ? <b>y</b> : <i>n</i>}</td></tr>)}</tbody></table>'))
  test('keyed root: string key, escaped', () => compare('<ul>{xs().map((x) => <li key="a\\b">{x}</li>)}</ul>'))
  test('keyed root: parenthesized key after non-ASCII text', () =>
    compare('<ul><li>é ü</li>{xs().map((x) => <li key={(x.id)}>ž{x.n}</li>)}</ul>'))
  test('keyed root: key with TS syntax and a comment', () =>
    compare('<ul>{xs().map((x) => <li key={/* k */ `k-${x.id}` as string}>{x.n}</li>)}</ul>'))
  test('keyed SVG root carries flags 3', () => compare('<svg>{xs().map((x) => <g key={x.id}><path d="M0" /></g>)}</svg>'))
  test('last key wins', () => compare('<ul>{xs().map((x) => <li key={x.a} key={x.b}>x</li>)}</ul>'))
  test('keyed root under a fragment', () => compare('<ul>{xs().map((x) => <><li key={x.id}>x</li></>)}</ul>'))
  test('nested key is dropped, template kept', () => compare('<ul><li key="a">a</li><li key={b}>b</li></ul>'))
  test('keyed root with a spread stays h() (either order)', () =>
    compare('<ul>{xs().map((x) => <li key={x.id} {...x.p}>a</li>)}{xs().map((x) => <li {...x.p} key={x.id}>a</li>)}</ul>'))
  test('keyed root whose key cannot be emitted exactly stays h()', () =>
    compare('<ul>{xs().map((x) => <li key="a&amp;b">a</li>)}{xs().map((x) => <li key>a</li>)}{xs().map((x) => <li key={<b />}>a</li>)}</ul>'))
  // An element in a spread child is no direct child: braces around it are a syntax error.
  test.each(['{...[@, @]}', '{...@}', 't{...(on() ? [@] : [])}u', '{...f({ a: @ })}', '{...xs.map(() => @)}'])(
    'an element in a spread child: %s',
    (child) => {
      for (const element of ['<i>x</i>', '<i>{x()}</i>', '<><i>x</i>y</>', '<C><i {...p}>{x()}</i></C>']) {
        const kids = child.replaceAll('@', element)
        compare(`<b>${kids}</b>`)
        compare(`<C>${kids}</C>`)
        compare(`<>${kids}</>`)
      }
    },
  )
  // #4473: a property-only prop (no content attribute under its own name)
  // bails the element to h() in both backends.
  test.each([
    'children',
    'innerHTML',
    'textContent',
    'innerText',
    'outerHTML',
    'outerText',
    'defaultValue',
    'defaultChecked',
    'defaultSelected',
    'defaultMuted',
    'currentTime',
    'playbackRate',
    'defaultPlaybackRate',
    'volume',
    'srcObject',
    'acceptCharset',
    'httpEquiv',
  ])('property-only %s bails (dynamic and literal)', (name) =>
    compare(`<section><div ${name}={x()} /><p ${name}="lit" /></section>`),
  )
  test('static class in HTML', () => compare('<div class="box"><span /></div>'))
  test('boolean attr in HTML', () => compare('<div><input disabled /></div>'))
  test('_bindDirect for signal class', () => compare('<div class={cls()}><span /></div>'))
  test('_bindText for signal child', () => compare('<div><span>{name()}</span></div>'))
  test('static expression text', () => compare('<div><span>{label}</span></div>'))
  test('delegated event', () => compare('<div><button onClick={handler}>click</button></div>'))
  test('element children indexing', () => compare('<div><span>{a()}</span><em>{b()}</em></div>'))
  test('deep nesting', () => compare('<table><tbody><tr><td>{text()}</td></tr></tbody></table>'))
  test('className to class mapping', () => compare('<div className="box"><span /></div>'))
  test('htmlFor mapping', () => compare('<div><label htmlFor="name">Name</label></div>'))
  test('fragment inlining', () => compare('<div><><span>text</span></></div>'))
  test('expression with JSX bails', () => compare('<div><span />{show() && <em />}</div>'))
  test('mixed text + element + expr', () => compare('<div>hello<span />{name()}</div>'))
  test('multiple expressions', () => compare('<div><span>{a()}{b()}</span></div>'))
  test('void element', () => compare('<div><br /><span>text</span></div>'))
  test('ref in template (object)', () => compare('<div ref={myRef}><span /></div>'))
  test('ref in template (arrow)', () => compare('<div ref={(el) => { myEl = el }}><span /></div>'))
  // #4390: every ref lowers to a `_ref` disposer, so several refs, a ref beside
  // other disposers, a ref after a slot and a ref in a <For> row all combine.
  test('two refs in one template', () => compare('<div ref={a}><span ref={(el) => b.set(el)} /></div>'))
  test('ref after a slot', () => compare('<div>{items().map((i) => <b>{i}</b>)}<span ref={r} /></div>'))
  test('ref beside a reactive text', () => compare('<p ref={r}>{count()}</p>'))
  test('ref in a For row', () => compare('<ul><For each={rows} by={(x) => x}>{(x) => <li ref={r}>{x}</li>}</For></ul>'))
  // #4764: a ref runs after its element's children lines (and after a deferred `<select value>`).
  test('ref over slot placeholders', () => compare('<p ref={r}><s />{v}{() => vn}{x()}</p>'))
  test('nested refs run children first', () => compare('<div ref={a}><span ref={b}>{v}</span><i ref={c} /></div>'))
  test('ref beside a select value', () => compare('<select ref={r} value={sel()}>{opts()}</select>'))
  test('ref after attribute effects', () => compare('<div ref={r} class={`a ${cls()}`} title={tip()}><i ref={q} />{v}</div>'))
  test('spread refs deferred', () => compare('<p {...p}><s {...make()} />{v}<b ref={r} {...q} /></p>'))

  // Regression: a child element with a block-arrow ref AND adjacent
  // reactive props used to emit `const __e0 = __root.children[N]`
  // followed by `((el) => { ... })(__e0)` with NO `;` between, so JS's
  // ASI merged them into one expression `const __e0 = X((el) => ...)(__e0)`
  // (calling X as fn, self-referencing __e0). Both backends now append
  // `;` to every bind line. This test asserts both emit the SAME `;`-
  // terminated output and the chained-call shape never appears.
  test('block-arrow ref on child element with adjacent reactive prop', () => {
    const input = '<div><span ref={(el) => { x = el }} data-state={cls()} /></div>'
    compare(input)
    // Tighter assertion: neither backend may emit the silent-merge shape.
    const js = transformJSX_JS(input, 'test.tsx')
    expect(js.code).not.toMatch(/firstElementChild\(\(/)
    expect(js.code).toMatch(/const __e0 = __root\.firstElementChild;/)
    if (!nativeTransform) return
    const rs = nativeTransform(input, 'test.tsx', false, null)
    expect(rs.code).not.toMatch(/firstElementChild\(\(/)
    expect(rs.code).toMatch(/const __e0 = __root\.firstElementChild;/)
  })
  test('non-delegated event', () => compare('<div onMouseEnter={handler}><span /></div>'))
  test('style object in template', () => compare('<div style={{ overflow: "hidden" }}>text</div>'))
  test('style string in template', () => compare('<div style="color: red">text</div>'))
  test('reactive style in template', () => compare('<div style={() => getStyle()}>text</div>'))
  test('tabindex numeric attr', () => compare('<div tabindex={0}><span /></div>'))
  test('hidden=true', () => compare('<div hidden={true}><span /></div>'))
  test('hidden=false', () => compare('<div hidden={false}><span /></div>'))
  test('hidden=null', () => compare('<div hidden={null}><span /></div>'))
  test('hidden=undefined', () => compare('<div hidden={undefined}><span /></div>'))
  test('one-time set for variable', () => compare('<div title={someVar}><span /></div>'))
  test('benchmark-like row', () =>
    compare('<tr class={cls()}><td class="id">{String(row.id)}</td><td>{row.label()}</td></tr>'))
  test('direct ref through a literal index', () =>
    compare('<tr><td class={row.q[0].cls()}>{row.q[0].elapsed()}</td><td>{row.q["a"].v()}</td></tr>'))
  test('direct ref through TS type layers', () =>
    compare('<tr><td>{(row.c as C).v()}</td><td>{row.c!.v()}</td><td class={(row.q[1] as C).cls()}>x</td></tr>'))
  test('direct ref with a dynamic index stays general', () =>
    compare('<tr><td>{row.q[i].v()}</td><td class={row.q[i].cls()}>x</td></tr>'))
})

describe('JS syntax and optional native parity — hoisting', () => {
  test('static JSX child', () => compare('<div>{<span>Hello</span>}</div>'))
  test('static self-closing', () => compare('<div>{<br />}</div>'))
  test('dynamic JSX not hoisted', () => compare('<div>{<span class={cls()}>text</span>}</div>'))
  test('static with string prop', () => compare('<div>{<span class="foo">text</span>}</div>'))
  test('multiple hoists', () => compare('<div>{<span>A</span>}{<span>B</span>}</div>'))
  test('static fragment', () => compare('<div>{<>text</>}</div>'))
  test('dynamic fragment not hoisted', () => compare('<div>{<>{count()}</>}</div>'))
  test('spread prevents hoisting', () => compare('<div>{<span {...props}>text</span>}</div>'))
  test('static boolean attr', () => compare('<div>{<input disabled />}</div>'))
  test('static true expression', () => compare('<div>{<input disabled={true} />}</div>'))
  test('static false expression', () => compare('<div>{<input disabled={false} />}</div>'))
  test('static null expression', () => compare('<div>{<input disabled={null} />}</div>'))
  test('static numeric expression', () => compare('<div>{<input tabindex={0} />}</div>'))
  test('empty expression child', () => compare('<div>{<span>{/* comment */}</span>}</div>'))
  test('nested static element', () => compare('<div>{<div><span>text</span></div>}</div>'))
  test('nested static self-closing', () => compare('<div>{<div><br /></div>}</div>'))
  test('nested static fragment', () => compare('<div>{<div><>text</></div>}</div>'))
})

describe('JS syntax and optional native parity — pure calls', () => {
  test('Math.max static', () => compare('<div>{Math.max(5, 10)}</div>'))
  test('JSON.stringify static', () => compare('<div>{JSON.stringify("hello")}</div>'))
  test('JSON.stringify non-static', () => compare('<div>{JSON.stringify({a: 1})}</div>'))
  test('Math.max with signal', () => compare('<div>{Math.max(count(), 10)}</div>'))
  test('unknown function', () => compare('<div>{unknownFn(5)}</div>'))
  test('Math.floor static', () => compare('<div>{Math.floor(3.14)}</div>'))
  test('Number.parseInt', () => compare('<div>{Number.parseInt("42", 10)}</div>'))
})

describe('JS syntax and optional native parity — props detection', () => {
  test('props.x in child', () => compare('function Comp(props) { return <div>{props.name}</div> }'))
  test('props.x in attr', () =>
    compare('function Comp(props) { return <div class={props.cls}></div> }'))
  test('prop-derived inline', () =>
    compare('function Comp(props) { const x = props.name ?? "anon"; return <div>{x}</div> }'))
  test('prop-derived in attr', () =>
    compare(
      'function Comp(props) { const align = props.alignX ?? "left"; return <div class={align}></div> }',
    ))
  test('splitProps tracking', () =>
    compare(
      'function Comp(props) { const [own, rest] = splitProps(props, ["x"]); const v = own.x ?? 5; return <div>{v}</div> }',
    ))
  test('non-component not tracked', () =>
    compare('function helper(props) { const x = props.y; return x }'))
  test('signal alongside props', () =>
    compare('function Comp(props) { return <div>{count()}</div> }'))
  test('arrow component', () => compare('const Comp = (props) => <div>{props.x}</div>'))
  test('prop used multiple times', () =>
    compare('function Comp(props) { const x = props.a ?? "def"; return <div class={x}>{x}</div> }'))
})

// The members of a class are one statement, so only the function can end its own names.
describe('JS syntax and optional native parity — a name ends with its function', () => {
  const FIRST = ['m(y) { return <b>{y.q}</b> }', 'm(y) { const z = y.q; return <b>{z}</b> }', 'm = (y) => <b>{y.q}</b>;', 'static m = function (y) { return <b>{y.q}</b> };']
  const THEN = [
    'n() { return <p>{y.p}</p> }',
    'get g() { return <p title={y.p}>x</p> }',
    'f = () => <Row a={y.p} />',
    'static { log(<p>{y.p}</p>) }',
    'constructor() { this.a = <p {...y}>x</p> }',
  ]
  for (const first of FIRST) {
    for (const then of THEN) {
      const source = `import { y } from './y'\nexport class A { ${first} ${then} }`
      test(`${first} ${then}`, () => {
        compare(source)
        compareSsrTemplate(source)
        compareTplComponents(source)
      })
    }
  }

  test('a signal that two functions shadow', () => {
    const source = `const x = signal(0); const row = () => <i/>; function C(x, row) { const f = (x, row) => <i>{x}{row()}</i>; return <b title={x}>{x}{row()}</b> }`
    compare(source)
    compareSsrTemplate(source)
    compareTplComponents(source)
  })
})

describe('JS syntax and optional native parity — a source hole that is an argument', () => {
  const CHILDREN = ['{(a, <b/>)}', 'x {(a, <b/>)} y', '<Ok/>{(a, b, on ? <b/> : null)}', '{(a, l.map((i) => <b>{i}</b>))}', '{(a, <b>{s()}</b>) as any}', '<svg>{(a, <g/>)}</svg>', '{() => (a, <b/>)}']
  for (const child of CHILDREN) {
    test(child, () => {
      const source = `const s = signal(0); export const A = () => <p>${child}</p>`
      compare(source)
      compareSsrTemplate(source)
      compareTplComponents(source)
    })
  }

  test('an async row keeps its source on the server', () => {
    for (const row of ['async (i) => <li>{await load(i)}</li>', 'async ({ i }) => <li>{await load(i)}</li>']) {
      for (const list of [`{l.map(${row})}`, `<For each={l} by={(i) => i}>{${row}}</For>`]) {
        const source = `export const A = () => <ul>${list}</ul>`
        compareSsrTemplate(source)
        expect(transformJSX_JS(source, 'a.tsx', { ssr: true, ssrTemplate: true }).code).toContain('async (')
      }
    }
  })
})

describe('JS syntax and optional native parity — transitive derivation', () => {
  // #4300: a JSX-bearing prop-derived const is referenced, never inlined.
  test('element const nested in another const, passed as a component prop (issue shape)', () =>
    compare(
      'export function W(props) { const img = useImage(props); const imgEl = <img src={img.src} alt={props.alt} />; const imageEl = img.hasFormats ? <picture>{imgEl}</picture> : imgEl; return <C image={imageEl} /> }',
    ))
  test('JSX ternary / logical / function const under SSR', () =>
    compareSsr(
      'function W(props) { const a = props.f ? <b>t</b> : <i>u</i>; const b = props.f && <b>{props.x}</b>; const c = () => <b>{props.x}</b>; return <div>{a}{b}{c()}<C p={a} /></div> }',
    ))
  test('simple chain', () =>
    compare('function Comp(props) { const a = props.x; const b = a + 1; return <div>{b}</div> }'))
  test('non-prop const', () =>
    compare('function Comp(props) { const x = 42; return <div>{x}</div> }'))
  test('let not tracked', () =>
    compare('function Comp(props) { let x = props.y; x = "override"; return <div>{x}</div> }'))
  test('deep chain', () =>
    compare(
      'function Comp(props) { const a = props.x; const b = a + 1; const c = b * 2; return <div>{c}</div> }',
    ))
  test('mixed props and signals', () =>
    compare('function Comp(props) { return <div class={`${props.base} ${count()}`}></div> }'))
  // ARROW / function-EXPRESSION components: the prop-derived span lookup must
  // descend into the component body (it lives one function level below the
  // top-level statement). Pre-fix, find_init_expression_by_span never reached
  // these, so transitive resolution fell back to raw source — `const b = a + 1`
  // emitted `(a + 1)` (a unresolved, reactivity lost) instead of `((props.x) + 1)`.
  // Function-DECLARATION components masked the bug (their body IS descended).
  test('arrow component — transitive chain', () =>
    compare(
      'const Comp = (props) => { const a = props.x; const b = a + 1; return <div>{b}</div> }',
    ))
  test('arrow component — deep chain', () =>
    compare(
      'const Comp = (props) => { const a = props.x; const b = a; const c = b + 1; return <div>{c}</div> }',
    ))
  test('export const arrow component — transitive chain', () =>
    compare(
      'export const Comp = (props) => { const a = props.x; const b = a + 1; return <div>{b}</div> }',
    ))
  test('arrow component — transitive in attr', () =>
    compare(
      'const Comp = (props) => { const base = props.cls; const full = base + " on"; return <div class={full}></div> }',
    ))
  test('function-expression component — transitive chain', () =>
    compare(
      'const Comp = function (props) { const a = props.x; const b = a + 1; return <div>{b}</div> }',
    ))
  test('export default arrow component — transitive chain', () =>
    compare(
      'export default (props) => { const a = props.x; const b = a + 1; return <div>{b}</div> }',
    ))
  test('export default arrow component — 1-level prop read', () =>
    compare('export default (props) => { return <div>{props.x}</div> }'))
  test('function-expression component — 1-level prop read', () =>
    compare('const Comp = function (props) { return <div>{props.x}</div> }'))
})

// A prop-derived const referenced inside an event-handler / accessor function
// body is a DEFERRED read — it must inline to the live prop source so the
// handler reads the current value, not a setup-time snapshot. JS descends one
// level into the binding-function's body (`accessesProps`'s child-skip skips
// NESTED functions but yields the body as a child); RS previously returned
// false for any arrow/function in `accesses_props`, so the native backend shipped
// the stale-capture form in production (the dispatcher prefers native). The
// gate-only `fn_body_accesses_props` restores the 1-level descent; the inliner
// already matched JS once the gate passes. These lock both the descent AND the
// nested-function skip (so they can't drift back to either extreme).
describe('JS syntax and optional native parity — prop-derived in handler/accessor bodies', () => {
  test('inline arrow handler inlines prop-derived (live read)', () =>
    compare(
      'const C = (props) => { const a = props.x; return <button onClick={() => send(a)}>g</button> }',
    ))
  test('block-body multi-statement handler', () =>
    compare(
      'const C = (props) => { const a = props.x; return <button onClick={(e) => { e.preventDefault(); send(a) }}>g</button> }',
    ))
  test('two prop-derived in one handler', () =>
    compare(
      'const C = (props) => { const a = props.x; const b = props.y; return <button onClick={() => send(a, b)}>g</button> }',
    ))
  test('direct props in handler stays props', () =>
    compare('const C = (props) => <button onClick={() => send(props.x)}>g</button>'))
  test('handler with if/for/try body shapes', () =>
    compare(
      'const C = (props) => { const a = props.x; return <button onClick={() => { if (a) { send(a) } for (let i = 0; i < a; i++) {} try { use(a) } catch (e) {} }}>g</button> }',
    ))
  // The nested-function SKIP: a prop-derived ref reachable only through a
  // DEEPER function stays raw (JS's child-skip) — must not over-inline.
  test('nested arrow inside handler stays raw (skip)', () =>
    compare(
      'const C = (props) => { const a = props.x; return <button onClick={() => foo(() => send(a))}>g</button> }',
    ))
  test('arrow-returning-arrow handler stays raw (skip)', () =>
    compare(
      'const C = (props) => { const a = props.x; return <button onClick={() => () => send(a)}>g</button> }',
    ))
  test('function arg in a JSX-child call (not a handler) stays raw', () =>
    compare('const C = (props) => { const a = props.x; return <s>{foo(() => send(a))}</s> }'))
  test('local shadow inside handler is not inlined', () =>
    compare(
      'const C = (props) => { const a = props.x; return <button onClick={() => { const a = 5; send(a) }}>g</button> }',
    ))
})

// A SEPARATELY-DECLARED function const whose body reads a prop-derived var (or
// props directly) registers as prop-derived, so its use site inlines the value
// — the deferred function reads the LIVE prop, not a setup-time snapshot. JS
// descends into function bodies in `referencesPropDerived` / `readsFromProps`
// (membership-only, no shadow filter); RS previously had `_ => false` arms, so a
// named handler (`const f = () => send(a); onClick={f}`) or locally-called fn
// (`const f = () => i; {f()}`) shipped the stale-capture form on the native
// backend. Closed by function-body descent in both registration helpers + a
// prop-derived-callee resolution in the `_bindText` nullary-call fast path.
describe('JS syntax and optional native parity — prop-derived in separately-declared functions', () => {
  test('named handler reference inlines f value (live read)', () =>
    compare(
      'const C = (props) => { const a = props.x; const f = () => send(a); return <button onClick={f}>g</button> }',
    ))
  test('named block-body handler reference', () =>
    compare(
      'const C = (props) => { const a = props.x; const f = (e) => { e.preventDefault(); send(a) }; return <form onSubmit={f}><i/></form> }',
    ))
  test('local function called in JSX expression rewrites to live read', () =>
    compare(
      'const C = (props) => { const i = props.start; const f = () => { for (let i = 0; i < 3; i++) {} return i }; return <s>{f()}</s> }',
    ))
  test('simple local function call', () =>
    compare(
      'const C = (props) => { const a = props.x; const f = () => a + 1; return <s>{f()}</s> }',
    ))
  test('function reading props directly registers + inlines', () =>
    compare(
      'const C = (props) => { const f = () => props.x; return <button onClick={f}>g</button> }',
    ))
  test('local shadow inside named function is over-registered like JS', () =>
    compare(
      'const C = (props) => { const a = props.x; const f = () => { const a = 5; send(a) }; return <button onClick={f}>g</button> }',
    ))
  test('function NOT reading props/prop-derived stays a raw reference', () =>
    compare(
      'const C = (props) => { const f = () => send(1); return <button onClick={f}>g</button> }',
    ))
  test('transitive: const used in a named function body', () =>
    compare(
      'const C = (props) => { const a = props.x; const b = a + 1; const f = () => use(b); return <button onClick={f}>g</button> }',
    ))
})

// ─── Edge cases that previously broke ───────────────────────────────────────

describe('JS syntax and optional native parity — TypeScript syntax', () => {
  test('as expression in prop', () =>
    compare('function C(props) { return <div>{(props.x as string)}</div> }'))
  test('as in variable init', () =>
    compare(`
    function C(props) {
      const items = props.data as any[]
      return <div>{items}</div>
    }
  `))
  test('non-null assertion', () => compare('function C(props) { return <div>{props.name!}</div> }'))
  test('satisfies', () =>
    compare('function C(props) { return <div>{(props.x satisfies string)}</div> }'))
  test('type annotation on arrow', () =>
    compare('const C = (props: { x: string }) => <div>{props.x}</div>'))
  test('generic component', () =>
    compare('function List<T>(props: { items: T[] }) { return <div>{props.items}</div> }'))
})

describe('JS syntax and optional native parity — export forms', () => {
  test('export default function', () =>
    compare('export default function App(props) { return <div>{props.name}</div> }'))
  test('export const arrow', () => compare('export const App = (props) => <div>{props.name}</div>'))
  test('export named function', () =>
    compare('export function App(props) { return <div>{props.name}</div> }'))
  test('export const with signal', () => compare('export const view = <div>{count()}</div>'))
})

describe('JS syntax and optional native parity — compiled conditional branch (_cond)', () => {
  // Every `_cond` encoding and fallback; exact emits are in cond-branch-emit.test.ts.
  for (const src of [
    `const App = (props) => <For each={props.rows} by={(r) => r.id}>{(row) => <tr><td>{row.done() ? <span class="d">done</span> : <em>todo</em>}</td></tr>}</For>`,
    `const App = (props) => <For each={props.rows} by={(r) => r.id}>{(row) => <p><b/>{row.done() && <i>a</i>}</p>}</For>`,
    `const App = (props) => <div>{props.n > 5 ? <i class={props.c}>a</i> : <Comp v={props.v}/>}</div>`,
    `const App = (props) => <div>{props.on ? <>a<b/></> : "none"}{props.on ? 3 : undefined}</div>`,
    `const App = (props) => <div>{props.on ? <input class="big"/> : <circle r="1"></circle>}</div>`,
    `const App = (props) => <div>{props.on ? <button onClick={mk(props.x)}>b</button> : null}</div>`,
    `const App = (props) => <div>{props.on ? <i {...props}>b</i> : null}{props.on ? a() : <b/>}{props.x || <b/>}</div>`,
    `const App = (props) => <div>{props.on ? <i>a</i> : props.x ? <b>b</b> : null}</div>`,
    `const App = (props) => <svg><g>{props.on ? <circle r="1"/> : null}</g></svg>`,
    // the conservative eager rule (final review of #5041) and the async arrow form
    `const App = (props) => <div>{props.on ? <span title={store.label}>{store.label}</span> : null}{props.on ? <L t={new B().x} u={a?.b} v={tag\`x\`} w={[...l]} k={'k' in s}/> : null}</div>`,
    `const App = (props) => <div>{props.on ? <ui.Panel/> : null}{props.on ? <L t={\`a\${loc}\`} s={{ c: 'r', [k]: 1 }} f={() => s.x} n={-loc + 1}/> : null}</div>`,
    `const App = (props) => <div>{async () => (props.on ? <i>a</i> : null)}{() => (props.on ? <i>a</i> : null)}</div>`,
    // review 3: update / class expressions are dynamic in both backends; exported
    // classes and class expressions are walked by both
    `const App = (props) => <div>{props.on ? <b title={x++}>x</b> : null}{props.on ? <b title={class { static { v() } }}>x</b> : null}<i title={x++} data-c={class {}}>y</i></div>`,
    `export class K { #p = 1; r() { return <div>{on() ? <b title={this.#p}>x</b> : null}</div> } }`,
    `export default class { static s = <i title={k}>s</i>; r() { return <p title={k}>x</p> } }`,
    `const KC = class { #q() {} static { this.t = <b title={k}>t</b> } r(on) { return <div>{on() && <i>{k}</i>}</div> } }`,
  ]) {
    it(src.slice(0, 80), () => compare(src))
  }
  it('known signals (bare and called tests)', () => {
    compareWithSignals(`const App = () => <div>{on ? <i>a</i> : null}{on() && <b>b</b>}</div>`, ['on'])
  })
  // Parity audit of #5041. A signal-method reference as the test: the JS
  // isDynamic cache, keyed by start offset, handed `sig` the conditional's
  // verdict (now keyed by node identity in both backends).
  it('a signal-method reference test (`sig.set`, `sig?.set`)', () => {
    compareWithSignals(`const App = (props) => <div>{sig.set && <Comp v={props.v}/>}{sig?.set ? <i>a</i> : null}</div>`, ['sig'])
  })
  // A JSX spread child reads its expression (Rust used to miss it).
  it('a spread child under a method-reference test', () => {
    compareWithSignals(`const App = (props) => <div>{sig?.set ? <i>{...props.kids}</i> : null}{true ? <i>{...props.kids}</i> : null}</div>`, ['sig'])
  })
  // Rust panicked (a reversed splice range) when an auto-call insertion sat at
  // the end of a preserved hole.
  it('an auto-called signal at the end of a conditional hole (Rust panic)', () => {
    for (const src of [
      `const App = () => <div>{a?.() ? <b>s</b> : x}</div>`,
      `const App = () => <div>{!on() ? <b>s</b> : x}</div>`,
      `const App = () => <div>{on() ? <b>s</b> : x}</div>`,
    ]) {
      compareWithSignals(src, ['on', 'a', 'other', 'x'])
    }
  })
})

describe('JS syntax and optional native parity — control flow', () => {
  test('if statement before JSX', () =>
    compare(`
    function C(props) {
      if (!props.show) return null
      return <div>{props.name}</div>
    }
  `))
  test('for loop before JSX', () =>
    compare(`
    function C(props) {
      for (let i = 0; i < 10; i++) {}
      return <div>{props.name}</div>
    }
  `))
  test('try/catch wrapping JSX', () =>
    compare(`
    function C(props) {
      try { return <div>{props.name}</div> }
      catch(e) { return <div>error</div> }
    }
  `))
  test('switch statement', () =>
    compare(`
    function C(props) {
      switch (props.mode) {
        case 'a': return <div>A</div>
        default: return <div>B</div>
      }
    }
  `))
  test('while loop', () =>
    compare(`
    function C() {
      let items = []
      while (items.length < 10) { items.push(1) }
      return <div>{items.length}</div>
    }
  `))
  test('ternary return', () =>
    compare(`
    function C(props) {
      return props.show ? <div>yes</div> : <div>no</div>
    }
  `))
  test('logical AND return', () =>
    compare(`
    function C(props) {
      return props.show && <div>yes</div>
    }
  `))
  test('arrow with block body', () =>
    compare(`
    const C = (props) => {
      const x = props.name
      return <div>{x}</div>
    }
  `))
})

describe('JS syntax and optional native parity — callback depth', () => {
  test('.map callback not tracked', () =>
    compare(`
    function App(props) {
      return <div>{tabs.map((tab) => {
        const C = tab.component
        return <div><C /></div>
      })}</div>
    }
  `))
  test('.filter callback not tracked', () =>
    compare(`
    function App(props) {
      return <div>{items.filter(i => i.visible).map(i => <span>{i.name()}</span>)}</div>
    }
  `))
  test('nested callback', () =>
    compare(`
    function App(props) {
      return <ul>{items.map(item => (
        <li class={item.done() ? 'done' : ''}>
          <span>{item.text()}</span>
        </li>
      ))}</ul>
    }
  `))
})

describe('JS syntax and optional native parity — children slot', () => {
  test('props.children uses _mountSlot', () =>
    compare('function C(props) { return <div>{props.children}</div> }'))
  test('own.children uses _mountSlot', () =>
    compare(
      'function C(props) { const own = props; return <label><input/>{own.children}</label> }',
    ))
  test('non-children prop uses text bind', () =>
    compare('function C(props) { return <div>{props.name}</div> }'))
})

describe('JS syntax and optional native parity — SSR mode', () => {
  test('SSR skips _tpl', () => {
    const code = 'function Btn() { return <button onClick={() => null}>Click {() => x()}</button> }'
    compareSsr(code)
  })
  test('SSR simple element', () => compareSsr('<div>hello</div>'))
})

describeNative('Native vs JS equivalence — warnings', () => {
  test('<For> without by produces warning', () => {
    const js = transformJSX_JS('<For each={items}>{(item) => <li>{item}</li>}</For>')
    const rs = nativeTransform!(
      '<For each={items}>{(item) => <li>{item}</li>}</For>',
      'test.tsx',
      false,
      null,
    )
    expect(js.warnings.map((w) => [w.code, w.line, w.column])).toEqual([['missing-key-on-for', 1, 1]])
    expect(rs.warnings).toEqual(js.warnings)
  })
  test('<For> with by has no warning', () => {
    const js = transformJSX_JS(
      '<For each={items} by={(i) => i.id}>{(item) => <li>{item}</li>}</For>',
    )
    const rs = nativeTransform!(
      '<For each={items} by={(i) => i.id}>{(item) => <li>{item}</li>}</For>',
      'test.tsx',
      false,
      null,
    )
    expect(rs.warnings.length).toBe(js.warnings.length)
  })
})

describe('JS syntax and optional native parity — HTML escaping', () => {
  test('HTML entities preserved', () =>
    compare('function C() { return <button>&lt; prev</button> }'))
  test('mixed entities and ampersands', () =>
    compare('function C() { return <span>A &amp; B &lt; C</span> }'))
  test('quotes in attributes', () => compare('<div title="say &quot;hi&quot;"><span /></div>'))
})

describe('JS syntax and optional native parity — signal() not inlined', () => {
  test('signal() call not tracked as prop-derived', () =>
    compare(`
    function C(props) {
      const open = signal(props.defaultOpen ?? false)
      return <div>{() => open() ? 'yes' : 'no'}</div>
    }
  `))
})

describe('JS syntax and optional native parity — circular references', () => {
  test('two-variable cycle does not crash', () =>
    compare(`
    function Comp(props) {
      const a = b + props.x;
      const b = a + 1;
      return <div>{a}</div>
    }
  `))
  test('self-referencing variable', () =>
    compare(`
    function Comp(props) {
      const a = a + props.x;
      return <div>{a}</div>
    }
  `))
  test('non-cyclic deep chain', () =>
    compare(`
    function Comp(props) {
      const a = props.x;
      const b = a + 1;
      const c = b * 2;
      return <div>{c}</div>
    }
  `))
})

describe('JS syntax and optional native parity — complex real-world patterns', () => {
  test('todo app component', () =>
    compare(`
    const TodoApp = (props) => {
      const [items, rest] = splitProps(props, ['items'])
      const count = items.items?.length ?? 0
      return (
        <div class="app">
          <h1>Todos</h1>
          <footer>{count} items left</footer>
        </div>
      )
    }
  `))

  test('form with multiple props', () =>
    compare(`
    function FormField(props) {
      const label = props.label ?? 'Field'
      const required = props.required
      return (
        <div class={required ? 'required' : ''}>
          <label>{label}</label>
          <input value={props.value} onInput={props.onInput} />
        </div>
      )
    }
  `))

  test('list with For and template rows', () =>
    compare(`
    function UserList(props) {
      return (
        <table>
          <thead><tr><th>Name</th><th>Email</th></tr></thead>
          <tbody>
            <For each={props.users} by={(u) => u.id}>
              {(user) => (
                <tr class={user.active() ? 'active' : ''}>
                  <td>{user.name()}</td>
                  <td>{user.email()}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      )
    }
  `))

  test('conditional rendering with Show', () =>
    compare(`
    function Modal(props) {
      return (
        <Show when={props.open}>
          <div class="overlay" onClick={props.onClose}>
            <div class="modal">
              <h2>{props.title}</h2>
              {props.children}
            </div>
          </div>
        </Show>
      )
    }
  `))
})

// ─── Unicode and multi-byte character safety ────────────────────────────────

describe('JS syntax and optional native parity — Unicode', () => {
  test('emoji before JSX expression', () =>
    compare(`
    function C() { return <div>🔥{count()}</div> }
  `))
  test('CJK characters before JSX', () =>
    compare(`
    function C() { return <div>日本語{name()}</div> }
  `))
  test('accented chars in identifier', () =>
    compare(`
    function C() { const café = "test"; return <div>{café}</div> }
  `))
  test('emoji in prop value', () =>
    compare(`
    <div title="🎉 Party">text</div>
  `))
  test('multi-byte chars in template literal', () =>
    compare(`
    <div>{\`Hello 世界 \${name()}\`}</div>
  `))
  test('unicode in component name', () =>
    compare(`
    <Ñoño value={x()} />
  `))
  test('mixed unicode and ASCII', () =>
    compare(`
    function Comp(props) {
      const naïve = props.naïve ?? "default"
      return <div class={naïve}>{props.résumé}</div>
    }
  `))
})

// ─── String literal collision resistance ────────────────────────────────────

describe('JS syntax and optional native parity — string literal collision', () => {
  test('prop name matches string in ternary', () =>
    compare(`
    function C(props) {
      const required = props.required
      return <div class={required ? 'required' : ''}>{required}</div>
    }
  `))
  test('prop name in template literal string part', () =>
    compare(`
    function C(props) {
      const mode = props.mode
      return <div>{\`mode is \${mode}\`}</div>
    }
  `))
  test('prop name in object key position', () =>
    compare(`
    function C(props) {
      const x = props.x
      return <div style={{ x: x }}></div>
    }
  `))
  // FW-2: a prop-derived SHORTHAND object value must expand to `key: (value)`
  // in BOTH backends — never a keyless `{ (value) }` (a syntax error the native
  // backend previously emitted; the JS backend previously left it non-reactive).
  test('prop-derived shorthand object value (FW-2)', () =>
    compare(`
    function C(props) {
      const color = pick(props.v)
      return <span style={{ color }} />
    }
  `))
  test('multiple prop-derived shorthand values (FW-2)', () =>
    compare(`
    function C(props) {
      const color = pick(props.v)
      const background = pick(props.b)
      return <span style={{ color, background }} />
    }
  `))
  test('mixed prop-derived shorthand + static (FW-2)', () =>
    compare(`
    function C(props) {
      const color = pick(props.v)
      return <span style={{ color, fontWeight: 700 }} />
    }
  `))
  test('nested prop-derived shorthand (FW-2)', () =>
    compare(`
    function C(props) {
      const color = pick(props.v)
      return <span style={{ theme: { color } }} />
    }
  `))
  test('prop name in nested string', () =>
    compare(`
    function C(props) {
      const label = props.label
      return <div title={label || "label"}>text</div>
    }
  `))
})

// ─── Additional robustness tests ────────────────────────────────────────────

describe('JS syntax and optional native parity — additional edge cases', () => {
  test('deeply nested template', () =>
    compare(`
    <div><section><article><header><h1>{title()}</h1></header><p>{body()}</p></article></section></div>
  `))
  test('multiple components in one file', () =>
    compare(`
    function A(props) { return <div>{props.a}</div> }
    function B(props) { return <span>{props.b}</span> }
  `))
  test('component returning fragment', () =>
    compare(`
    function C(props) { return <>{props.children}</> }
  `))
  test('empty component', () =>
    compare(`
    function C() { return <div></div> }
  `))
  test('template inside fragment wraps in braces', () =>
    compare(`
    function C() { return <><button type="button">text</button><span /></> }
  `))
  test('template inside nested fragment', () =>
    compare(`
    function C() { return <><><div>inner</div></></> }
  `))
  test('template in JSX attribute value (not brace-wrapped)', () =>
    compare(`
    <Show fallback={<div><p>Not logged in</p></div>}><span /></Show>
  `))
  test('full Showcase pattern with Show + fallback', () =>
    compare(`
    function Demo(props) {
      const open = signal(false)
      return (
        <Show
          when={() => open()}
          fallback={<div class="demo"><p>Fallback</p><button type="button">Action</button></div>}
        >
          <div><p>Content</p></div>
        </Show>
      )
    }
  `))
  test('array destructuring from signal', () =>
    compare(`
    function C(props) {
      const [a, b] = props.items
      return <div>{a}</div>
    }
  `))
  test('nested function not confused with component', () =>
    compare(`
    function App(props) {
      function helper() { return props.x + 1 }
      return <div>{helper()}</div>
    }
  `))
  test('class with JSX method', () =>
    compare(`
    class C { render(props) { return <div>{props.name}</div> } }
  `))
  test('immediately invoked arrow', () =>
    compare(`
    const el = (() => <div>{count()}</div>)()
  `))
  test('JSX in variable init', () =>
    compare(`
    const header = <header><h1>Title</h1></header>
  `))
  test('multiple JSX returns', () =>
    compare(`
    function C(props) {
      if (props.loading) return <div>Loading...</div>
      if (props.error) return <div>Error</div>
      return <div>{props.data}</div>
    }
  `))
})

// ─── Signal auto-call cross-backend equivalence ─────────────────────────────

describe('JS syntax and optional native parity — signal auto-call', () => {
  // #4356: a signal method passed by reference is bound to its signal.
  test('signal method references bound on every path', () =>
    compare(
      'function C(props) { const el = signal(null); const n = signal(0); return <div ref={el.set} onClick={n?.update}><input {...props} ref={(el.set as any)} /><Comp cb={n.trigger} f={() => [1].forEach(n.set)} />{[1].map((i) => <i ref={el.set} />)}</div> }',
    ))
  test('signal method references bound under SSR', () =>
    compareSsr('function C() { const el = signal(null); return <Comp cb={el.set} ref={(el).set} /> }'))
  test('bare signal in text child', () =>
    compare('function C() { const name = signal("Vít"); return <div>{name}</div> }'))
  test('signal in attribute', () =>
    compare(
      'function C() { const show = signal(false); return <div class={show ? "active" : ""}></div> }',
    ))
  test('already called NOT double-called', () =>
    compare('function C() { const count = signal(0); return <div>{count()}</div> }'))
  test('computed auto-called', () =>
    compare('function C() { const d = computed(() => 2); return <div>{d}</div> }'))
  test('signal in ternary', () =>
    compare('function C() { const show = signal(false); return <div>{show ? "yes" : "no"}</div> }'))
  test('signal in template literal', () =>
    compare('function C() { const name = signal("world"); return <div>{`hello ${name}`}</div> }'))
  test('signal in component prop with _rp', () =>
    compare('function C() { const val = signal(42); return <MyComp value={val} /> }'))
  test('multiple signals', () =>
    compare('function C() { const a = signal(1); const b = signal(2); return <div>{a + b}</div> }'))
  test('signal + computed together', () =>
    compare(
      'function C() { const count = signal(0); const doubled = computed(() => count() * 2); return <div>{count} + {doubled}</div> }',
    ))
  test('non-signal const NOT auto-called', () =>
    compare('function C() { const x = 42; return <div>{x}</div> }'))
  test('shorthand property NOT auto-called', () =>
    compare('function C() { const name = signal("x"); return <div>{t("hi", { name })}</div> }'))
  test('non-shorthand property value auto-called', () =>
    compare(
      'function C() { const name = signal("x"); return <div>{t("hi", { label: name })}</div> }',
    ))
  test('signal in object property value', () =>
    compare('function C() { const x = signal(0); return <div>{({val: x})}</div> }'))
  test('signal as member expression object', () =>
    compare('function C() { const x = signal(0); return <div>{x.toString()}</div> }'))
  test('signal in computed property access', () =>
    compare('function C() { const idx = signal(0); return <div>{arr[idx]}</div> }'))
  test('shadowed by inner const', () =>
    compare(`
    const show = signal(false)
    function Inner() {
      const show = 'not a signal'
      return <div>{show}</div>
    }
  `))
  test('shadowed by function parameter', () =>
    compare(`
    const count = signal(0)
    function Display(count) {
      return <div>{count}</div>
    }
  `))
  test('shadowed by destructured parameter', () =>
    compare(`
    const name = signal('Vít')
    function Greet({ name }) {
      return <div>{name}</div>
    }
  `))
  test('export default function with shadow', () =>
    compare(`
    const show = signal(false)
    export default function App(show) {
      return <div>{show}</div>
    }
  `))
  test('export named function with shadow', () =>
    compare(`
    const show = signal(false)
    export function App(show) {
      return <div>{show}</div>
    }
  `))
  test('module-scope signal auto-called', () =>
    compare('const globalSig = signal(0); function C() { return <div>{globalSig}</div> }'))
  test('props + signal in same expression', () =>
    compare(
      'function C(props) { const show = signal(false); const label = props.label; return <div class={show ? label : "default"}></div> }',
    ))
})

describe('JS syntax and optional native parity — knownSignals cross-module', () => {
  test('imported signal auto-called', () =>
    compareWithSignals(
      'import { count } from "./store"; function App() { return <div>{count}</div> }',
      ['count'],
    ))
  test('imported signal with alias', () =>
    compareWithSignals(
      'import { count as c } from "./store"; function App() { return <div>{c}</div> }',
      ['c'],
    ))
  test('imported signal not double-called', () =>
    compareWithSignals(
      'import { count } from "./store"; function App() { return <div>{count()}</div> }',
      ['count'],
    ))
  test('imported signal respects shadow', () =>
    compareWithSignals(
      'import { count } from "./store"; function App() { const count = "shadow"; return <div>{count}</div> }',
      ['count'],
    ))
  test('knownSignals combined with local signals', () =>
    compareWithSignals(
      'import { theme } from "./store"; function App() { const count = signal(0); return <div class={theme}>{count}</div> }',
      ['theme'],
    ))
})

// PR #352 added a `DOM_PROPS` set so `<input value={x()} />` inside a
// template-emitting context compiles to `el.value = x()` (property
// assignment) instead of `el.setAttribute("value", x())` (content
// attribute). The two diverge for IDL properties whose live state
// differs from the content attribute (`value`, `checked`, etc.). The
// Rust native backend reimplements this list separately. A typo in
// either side's list would silently produce wrong output for one
// DOM_PROP without breaking any other test. This block enumerates
// every DOM_PROP under template context (the only context where
// DOM_PROPS actually fires — root-level standalone JSX uses the
// `h()` path, not `_tpl() + _bind()`) and asserts JS↔Rust agreement,
// so a drift between the two lists fails one specific test.
//
// Reference: packages/core/compiler/src/jsx.ts:1389 — DOM_PROPS Set.
describe('JS syntax and optional native parity — DOM properties', () => {
  const DOM_PROPS = [
    'value',
    'checked',
    'selected',
    'disabled',
    'multiple',
    'readOnly',
    'indeterminate',
  ] as const

  for (const prop of DOM_PROPS) {
    test(`DOM_PROP in template: <div><input ${prop}={x()} /></div> (reactive)`, () => {
      compare(`<div><input ${prop}={x()} /></div>`)
    })

    test(`DOM_PROP in template: <div><input ${prop}={() => x()} /></div> (accessor)`, () => {
      compare(`<div><input ${prop}={() => x()} /></div>`)
    })

    test(`DOM_PROP in template: <div><input ${prop}={true} /></div> (literal)`, () => {
      compare(`<div><input ${prop}={true} /></div>`)
    })

    // The direct tier (`_bindDirect`) writes through `_setProp`, the tracked
    // tier's sink, so the setter reports the element to devtools (#4446).
    test(`DOM_PROP direct tier: <div><input ${prop}={on} /></div> (bare known signal)`, () => {
      const src = `<div><input ${prop}={on} /></div>`
      compareWithSignals(src, ['on'])
      const sink = prop === 'value' ? '_setValue(__e0, v)' : `_setProp(__e0, "${prop}", v)`
      expect(transformJSX_JS(src, 'test.tsx', { knownSignals: ['on'] }).code).toContain(
        `_bindDirect(on, (v) => ${sink})`,
      )
    })
  }

  test('DOM_PROP direct tier on a non-control element (<progress value>) uses _setProp', () => {
    const src = '<div><progress value={pct()} /></div>'
    compare(src)
    expect(transformJSX_JS(src, 'test.tsx').code).toContain('_bindDirect(pct, (v) => _setProp(__e0, "value", v))')
  })

  test('regression: all DOM_PROPS together in one template', () => {
    // Sentinel — if a future PR adds a new DOM property to either
    // backend without adding it to the other, the loop above won't
    // notice unless that prop is in the test list. This single test
    // compiles JSX with ALL known DOM_PROPS together and verifies
    // both backends agree on the combined output.
    const allProps = DOM_PROPS.map((p) => `${p}={x()}`).join(' ')
    compare(`<div><input ${allProps} /></div>`)
  })

  test('non-DOM-prop control: title in template uses setAttribute, not assignment', () => {
    // Negative control — `title` is NOT a DOM_PROP, so it should
    // compile through setAttribute. If this test starts failing,
    // someone added `title` to DOM_PROPS — verify intent before
    // updating.
    compare('<div><input title={x()} /></div>')
  })
})

describe('JS syntax and optional native parity — fixed-dependency classification (#3782)', () => {
  // `_bind` only for provably-stable dependency sets; everything else
  // `renderEffect`. The JS `hasFixedDeps` and Rust `has_fixed_deps` verdicts
  // must agree byte-for-byte across the container grammar.
  const SIG =
    'const a = signal(false); const b = signal(false); const n = signal(null); const o = signal(null); '
  const exprs = [
    'a() && !b()',
    'a() || b()',
    'n() ?? b()',
    'a() ? b() : "x"',
    'a() ? b() : c()',
    'a() ? "y" : "x"',
    'a() + b()',
    '`${a()} ${b()}`',
    'String(a() && b())',
    'String(a())',
    'a() && o()?.v',
    'o()?.v',
    'o()?.[b()]',
    'fn(a())',
    'obj.m(a())',
    'a() && fn()',
    '[a(), b()]',
    '({ k: a(), [b()]: 1 })',
    '(a(), b())',
    '!a()',
    'typeof a()',
    'a() as boolean',
    'a()!',
    'a() && (b() || c())',
    '`${a() ? b() : 1}`',
    'tag`x${a()}`',
    'obj[a()]',
    'a() ? <i/> : null',
  ]
  for (const e of exprs) {
    test(`title={() => ${e}}`, () => {
      compareWithSignals(`${SIG}const x = <div title={() => ${e}}><span /></div>`, [
        'a',
        'b',
        'n',
        'o',
      ])
    })
  }
  test('block-body accessor + function expression', () => {
    compareWithSignals(`${SIG}const x = <div title={() => { return a() }}><span /></div>`, [
      'a',
      'b',
    ])
    compare('<div class={function () { return "c" }}><span /></div>')
  })
  test('props member + prop-derived const', () => {
    compare('function C(props) { return <div class={props.cls}><span /></div> }')
    compare('function C(props) { const k = props.k; return <div class={k + 1}><span /></div> }')
    compare('function C(props) { return <div class={props.a?.b}><span /></div> }')
  })
})

describe('JS syntax and optional native parity — select value binding (PZ-09)', () => {
  // <select value> is never baked (dead content attribute) and its bind
  // line — static one-time property set AND `_bindDirect` — is deferred
  // past the element's children lines. Both backends must agree on the
  // skip, the deferral, AND the `jsStringLiteral`/`escape_js_string`
  // serialization of the plain-string form.
  test('static plain-string value + static options', () => {
    compare('<select value="b"><option value="a">A</option><option value="b">B</option></select>')
  })
  test('static expression-container values (string/number/template/signed/as-const)', () => {
    compare('<select value={"b"}><option/></select>')
    compare('<select value={3}><option/></select>')
    compare('<select value={`b`}><option/></select>')
    compare('<select value={-1}><option/></select>')
    compare('<select value={"b" as const}><option/></select>')
  })
  test('omit-semantic shapes emit nothing', () => {
    compare('<select value={undefined}><option/></select>')
    compare('<select value={null}><option/></select>')
    compare('<select value={false}><option/></select>')
  })
  test('reactive value + dynamic options — deferred _bindDirect after _mountSlot', () => {
    compareWithSignals(
      'const sig = signal("b"); const x = <select value={() => sig()}>{items.map((i) => <option value={i}>{i}</option>)}</select>',
      ['sig'],
    )
  })
  test('reactive value + static options (control — single-binding fast path)', () => {
    compareWithSignals(
      'const sig = signal("b"); const x = <select value={() => sig()}><option value="a">A</option></select>',
      ['sig'],
    )
  })
  test('quote-carrying plain-string value (jsStringLiteral parity)', () => {
    compare(`<select value='a"b'><option/></select>`)
  })
  test('`<`, `>` and the two line separators in a value, a key and an attribute of the server', () => {
    for (const text of ['a<b>c', '</script>', 'one\u2028two\u2029three']) {
      compare(`<select value="${text}"><option/></select>`)
      compare(`<ul>{items.map((i) => <li key="${text}">{i}</li>)}</ul>`)
      compareSsr(`<a href="${text}" className="${text}" title="${text}">x</a>`)
    }
  })
  test('nested select needs a phase-1 element ref', () => {
    compare('<div><span>x</span><select value="b"><option/></select></div>')
  })
  test('mixed attrs: id bakes, listener + value keep their relative slots', () => {
    compare(
      '<select id="s" value="b" onChange={(e) => f(e)}>{items.map((i) => <option value={i}>{i}</option>)}</select>',
    )
  })
  test('control: input/textarea value untouched', () => {
    compare('<div><input value="b" /></div>')
    compare('<div><textarea value="b"></textarea></div>')
  })
  test('SSR mode is unaffected (no template emit)', () => {
    compareSsr('<select value="b"><option value="a">A</option></select>')
  })
})

// ─── Compile-to-string SSR fast path (`ssrTemplate`) parity ──────────────────
// The native backend must emit the SAME `_ssr(...)` string template the JS
// oracle does. This was the blocker for `ssrTemplate` default-on: JS emitted
// `_ssr` while native emitted `h()`. Every case here is compared BYTE-identical
// JS↔Rust with the flag ON; bail shapes (where the compiler falls to h()) must
// ALSO agree — so the h() output for those matches between backends too.
describe('SSR compile-to-string fast path (ssrTemplate) syntax and optional native parity', () => {
  // Child holes under a baked `<svg>` / `<math>` / `<foreignObject>` carry the
  // baked namespace path so the runtime renders a `<script>`/`<style>` VNode in
  // the parser's namespace; attribute holes do not. Both backends must agree on
  // every carrier: plain/sole/text-fused holes, nested-conditional and `.map`
  // / `<For>` item bodies (built while the path is live), preserved component
  // holes (the bracketing closers), and a top-level template that resets it.
  test('foreign-namespace path on child holes (svg / math / foreignObject)', () => {
    compareSsrTemplate(`const A = (p) => <svg>{p.child}</svg>`)
    compareSsrTemplate(`const A = (p) => <svg><g></g>{p.a}<g>{p.b} {p.c}</g></svg>`)
    compareSsrTemplate(`const A = (p) => <math><mi>{p.a}</mi><foreignObject>{p.b}</foreignObject></math>`)
    compareSsrTemplate(`const A = (p) => <svg><foreignObject><div>{p.a}<svg>{p.b}</svg></div></foreignObject></svg>`)
    compareSsrTemplate(`const A = (p) => <svg><a href={p.u} title={p.t}>{p.x}</a></svg>`)
    compareSsrTemplate(`const A = (p) => <svg>{p.on && <g>{p.v}</g>}{p.on ? <g>{p.v}</g> : null}</svg>`)
    compareSsrTemplate(`const A = (p) => <svg>{p.list.map((v) => <g>{v}</g>)}</svg>`)
    compareSsrTemplate(`import { For } from '@pyreon/core'\nconst A = (p) => <svg><For each={p.rows} by={(r) => r.k}>{(r) => <g>{r.v}</g>}</For></svg>`)
    compareSsrTemplate(`const A = (p) => <svg><Wrap v={p.v} /><g>{p.x}</g><Wrap v={p.w} /></svg>`)
    compareSsrTemplate(`const A = (p) => <div><Wrap v={p.v} /><svg><Wrap v={<g>{p.w}</g>} /></svg></div>`)
    const js = transformJSX_JS(`const A = (p) => <svg><g>{p.a}</g><foreignObject>{p.b}</foreignObject></svg>`, 'test.tsx', { ssr: true, ssrTemplate: true }).code
    expect(js).toContain('_escSole(_ssrRows(p.a), "s")')
    expect(js).toContain('_escSole(_ssrRows(p.b), "sf")')
    const attr = transformJSX_JS(`const A = (p) => <svg><a title={p.t}>x</a></svg>`, 'test.tsx', { ssr: true, ssrTemplate: true }).code
    expect(attr).not.toMatch(/, "s"\)/)
    const html = transformJSX_JS(`const A = (p) => <div>{p.a}<span>{p.b}</span></div>`, 'test.tsx', { ssr: true, ssrTemplate: true }).code
    expect(html).not.toMatch(/_esc(Sole)?\([^)]*, "/)
  })
  // Nothing that a stream sends later finds a place in these, so what the hole holds is waited for.
  test('path on child holes in a <template> or an <iframe>', () => {
    for (const tag of ['template', 'iframe', 'iFrame']) {
      const source = `const A = (p) => <div>{p.a}<${tag}>{p.b}<g>{p.c}</g></${tag}><Wrap /></div>`
      compareSsrTemplate(source)
      const js = transformJSX_JS(source, 'test.tsx', { ssr: true, ssrTemplate: true }).code
      expect(js).toContain('_esc(_ssrRows(p.b), "c")')
      expect(js).toContain('_escSole(_ssrRows(p.c), "c")')
      expect(js).toContain('_esc(_ssrRows(p.a))')
    }
  })
  test('conditional between two string literals bakes both attribute renderings', () => {
    compareSsrTemplate(
      `const A = (p) => <a class={p.on ? 'even row' : 'odd row'} style={p.on ? '' : 'color:red'} title={p.on ? 'a "q" <b>' : 'x & y'} href={p.on ? '/one' : '/two'}>x</a>`,
    )
  })
  test('conditional bake declines an unsafe URL branch, a camelCase name and a non-literal branch', () => {
    compareSsrTemplate(
      `const A = (p) => <a href={p.on ? '/ok' : 'javascript:x'} tabIndex={p.on ? '1' : '2'} title={p.on ? 'a' : p.t}>x</a>`,
    )
  })
  test('fully static element (no holes)', () => {
    compareSsrTemplate(`const A = <div class="x" id="y">hello</div>`)
  })
  // JSX inside an expression hole: preserved + re-walked when the expression
  // needs no rewrite, else generated text with the call deferred.
  test('JSX-bearing expression holes (preserved, deferred, residual)', () => {
    compareSsrTemplate(
      `function P() { const d = useData(); return <main><ul id="items">{d.items.map((item) => <li><Link href={\`/i/\${item.id}\`}>{item.name}</Link>{' '}<span class="p">{fmt(item.price)}</span></li>)}</ul></main> }`,
    )
    compareSsrTemplate(`const frag = <div class="p">{c ? <Consumer /> : null}</div>`)
    compareSsrTemplate(`const frag = <div class="p">{c ? <b>x</b> : <Consumer />}</div>`)
    compareSsrTemplate(`const frag = <div>{c && <span><Widget /></span>}</div>`)
    compareSsrTemplate(`const frag = <ul><b>x</b>{xs.map((x) => <Row x={x} />)}{tail}</ul>`)
    compareSsrTemplate(`const frag = <ul>{xs.map((x) => <li>{x.ok ? <Ok /> : null}</li>)}</ul>`)
    compareSsrTemplate(`const frag = <For each={xs} by={(x) => x.id}>{(x) => <li>{x.ok ? <Ok /> : 'n'}</li>}</For>`)
    compareSsrTemplate(`function C(props) { return <div>{props.items.map((i) => <Row i={i} />)}</div> }`)
    compareSsrTemplate(`const s = signal(1); const frag = <div>{[1, 2].map((i) => <Row v={s} i={i} />)}</div>`)
    compareSsrTemplate(`const frag = <div><>{xs.map((x) => <p><Comp /></p>)}</></div>`)
  })
  test('dynamic prop text child (baked markers + _esc)', () => {
    compareSsrTemplate(`function C(props) { return <div>{props.x}</div> }`)
  })
  test('mixed static text + wrapped hole preserves order', () => {
    compareSsrTemplate(`function C(props) { return <p>a {props.x} b</p> }`)
  })
  test('nested elements inline into parent statics (card shape)', () => {
    compareSsrTemplate(
      `const Card = (u) => <div class="card"><h2 class="name">{u.name}</h2><p class="bio">{u.bio}</p><a class="link" href={u.url}>visit</a></div>`,
    )
  })
  test('.map fast path (list) — _ssrChildren + _ssrItem', () => {
    compareSsrTemplate(
      `const L = (rows) => <ul>{rows.map(r => <li class="row">{r.name}</li>)}</ul>`,
    )
  })
  test('.map with a key on the item — _ssrMapKeyed', () => {
    compareSsrTemplate('const L = (p) => <ul>{p.rows.map((r) => <li key={r.id}>{r.name}</li>)}</ul>')
    compareSsrTemplate('const L = (p) => <ul><b>x</b>{p.rows.map((r, i) => <li key={`${i}-${r.id}`} class="row">{r.name}</li>)}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.rows.map(({ id }) => <li key={(log(id), id)}>{id}</li>)}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.rows.map((r) => <li key="a">{r}</li>)}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.rows.map((r) => <li key="a &amp; b">{r}</li>)}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.rows.map((r) => <li key>{r}</li>)}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.rows.map((r) => <li key={r.id as string}>{r.name}</li>)}</ul>')
    compareSsrTemplate('const names = ["a"]; const L = () => <ul>{names.map((n) => <li key={n}>{n}</li>)}</ul>')
  })
  test('a child that can be a list of rows — _ssrRows', () => {
    compareSsrTemplate('const L = (p) => <ul>{p.rows}</ul>')
    compareSsrTemplate('const L = (p) => <ul><b>x</b>{p.rows}{(p.a, p.b)}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.on && p.rows}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.rows || <li>none</li>}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.on ? <li>x</li> : p.rows}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.on ? `${p.a}` : p.a + 1}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.on ? -p.a : typeof p.a}<i></i>{p.on && <b>x</b>}</ul>')
    compareSsrTemplate('const L = (p) => <ul>{p.rows.map((r) => <Row key={r.id} />)}</ul>')
    compareSsrTemplate('const L = (p) => <ul><b>x</b>{p.rows.map((r) => <li key={r.id}><Link to={r.to} /></li>)}</ul>')
    compareSsrTemplate('const L = (p) => <svg>{p.rows}<g></g>{p.on ? p.rows : p.rows.map((r) => <Row key={r.id} />)}</svg>')
    compareSsrTemplate('const L = (p) => <ul>{(p.a, p.rows.map((r) => <Row key={r.id} />))}</ul>')
  })
  test('.map with no-param callback', () => {
    compareSsrTemplate(`const L = (rows) => <ul>{rows.map(() => <li>x</li>)}</ul>`)
  })
  test('baked JSXText SSR-escaped at compile time (quotes)', () => {
    compareSsrTemplate(`const A = <p>say "hi" it's me</p>`)
  })
  test('safe static URL attr bakes', () => {
    compareSsrTemplate(`const A = <a href="/foo/bar">go</a>`)
  })
  test('bare dynamic attr → _ssrAttrGen; provably-safe url concat → baked', () => {
    compareSsrTemplate(
      `const Row = (r) => <div class="row" data-id={r.id}><a href={"/i/" + r.id}>{r.label}</a></div>`,
    )
  })
  test('provably non-null attrs bake (String / method / Number / template url)', () => {
    compareSsrTemplate(`const R = (r) => <div data-id={String(r.id)}>x</div>`)
    compareSsrTemplate(`const R = (r) => <div data-x={r.n.toFixed(2)}>x</div>`)
    compareSsrTemplate(`const R = (r) => <div data-x={Number(r.n)}>x</div>`)
    compareSsrTemplate('const R = (r) => <a href={`/item/${r.id}`}>x</a>')
  })
  test('signal class stays on runtime helper (_ssrAttr)', () => {
    compareSsrTemplate(`const s = signal('x'); const N = <div class={s()}>y</div>`)
  })
  test('camelCase name + object style → _ssrAttr', () => {
    compareSsrTemplate(`const N = <div tabIndex={0}>y</div>`)
    compareSsrTemplate(`const N = <div style={{ color: 'red' }}>y</div>`)
  })
  test('numeric-literal generic attr bakes', () => {
    compareSsrTemplate(`const N = <div data-n={42}>y</div>`)
  })
  test('boolean attrs (present / omitted / aria string)', () => {
    compareSsrTemplate(`const N = <div hidden>y</div>`)
    compareSsrTemplate(`const N = <div hidden={true}>y</div>`)
    compareSsrTemplate(`const N = <div hidden={false}>y</div>`)
    compareSsrTemplate(`const N = <div aria-hidden>y</div>`)
  })
  test('unsafe url literal → _ssrAttrUrl (guard drops)', () => {
    compareSsrTemplate(`const N = <a href="javascript:alert(1)">x</a>`)
  })
  test('a literal the runtime guard decides on, in every spelling, both emits', () => {
    const values = [
      '"javascript:void 0"', '"VBScript:x"', '" data:text/html,x"', '"data:image/png;base64,AAAA"', '"/ok?a=1&amp;b=javascript:"',
      '"java&#115;cript:x"', '"/a&amp;b"', '"&amp;x"', '"mailto:a@a.test"', '""',
      '"data:image/svg+xml,&lt;svg/&gt;"', '" DATA:x&amp;y"', "{'data:image/svg+xml,&lt;svg/&gt;'}", '{10n}', '{/x/}',
      "{'javascript:void 0'}", "{'java\\tscript:x'}", '{`vbscript:x`}', '{`/ok`}', '{5}', '{true}', '{null}', '{undefined}',
      '{(\'javascript:void 0\')}', '{c ? "/a" : "vbscript:x"}', '{`v${x}`}', '{x + "/y"}',
    ]
    for (const [open, close] of [
      ['<a href=', '>x</a>'], ['<iframe src=', ' />'], ['<img src=', ' />'], ['<button formAction=', '>x</button>'],
      ['<object data=', ' />'], ['<svg><a xlink:href=', '>x</a></svg>'], ['<a title=', '>x</a>'],
      ['<button onclick=', '>x</button>'], ['<body ONLOAD=', '>x</body>'], ['<a once=', '>x</a>'],
      ['<button onclic\u212A=', '>x</button>'], ['<svg><a xlin\u212A:href=', '>x</a></svg>'], ['<button onClick=', '>x</button>'],
    ] as const) {
      compare(`const N = ${open.slice(0, -1)}${close}`)
      for (const value of values) {
        const el = `${open}${value}${close}`
        for (const source of [`const N = ${el}`, `const N = <div><p>a</p>${el}</div>`]) {
          compare(source)
          compareSsrTemplate(source)
        }
      }
    }
  })
  test('template-literal url with dynamic first quasi → _ssrAttrUrl', () => {
    compareSsrTemplate('const R = (r) => <a href={`${r.scheme}://x`}>y</a>')
  })
  test('conditional child (shouldWrap → markers)', () => {
    compareSsrTemplate(`const N = (c) => <div>{c ? <span>a</span> : null}</div>`)
  })
  test('signal auto-call text child', () => {
    compareSsrTemplate(`const s = signal(0); const N = <p>count: {s()}</p>`)
  })
  test('empty-string class/style omit; empty expr child', () => {
    compareSsrTemplate(`const N = <div class="">{}</div>`)
  })
  // Bail catalogue — the compiler falls to h(); both backends must AGREE on
  // that h() output byte-for-byte (they already did — this locks it under the flag).
  const bails: [string, string][] = [
    ['spread attribute', `const N = <div {...props}>y</div>`],
    // 'component child' moved OUT: it is now ELIGIBLE (a preserved-source
    // `_ssrNode` hole), so it is no longer an h()-fallback case. Both backends
    // must still agree on the bracketing emit — asserted below.
    // `<img src="/a.png" />` moved OUT of this list: a root self-closing
    // element is now ELIGIBLE, so it is no longer an h()-fallback case. Both
    // backends must still agree on the `_ssr(...)` they emit for it — that is
    // asserted directly below, where it belongs.
    ['select value', `const N = <select value="b"><option>a</option></select>`],
    ['& in JSXText', `const N = <p>Tom &amp; Jerry</p>`],
    ['bare & in JSXText', `const N = <p>fish & chips</p>`],
    ['& in raw JSX string attr', `const N = <a title="Tom &amp; Jerry">x</a>`],
    ['innerHTML content prop', `const N = <div innerHTML={'<x>'}></div>`],
    [
      'dangerouslySetInnerHTML',
      `const N = <div dangerouslySetInnerHTML={{ __html: '<x>' }}></div>`,
    ],
    ['duplicate attribute', `const N = <div id="a" id="b">y</div>`],
    ['fragment child', `const N = <div><>{x}</></div>`],
    [
      '<For> list',
      `const N = <ul><For each={rows} by={r => r.id}>{r => <li>{r.name}</li>}</For></ul>`,
    ],
  ]
  for (const [name, src] of bails) {
    test(`bail agrees: ${name}`, () => compareSsrTemplate(src))
  }

  // ROOT self-closing became eligible after #2515 left the root gate in place.
  // The widening had to land in BOTH backends or the ~80% of users on the
  // native path would keep the slow h() emit while the JS oracle reported the
  // fast one — so these lock JS↔Rust byte-equality on the newly-eligible shapes.
  const selfClosingRoots: [string, string][] = [
    ['root void <img/>', `const N = <img src="/a.png" alt="a" />`],
    ['root void <hr/>', `const N = <hr class="sep" />`],
    ['root void <input/>', `const N = <input type="text" name="q" />`],
    ['root non-void <div/>', `const N = <div class="box" />`],
    ['root <img/> with dynamic attr', `const R = (r) => <img src={r.src} />`],
    ['.map item body <img/>', `const N = <div>{items.map(i => <img src={i.src} />)}</div>`],
    [
      '<For> item body <img/>',
      `const N = <div><For each={rows} by={r => r.id}>{r => <img src={r.src} />}</For></div>`,
    ],
  ]
  for (const [name, src] of selfClosingRoots) {
    test(`self-closing eligible agrees: ${name}`, () => compareSsrTemplate(src))
  }

  // Component children are the first eligibility widening whose emit is
  // BRACKETING — several disjoint replacements around a preserved range,
  // rather than one spanning edit. Segment boundaries, argument order and the
  // `_ssrNode` import must all agree between backends, and the JS-only state
  // would ship nothing (native is what ~80% of users compile with).
  const componentChildren: [string, string][] = [
    ['only child is a component', `const N = <main class="m"><Widget /></main>`],
    [
      'component with a dynamic prop',
      `const Page = (p) => <main class="m"><Widget id={p.id} /></main>`,
    ],
    [
      'component between static siblings',
      `const N = <div><header>H</header><Widget /><footer>F</footer></div>`,
    ],
    ['two component children', `const N = <div><A /><B /></div>`],
    ['component adjacent to a text hole', `const N = <div><Widget />{t}</div>`],
    ['component receiving children', `const N = <main><Widget>inner</Widget></main>`],
    [
      'nested templatable subtree inside the preserved child',
      `const Page = (p) => <main><Widget><span class="x">{p.t}</span></Widget></main>`,
    ],
    ['component child carrying key still bails', `const N = <div><Widget key="k" /></div>`],
    // A KEYED ROOT is not lowered to `_ssr` (#4382): it is the value a parent
    // component receives, and `_ssr` raw HTML carries no key, so the server
    // keeps the VNode (the client's `_tpl` item carries the key instead).
    // Literal component children are the shape that reaches it; a keyed nested
    // element still bakes, key dropped.
    ['keyed literal children of a component stay VNodes on the server', `const N = <K><li key="a">a</li><li>b</li></K>`],
    ['keyed root element stays a VNode on the server', `const N = <div key="k"><span>x</span></div>`],
    ['keyed nested element still bakes', `const N = <ul><li key="a">a</li></ul>`],
    // The two backends reached statics quoting through two separately-written
    // functions until they were unified — exactly how an emit divergence starts.
    [
      '`</script` sanitization in statics',
      `const N = <div class="d"><script>{s}</script><Widget /></div>`,
    ],
  ]
  for (const [name, src] of componentChildren) {
    test(`component-child agrees: ${name}`, () => compareSsrTemplate(src))
  }
})

// ─── Reactivity-lens parity (Phase 3) ───────────────────────────────────────
// The Rust binary must emit the SAME sidecar as the JS oracle so the
// ~80% of users on the native path get the Lens too. Each fixture is
// chosen to exercise one of the five structural kinds; `compareLens`
// also asserts the additive guarantee (codegen byte-identical with the
// option on vs off, both backends) so this block doubles as the native
// regression guard for "the lens option must never affect output".
//
// Bisect-verified: removing ANY of the 6 `ctx.lens(...)` calls in
// native/src/lib.rs fails the matching fixture below with an
// array-length / element mismatch in `compareLens`'s parity assertion
// (e.g. dropping the `reactive-prop` call → `<Comp value={x()} />` fails
// `expect(r).toEqual(j)` because the Rust set is missing that span);
// restored → 9/9 pass.
describe('Reactivity-lens — JS invariants and optional Rust span parity', () => {
  test('reactive text child (_bindText)', () => compareLens('<div>{count()}</div>'))

  test('reactive accessor text child (() => …)', () => compareLens('<div>{() => count()}</div>'))

  test('static-text child (baked once — the high-precision negative)', () =>
    compareLens('<div>{someConst}</div>'))

  test('reactive-prop on a component (_rp(() => …))', () => compareLens('<Comp value={count()} />'))

  test('reactive-attr on a DOM element (live binding)', () =>
    compareLens('<div><span title={count()}>hi</span></div>'))

  test('hoisted-static (module-scope hoist)', () =>
    compareLens('<Comp>{<b class="x">hi</b>}</Comp>'))

  test('mixed: reactive + static + prop in one tree', () =>
    compareLens('<section><Comp value={count()} /><p>{count()}</p><p>{label}</p></section>'))

  test('multi-line source — line/column parity across newlines', () =>
    compareLens('<div>\n  {count()}\n  <span title={other()}>\n  z</span>\n</div>'))

  test('signal auto-call shape — declared signal, bare {count} → reactive', () =>
    compareLens('const count = signal(0); const App = () => <div>{count}</div>', 'auto.tsx'))
})

describe('cross-backend: component-child stable-reference carve-out', () => {
  test('bare Identifier (splitProps-derived const) emitted bare in component child', () =>
    compare(`
      const Kinetic = (props) => {
        const [childHolder, restHtml] = splitProps(props, ['children'])
        const children = childHolder.children
        return <StaggerRenderer htmlProps={restHtml}>{children}</StaggerRenderer>
      }
    `))

  test('simple MemberExpression chain emitted bare in component child', () =>
    compare(`
      const Comp = (props) => {
        const [obj] = splitProps(props, ['deep'])
        return <Inner>{obj.deep.x}</Inner>
      }
    `))

  test('CallExpression keeps the wrap in component child', () =>
    compare(`
      const count = signal(0)
      const Comp = () => <Inner>{count()}</Inner>
    `))

  test('BinaryExpression keeps the wrap in component child', () =>
    compare(`
      const Comp = (props) => {
        const [own] = splitProps(props, ['a', 'b'])
        return <Inner>{own.a + own.b}</Inner>
      }
    `))

  test('DOM-element parent keeps reactive binding (no carve-out)', () =>
    compare(`
      const Comp = (props) => {
        const [own] = splitProps(props, ['children'])
        const children = own.children
        return <div>{children}</div>
      }
    `))

  test('user-written accessor child passes through unchanged', () =>
    compare(`
      const x = signal('a')
      const Comp = () => <Inner>{() => x()}</Inner>
    `))

  test('bare signal identifier in component child — KEEPS wrap (auto-call + reactivity)', () =>
    compare(`
      function C() {
        const count = signal(0)
        return <MyComp>{count}</MyComp>
      }
    `))

  test('TS-cast wrapper (`children as VNode[]`) is transparent — both backends', () =>
    compare(`
      const Kinetic = (props) => {
        const [childHolder] = splitProps(props, ['children'])
        const children = childHolder.children
        return <Inner>{children as VNode[]}</Inner>
      }
    `))

  test('non-null `!` postfix is transparent — both backends', () =>
    compare(`
      const Comp = (props) => {
        const [own] = splitProps(props, ['children'])
        return <Inner>{own.children!}</Inner>
      }
    `))

  test('fragment child of component does NOT propagate component context', () =>
    compare(`
      const Comp = (props) => {
        const [own] = splitProps(props, ['children'])
        const children = own.children
        return <Inner><>{children}</></Inner>
      }
    `))

  test('static-array children (rest-args form, no expression container) — unchanged', () =>
    compare(`
      const Comp = (props) => (
        <Inner>
          <A />
          <B />
        </Inner>
      )
    `))
})

// ----------------------------------------------------------------------
// Selector-ternary auto-promotion: `selector(k) ? a : b` in className/attr
// bindings compiles to `selector.subscribe(k, m => ...)` — the effect-free
// per-key fast path. Both backends must emit byte-identical output for
// every shape in the bail catalog.
// ----------------------------------------------------------------------

describe('JS syntax and optional native parity — selector.subscribe auto-promotion', () => {
  test('promotes `class={() => sel(id) ? "a" : "b"}` shape', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const selected = signal(null)
      const isSel = createSelector(selected)
      export const Row = (row) => (
        <tr class={() => isSel(row.id) ? 'selected' : ''}>
          <td>{row.id}</td>
        </tr>
      )
    `))

  test('promotes bare `class={sel(k) ? a : b}` (no arrow)', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const selected = signal(null)
      const isSel = createSelector(selected)
      export const X = (k) => <div class={isSel(k) ? 'on' : 'off'}>x</div>
    `))

  test('promotes for setAttribute-style attrs (aria-current)', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const sel = createSelector(signal(null))
      export const X = (k) => <a aria-current={() => sel(k) ? 'page' : 'false'}>x</a>
    `))

  test('preserves deep key expression literally (item.deep.path.id)', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const sel = createSelector(signal(null))
      export const X = (item) => <div class={() => sel(item.deep.path.id) ? 'a' : 'b'}>x</div>
    `))

  test('bails when selector identifier is NOT createSelector result', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const someFn = (k) => k === 1
      export const X = (k) => <div class={() => someFn(k) ? 'a' : 'b'}>x</div>
    `))

  test('bails when key argument contains a signal call', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const selected = signal(null)
      const id = signal(0)
      const isSel = createSelector(selected)
      export const X = () => <div class={() => isSel(id()) ? 'a' : 'b'}>x</div>
    `))

  test('bails when a branch contains a signal call', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const selected = signal(null)
      const cls = signal('default')
      const isSel = createSelector(selected)
      export const X = (k) => <div class={() => isSel(k) ? cls() : 'b'}>x</div>
    `))

  test('bails when call has 2 args (not the standard shape)', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const selected = signal(null)
      const isSel = createSelector(selected)
      export const X = (k, extra) => <div class={() => isSel(k, extra) ? 'a' : 'b'}>x</div>
    `))

  test('bails when expression is NOT a ternary (plain call)', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const selected = signal(null)
      const isSel = createSelector(selected)
      export const X = (k) => <div class={() => isSel(k)}>x</div>
    `))
})

// ----------------------------------------------------------------------
// Text-child selector ternary auto-promotion (companion to className PR
// #898 — same detector, different emission target).
// ----------------------------------------------------------------------

describe('JS syntax and optional native parity — text-child selector.subscribe auto-promotion', () => {
  test('promotes `<td>{() => sel(k) ? "X" : ""}</td>` shape', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const selected = signal(null)
      const isSelected = createSelector(selected)
      export const Row = (row) => <td>{() => isSelected(row.id) ? '✓' : ''}</td>
    `))

  test('preserves deep key (item.deep.id)', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const sel = createSelector(signal(null))
      export const X = (item) => <span>{() => sel(item.deep.id) ? 'A' : 'B'}</span>
    `))

  test('bails when selector ID NOT createSelector result', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const fn = (k) => k === 1
      export const X = (k) => <span>{() => fn(k) ? 'A' : 'B'}</span>
    `))

  test('bails when branch contains a signal call', () =>
    compare(`
      import { createSelector, signal } from '@pyreon/reactivity'
      const cls = signal('x')
      const isSel = createSelector(signal(null))
      export const X = (k) => <span>{() => isSel(k) ? cls() : 'b'}</span>
    `))
})

// ----------------------------------------------------------------------
// Signal-method-call auto-promotion to `_bindDirect`.
// ----------------------------------------------------------------------

describe('JS syntax and optional native parity — signal-method-call auto-promotion', () => {
  test('Number.toFixed(2)', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const count = signal(0)
      export const X = () => <span>{count().toFixed(2)}</span>
    `))

  test('String.toUpperCase()', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const name = signal('a')
      export const X = () => <span>{name().toUpperCase()}</span>
    `))

  test('String.slice(0, 5)', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const s = signal('hello world')
      export const X = () => <span>{s().slice(0, 5)}</span>
    `))

  test('String.padStart(4, "0")', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const n = signal('1')
      export const X = () => <span>{n().padStart(4, "0")}</span>
    `))

  test('toString(16) (radix arg)', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const n = signal(255)
      export const X = () => <span>{n().toString(16)}</span>
    `))

  test('bails on non-safelist method (Array.sort)', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const arr = signal([1, 2, 3])
      export const X = () => <span>{arr().sort()}</span>
    `))

  test('bails when method args contain a signal call', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const s = signal('hello')
      const n = signal(0)
      export const X = () => <span>{s().slice(n())}</span>
    `))

  test('bails when receiver is not a known signal', () =>
    compare(`
      const v = 42
      export const X = () => <span>{v.toFixed(2)}</span>
    `))

  test('bails when method callee is computed (sig()["toFixed"](2))', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const c = signal(0)
      export const X = () => <span>{c()["toFixed"](2)}</span>
    `))
})

describe('JS syntax and optional native parity — HTML text entity escaping', () => {
  // The `&` in static text is escaped to `&amp;` UNLESS it forms a valid
  // char-ref: `#<dec>`, `#x<hex>`, or `<letter><word*>`. Both backends MUST
  // agree. Regression for the `&<digits>;` divergence (Rust wrongly accepted a
  // bare numeric run without `#`).
  test('bare numeric entity without # is escaped', () =>
    compare('export const X = () => <div>a&123;b</div>'))
  test('digit-led mixed run is escaped', () =>
    compare('export const X = () => <div>a&123abc;b</div>'))
  test('valid named entity is preserved', () =>
    compare('export const X = () => <div>a&amp;b</div>'))
  test('letter-led entity-ish run is preserved', () =>
    compare('export const X = () => <div>a&xyz;b</div>'))
  test('valid decimal char-ref is preserved', () =>
    compare('export const X = () => <div>a&#65;b</div>'))
  test('valid lowercase-x hex char-ref is preserved', () =>
    compare('export const X = () => <div>a&#x1F;b</div>'))
  test('uppercase #X hex is NOT a valid ref (matches JS regex)', () =>
    compare('export const X = () => <div>a&#X41;b</div>'))
  test('bare ampersand with spaces is escaped', () =>
    compare('export const X = () => <div>tom & jerry</div>'))
  test('empty entity (&;) is escaped', () => compare('export const X = () => <div>a&;b</div>'))
  test('hash-only (&#;) is escaped', () => compare('export const X = () => <div>a&#;b</div>'))
  test('underscore in named entity is preserved', () =>
    compare('export const X = () => <div>a&a_1;b</div>'))
})

describe('JS syntax and optional native parity — element-conditional templatization', () => {
  // A DOM wrapper around an inline element-conditional keeps the `_tpl` fast
  // path and routes the conditional child through `_mountSlot` (previously the
  // whole wrapper bailed to the jsx runtime). Both backends must emit this
  // byte-identically.
  test('ternary returning components', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const open = signal(false)
      export const X = () => <div class="card">{open() ? <Panel/> : <Empty/>}</div>
    `))
  test('ternary returning DOM elements', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const open = signal(false)
      export const X = () => <div>{open() ? <span>A</span> : <b>B</b>}</div>
    `))
  test('logical-and returning a component', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const n = signal(0)
      export const X = () => <section>{n() > 0 && <List/>}</section>
    `))
  test('static (non-signal) element-conditional mounts once (bare slot arg)', () =>
    compare(`export const X = (p) => <div>{p.cond ? <a/> : <b/>}</div>`))
  test('.map returning DOM elements', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const items = signal([])
      export const X = () => <ul>{items().map((x) => <li>{x}</li>)}</ul>
    `))
  test('mixed: static element sibling + element-conditional', () =>
    compare(`
      import { signal } from '@pyreon/reactivity'
      const show = signal(false)
      export const X = () => <div><span>hdr</span>{show() && <em>body</em>}</div>
    `))
  test('DIRECT static JSX child still hoists (NOT mountSlot)', () =>
    compare(`export const X = () => <div>{<span>Hi</span>}</div>`))
})

describe('JS syntax and optional native parity — rocketstyle collapse (full variant)', () => {
  interface Site {
    templateHtml: string
    lightClass: string
    darkClass: string
    rules: string[]
    ruleKey: string
  }
  // Compare JS vs native collapse emission. `sites` is keyed by a
  // [component, props, childrenText] tuple → resolved Site; we compute the
  // canonical FNV key both backends use so the lookup matches. JS gets a
  // Set/Map config; native gets the array/Record napi shape — same data.
  function cmp(
    input: string,
    candidates: string[],
    entries: Array<[string, Record<string, string>, string, Site]>,
    modeContext = { name: 'context', source: '@pyreon/ui-core' },
  ) {
    const sitesRecord: Record<string, Site> = {}
    for (const [comp, props, text, site] of entries) {
      sitesRecord[rocketstyleCollapseKey(comp, props, text)] = site
    }
    const jsCfg = {
      candidates: new Set(candidates),
      sites: new Map(Object.entries(sitesRecord)),
      modeContext,
    }
    const napiCfg = { candidates, sites: sitesRecord, modeContext }
    const js = transformJSX_JS(input, 'test.tsx', {
      collapseRocketstyle: jsCfg as never,
    }).code
    assertJavaScript(js)
    if (!nativeTransform) return
    // 6th native arg is the collapse config (typed loosely here).
    const rs = (nativeTransform as unknown as (...a: unknown[]) => { code: string })(
      input,
      'test.tsx',
      false,
      null,
      false,
      napiCfg,
    ).code
    expect(rs).toBe(js)
  }

  const SITE: Site = {
    templateHtml: '<button><span>Save</span></button>',
    lightClass: 'btn-l',
    darkClass: 'btn-d',
    rules: ['.btn-l{color:#000}', '.btn-d{color:#fff}'],
    ruleKey: 'rk1',
  }

  test('top-level full collapse (no braces)', () =>
    cmp(
      `export const C = () => <Button state="primary">Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('the mode context of another library', () =>
    cmp(
      `export const C = () => <Button state="primary">Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
      { name: 'look', source: './my-look' },
    ))

  test('fragment-child full collapse (brace-wrapped)', () =>
    cmp(
      `export const C = () => <><Button state="primary">Save</Button></>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('multi-prop (sorted-key canonical)', () =>
    cmp(
      `export const C = () => <Button size="md" state="primary">Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary', size: 'md' }, 'Save', SITE]],
    ))

  test('unresolved key keeps the normal mount', () =>
    cmp(
      `export const C = () => <Button state="secondary">X</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('non-candidate component is not collapsed', () =>
    cmp(
      `export const C = () => <Other state="primary">Save</Other>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('dynamic prop ({expr}) bails (full detector)', () =>
    cmp(
      `export const C = (p) => <Button state={p.s}>Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('two sites sharing a ruleKey → injectRules deduped once', () =>
    cmp(
      `export const C = () => <div><Button state="primary">Save</Button><Button state="primary">Save</Button></div>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('templateHtml/class with quotes + control chars escape like JSON.stringify', () =>
    cmp(
      `export const C = () => <Button state="primary">Save</Button>`,
      ['Button'],
      [
        [
          'Button',
          { state: 'primary' },
          'Save',
          {
            templateHtml: '<button title="a&quot;b"><span>S</span></button>',
            lightClass: 'l "q"',
            darkClass: 'd\\x',
            rules: ['.l{content:"\\""}'],
            ruleKey: 'rk2',
          },
        ],
      ],
    ))
})

describe('JS syntax and optional native parity — rocketstyle collapse (on*-handler partial)', () => {
  interface Site {
    templateHtml: string
    lightClass: string
    darkClass: string
    rules: string[]
    ruleKey: string
  }
  // Same harness as the full-variant block, exercising the `__rsCollapseH`
  // (on*-handler partial) path: a literal-prop site with ≥1 `on[A-Z]…` handler
  // peels the handlers into a re-emitted object literal while the literal-prop
  // subset still feeds the UNCHANGED key. Both backends must emit byte-identically.
  function cmpH(
    input: string,
    candidates: string[],
    entries: Array<[string, Record<string, string>, string, Site]>,
  ) {
    const sitesRecord: Record<string, Site> = {}
    for (const [comp, props, text, site] of entries) {
      sitesRecord[rocketstyleCollapseKey(comp, props, text)] = site
    }
    const jsCfg = {
      candidates: new Set(candidates),
      sites: new Map(Object.entries(sitesRecord)),
      modeContext: { name: 'context', source: '@pyreon/ui-core' },
    }
    const napiCfg = { candidates, sites: sitesRecord, modeContext: { name: 'context', source: '@pyreon/ui-core' } }
    const js = transformJSX_JS(input, 'test.tsx', {
      collapseRocketstyle: jsCfg as never,
    }).code
    assertJavaScript(js)
    if (!nativeTransform) return
    const rs = (nativeTransform as unknown as (...a: unknown[]) => { code: string })(
      input,
      'test.tsx',
      false,
      null,
      false,
      napiCfg,
    ).code
    expect(rs).toBe(js)
  }

  const SITE: Site = {
    templateHtml: '<button><span>Save</span></button>',
    lightClass: 'btn-l',
    darkClass: 'btn-d',
    rules: ['.btn-l{color:#000}', '.btn-d{color:#fff}'],
    ruleKey: 'rk1',
  }

  test('single handler, top-level (no braces) — emits __rsCollapseH + both imports', () =>
    cmpH(
      `export const C = () => <Button state="primary" onClick={() => go()}>Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('handler site as a JSX child is brace-wrapped', () =>
    cmpH(
      `export const C = () => <div><Button state="primary" onClick={() => go()}>Save</Button></div>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('multiple handlers + multi-prop (sorted key)', () =>
    cmpH(
      `export const C = () => <Button size="md" state="primary" onClick={h1} onMouseEnter={() => h2(1)}>Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary', size: 'md' }, 'Save', SITE]],
    ))

  test('handler with a comma-sequence body stays one argument (paren-wrapped)', () =>
    cmpH(
      `export const C = () => <Button state="primary" onClick={(e) => (e.stopPropagation(), go())}>Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('handler-only (no other props)', () =>
    cmpH(
      `export const C = () => <Button onClick={h}>Save</Button>`,
      ['Button'],
      [['Button', {}, 'Save', SITE]],
    ))

  test('unresolved key keeps the normal mount', () =>
    cmpH(
      `export const C = () => <Button state="secondary" onClick={h}>X</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('a non-handler {expr} prop bails both full AND partial', () =>
    cmpH(
      `export const C = (p) => <Button state={p.s} onClick={h}>Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))

  test('zero handlers → full path, never __rsCollapseH', () =>
    cmpH(
      `export const C = () => <Button state="primary">Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', SITE]],
    ))
})

describe('JS syntax and optional native parity — rocketstyle collapse (dynamic variant)', () => {
  interface Site {
    templateHtml: string
    lightClass: string
    darkClass: string
    rules: string[]
    ruleKey: string
  }
  // Same harness, exercising the dynamic-prop path: a ternary-of-two-literals
  // dimension prop expands into TWO resolver lookups (one per literal value),
  // emitting `__rsCollapseDyn` (no handlers) or `__rsCollapseDynH` (with). Each
  // fixture supplies both expanded sites. Byte-identical JS↔native.
  function cmpD(
    input: string,
    candidates: string[],
    entries: Array<[string, Record<string, string>, string, Site]>,
  ) {
    const sitesRecord: Record<string, Site> = {}
    for (const [comp, props, text, site] of entries) {
      sitesRecord[rocketstyleCollapseKey(comp, props, text)] = site
    }
    const jsCfg = {
      candidates: new Set(candidates),
      sites: new Map(Object.entries(sitesRecord)),
      modeContext: { name: 'context', source: '@pyreon/ui-core' },
    }
    const napiCfg = { candidates, sites: sitesRecord, modeContext: { name: 'context', source: '@pyreon/ui-core' } }
    const js = transformJSX_JS(input, 'test.tsx', {
      collapseRocketstyle: jsCfg as never,
    }).code
    assertJavaScript(js)
    if (!nativeTransform) return
    const rs = (nativeTransform as unknown as (...a: unknown[]) => { code: string })(
      input,
      'test.tsx',
      false,
      null,
      false,
      napiCfg,
    ).code
    expect(rs).toBe(js)
  }

  // Two resolved sites (primary/secondary) with IDENTICAL templateHtml (the
  // cross-value parity the dispatcher requires) but distinct classes + rules.
  const PRIMARY: Site = {
    templateHtml: '<button><span>Save</span></button>',
    lightClass: 'p-l',
    darkClass: 'p-d',
    rules: ['.p-l{color:#000}', '.p-d{color:#fff}'],
    ruleKey: 'rkP',
  }
  const SECONDARY: Site = {
    templateHtml: '<button><span>Save</span></button>',
    lightClass: 's-l',
    darkClass: 's-d',
    rules: ['.s-l{color:#333}'],
    ruleKey: 'rkS',
  }
  const SECONDARY_DIVERGENT: Site = {
    ...SECONDARY,
    templateHtml: '<button class=x><span>Save</span></button>',
  }
  const both = (
    extra: Record<string, string> = {},
  ): Array<[string, Record<string, string>, string, Site]> => [
    ['Button', { ...extra, state: 'primary' }, 'Save', PRIMARY],
    ['Button', { ...extra, state: 'secondary' }, 'Save', SECONDARY],
  ]

  test('a plain condition that is written again is taken where the JSX stands', () => {
    for (const el of [`<Button state={n > 1 ? 'primary' : 'secondary'}>Save</Button>`, `<Button state={n > 1 ? 'primary' : 'secondary'} onClick={go}>Save</Button>`]) {
      cmpD(`export const C = () => { let n = 1; const el = ${el}; n = 2; return <div>{el}</div> }`, ['Button'], both())
      cmpD(`export const C = () => { let n = 1; n = 2; return ${el} }`, ['Button'], both())
    }
  })

  test('no-handler ternary → __rsCollapseDyn (stride-2 classes)', () =>
    cmpD(
      `export const C = (p) => <Button state={p.on ? 'primary' : 'secondary'}>Save</Button>`,
      ['Button'],
      both(),
    ))

  test('ternary + handler → __rsCollapseDynH', () =>
    cmpD(
      `export const C = (p) => <Button state={p.on ? 'primary' : 'secondary'} onClick={() => go()}>Save</Button>`,
      ['Button'],
      both(),
    ))

  test('ternary + extra literal prop (sorted key)', () =>
    cmpD(
      `export const C = (p) => <Button size="md" state={p.on ? 'primary' : 'secondary'}>Save</Button>`,
      ['Button'],
      both({ size: 'md' }),
    ))

  test('dynamic site as a JSX child is brace-wrapped', () =>
    cmpD(
      `export const C = (p) => <div><Button state={p.on ? 'primary' : 'secondary'}>Save</Button></div>`,
      ['Button'],
      both(),
    ))

  test('complex cond expression is re-emitted verbatim', () =>
    cmpD(
      `export const C = (p) => <Button state={p.a && p.b > 2 ? 'primary' : 'secondary'}>Save</Button>`,
      ['Button'],
      both(),
    ))

  test('multiple handlers + ternary', () =>
    cmpD(
      `export const C = (p) => <Button state={p.on ? 'primary' : 'secondary'} onClick={h1} onFocus={() => h2()}>Save</Button>`,
      ['Button'],
      both(),
    ))

  test('half-resolved (only truthy site) keeps normal mount', () =>
    cmpD(
      `export const C = (p) => <Button state={p.on ? 'primary' : 'secondary'}>Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, 'Save', PRIMARY]],
    ))

  test('divergent templateHtml across values bails', () =>
    cmpD(
      `export const C = (p) => <Button state={p.on ? 'primary' : 'secondary'}>Save</Button>`,
      ['Button'],
      [
        ['Button', { state: 'primary' }, 'Save', PRIMARY],
        ['Button', { state: 'secondary' }, 'Save', SECONDARY_DIVERGENT],
      ],
    ))

  test('two ternaries (multi-axis) bail entirely', () =>
    cmpD(
      `export const C = (p) => <Button state={p.a ? 'primary' : 'secondary'} size={p.b ? 'md' : 'lg'}>Save</Button>`,
      ['Button'],
      both(),
    ))

  test('non-literal ternary branch bails', () =>
    cmpD(
      `export const C = (p) => <Button state={p.on ? p.x : 'secondary'}>Save</Button>`,
      ['Button'],
      both(),
    ))

  test('two dynamic sites share a value → rules deduped', () =>
    cmpD(
      `export const C = (p) => <div><Button state={p.a ? 'primary' : 'secondary'}>Save</Button><Button state={p.b ? 'primary' : 'secondary'}>Save</Button></div>`,
      ['Button'],
      both(),
    ))
})

describe('JS syntax and optional native parity — rocketstyle collapse (element-child variant)', () => {
  interface Site {
    templateHtml: string
    lightClass: string
    darkClass: string
    rules: string[]
    ruleKey: string
  }
  type StaticChild =
    | string
    | { tag: string; props: Record<string, string>; children: StaticChild[] }
  // Element-child sites key on `serializeStaticChildren(childTree)` as the
  // childrenText arg. We build the childTree literally + compute the key via the
  // SAME exported serializer the JS detector uses, so a matching native serialize
  // produces a matching key (collapse); a divergent serialize → key mismatch →
  // one backend collapses while the other keeps the mount → the diff fails.
  function cmpE(
    input: string,
    candidates: string[],
    entries: Array<[string, Record<string, string>, StaticChild[], Site]>,
  ) {
    const sitesRecord: Record<string, Site> = {}
    for (const [comp, props, childTree, site] of entries) {
      const childrenKey = serializeStaticChildren(childTree as never)
      sitesRecord[rocketstyleCollapseKey(comp, props, childrenKey)] = site
    }
    const jsCfg = {
      candidates: new Set(candidates),
      sites: new Map(Object.entries(sitesRecord)),
      modeContext: { name: 'context', source: '@pyreon/ui-core' },
    }
    const napiCfg = { candidates, sites: sitesRecord, modeContext: { name: 'context', source: '@pyreon/ui-core' } }
    const js = transformJSX_JS(input, 'test.tsx', {
      collapseRocketstyle: jsCfg as never,
    }).code
    assertJavaScript(js)
    if (!nativeTransform) return
    const rs = (nativeTransform as unknown as (...a: unknown[]) => { code: string })(
      input,
      'test.tsx',
      false,
      null,
      false,
      napiCfg,
    ).code
    expect(rs).toBe(js)
  }
  const T = (tag: string, props: Record<string, string>, children: StaticChild[]): StaticChild => ({
    tag,
    props,
    children,
  })
  const SITE: Site = {
    templateHtml: '<button class=c><span class=ico>Save</span></button>',
    lightClass: 'b-l',
    darkClass: 'b-d',
    rules: ['.b-l{color:#000}'],
    ruleKey: 'rkE',
  }

  test('single element child → baked __rsCollapse', () =>
    cmpE(
      `export const C = () => <Button state="primary"><span class="ico">Save</span></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', { class: 'ico' }, ['Save'])], SITE]],
    ))

  test('mixed text + element + text (clean_jsx_text + serialize parity)', () =>
    cmpE(
      `export const C = () => <Button state="primary">Press <kbd>Enter</kbd> now</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, ['Press ', T('kbd', {}, ['Enter']), ' now'], SITE]],
    ))

  test('recursive nesting (span > b)', () =>
    cmpE(
      `export const C = () => <Button state="primary"><span><b>Hi</b></span></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', {}, [T('b', {}, ['Hi'])])], SITE]],
    ))

  test('element child with multiple props (sorted key)', () =>
    cmpE(
      `export const C = () => <Button state="primary"><i data-x="1" class="a">x</i></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('i', { class: 'a', 'data-x': '1' }, ['x'])], SITE]],
    ))

  test('element-child site as a JSX child is brace-wrapped', () =>
    cmpE(
      `export const C = () => <div><Button state="primary"><span class="ico">Save</span></Button></div>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', { class: 'ico' }, ['Save'])], SITE]],
    ))

  test('text-only children → FULL path, never element-child', () =>
    cmpE(
      `export const C = () => <Button state="primary">Save</Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, ['Save'], SITE]],
    ))

  test('component (uppercase) child bails', () =>
    cmpE(
      `export const C = () => <Button state="primary"><Inner/></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', {}, [])], SITE]],
    ))

  test('handler on a child bails (cannot bake a handler)', () =>
    cmpE(
      `export const C = () => <Button state="primary"><span onClick={h}>x</span></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', {}, ['x'])], SITE]],
    ))

  test('expression child bails', () =>
    cmpE(
      `export const C = (p) => <Button state="primary"><span>{p.x}</span></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', {}, [])], SITE]],
    ))

  test('unresolved key keeps the normal mount', () =>
    cmpE(
      `export const C = () => <Button state="secondary"><span class="ico">Save</span></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', { class: 'ico' }, ['Save'])], SITE]],
    ))

  test('dynamic root prop + element child bails (root not all-literal)', () =>
    cmpE(
      `export const C = (p) => <Button state={p.s}><span class="ico">Save</span></Button>`,
      ['Button'],
      [['Button', { state: 'primary' }, [T('span', { class: 'ico' }, ['Save'])], SITE]],
    ))
})

// ── Corpus-sweep regression locks (2026-06 dual-backend deep validation) ──────
// A 644-file real-corpus byte-diff sweep surfaced three Rust-only divergences
// the curated fixtures missed. Each fix mirrors a JS-backend rule the Rust
// `contains_jsx_in_expr` / component-prop registration had not implemented.
// `compare()` asserts byte-identical output — these would FAIL against the
// pre-fix binary (verified via minimal repros: each flipped EQUAL false→true).
describe('JS syntax and optional native parity — corpus-sweep regressions', () => {
  // (1) Optional-chained `.map` returning JSX is a VNODE child (`_mountSlot`),
  // NOT text (`_bind .data` → renders `[object Object]`). Rust
  // `contains_jsx_in_expr` lacked a ChainExpression arm. Hit `image.tsx`
  // (`img.formats?.map(f => <source/>)`).
  test('optional-chained .map returning JSX (ChainExpression)', () =>
    compare('<picture>{() => formats()?.map((f) => <source srcset={f} />)}</picture>'))
  test('optional-chained .map in keyed list', () =>
    compare('<ul>{() => rows()?.map((r) => <li key={r.id}>{r.label}</li>)}</ul>'))

  // (2) A `.map`/`.filter`/any CallExpression-argument callback's param is a
  // RUNTIME item, NOT reactive props — a bare property read (`item.label`)
  // bakes STATIC (`textContent`), not a per-row `_bind()` renderEffect. Rust
  // registered the callback param as a component prop because the
  // `in_jsx_child_callback` flag only covered DIRECT JSX-child callbacks, not
  // nested CallExpression-arg callbacks. Hit `AnimationsGroupDemo.tsx`
  // (`items().map((item) => <div key={item.id}><span>{item.label}</span></div>)`).
  test('.map item-param read in a compiled element bakes static', () =>
    compare(
      '<List>{() => items().map((item) => (<div key={item.id} style="p:8"><span>{item.label}</span></div>))}</List>',
    ))
  test('.map item-param text child (single)', () =>
    compare('<List>{() => items().map((t) => (<div key={t.id}>{t.message}</div>))}</List>'))
  test('function-expression .map callback param bakes static', () =>
    compare(
      '<List>{() => items().map(function (item) { return (<div key={item.id}><span>{item.x}</span></div>) })}</List>',
    ))
  test('attribute-value render fn param STAYS reactive props (not a call arg)', () =>
    compare('<Grid renderItem={(p) => <span>{p.label}</span>} />'))

  // (3) An IIFE `(() => { … return <jsx/> })()` carries its JSX in the CALLEE
  // (an inline arrow), not the arguments — a VNODE child (`_mountSlot`), not
  // text. Rust `contains_jsx_in_expr`'s CallExpression arm only checked
  // arguments. Hit `@pyreon/zero-content`'s `Playground.tsx`
  // (`{(() => { … return <iframe/> })()}`).
  test('IIFE returning JSX is a vnode child (CallExpression callee)', () =>
    compare('<div>{(() => { const x = 1; return <iframe src="x" /> })()}</div>'))
  test('IIFE returning JSX after statements', () =>
    compare(
      '<section>{(() => { if (a) return null; return <article>{b()}</article> })()}</section>',
    ))

  // (4) An array-of-JSX const (`const arr = [<a/>, <b/>]`) or a map-of-JSX
  // const (`const rows = items.map(i => <li/>)`) used as a bare `{x}` child is
  // a VNODE-COLLECTION child (`_mountSlot` -> `mountChild` renders arrays), NOT
  // text (`textContent = arr` -> "[object Object],[object Object]"). Both
  // backends must add such a binding to `element_vars` (see
  // `is_jsx_collection_init`). Reported migration finding: `<div>{vnodeArray}</div>`.
  test('array-of-JSX const child is a vnode collection (_mountSlot)', () =>
    compare(
      'const arr = [<span>a</span>, <span>b</span>]; export const X = () => <div>{arr}</div>',
    ))
  test('map-of-JSX const child is a vnode collection (_mountSlot)', () =>
    compare(
      'const items = [1, 2]; const rows = items.map((i) => <li>{i}</li>); export const X = () => <ul>{rows}</ul>',
    ))
  test('array-of-JSX with a conditional element (returnsJsxValue recursion)', () =>
    compare(
      'const a = [c ? <b>x</b> : <i>y</i>, <span>z</span>]; export const X = () => <div>{a}</div>',
    ))
  test('plain string const child STAYS text (no over-classification)', () =>
    compare("const s = 'hi'; export const X = () => <div>{s}</div>"))
  test('array-of-primitives const stays text (no JSX element → not a collection)', () =>
    compare('const nums = [1, 2, 3]; export const X = () => <div>{nums}</div>'))
  test('plain call (non-inline callee) returning JSX stays text-classified', () =>
    compare('<div>{renderThing()}</div>'))
})

describe('JS syntax and optional native parity — bare-signal attribute → _bindDirect', () => {
  // The consistency fix: a bare signal attribute value (`class={active}`) binds
  // directly, matching the accessor form. Both backends must emit identically.
  test('class={sig} (bare)', () =>
    compareWithSignals(
      'function C(){ const active = signal(false); return <div class={active}><span/></div> }',
      ['active'],
    ))
  test('class={() => sig()} (accessor) — unchanged, still equal', () =>
    compareWithSignals(
      'function C(){ const active = signal(false); return <div class={() => active()}><span/></div> }',
      ['active'],
    ))
  test('style={sig} (bare)', () =>
    compareWithSignals(
      "function C(){ const color = signal('red'); return <div style={color}><span/></div> }",
      ['color'],
    ))
  test('data-attr={sig} (bare)', () =>
    compareWithSignals(
      'function C(){ const count = signal(0); return <div data-n={count}><span/></div> }',
      ['count'],
    ))
  test('selector identifier guard — class={sel} stays general (no bare-direct)', () =>
    compare(
      'function C(){ const sel = createSelector(signal(null)); return <div class={sel}><span/></div> }',
    ))
  test('bare signal in TEXT is unchanged (scope: attr-only)', () =>
    compareWithSignals("function C(){ const name = signal(''); return <div>{name}</div> }", [
      'name',
    ]))
})

describe('ssrTemplate — a JSX-bearing prop-derived const is not inlined (parity)', () => {
  // Both backends must REFUSE to inline here. Inlining splices PRE-transform
  // source into an `_ssr` hole, so two sibling `.map()` callbacks swapped
  // expressions and rendering died with `ReferenceError: p1 is not defined`.
  // The DOM path still inlines — there it is what keeps a prop-derived value
  // reactive — so the bail is scoped to SSR and the two backends must agree
  // on exactly that scoping.
  test('two sibling maps agree', () =>
    compareSsrTemplate(
      'function V(p){' +
        'const edges=p.edges.map((e)=>{const p1=e.from;return <path d={`M ${p1.x}`}/>});' +
        "const axis=p.depths.map((d,di)=><text x={String(di)}>{d===0?'E':`D ${d}`}</text>);" +
        'return <svg><g>{axis}</g><g>{edges}</g></svg>}',
    ))
})

describe('templates as component children — syntax and optional native parity', () => {
  // Whether an element is a value or mounted at once, and which position it is
  // in, are walk-state predicates the two backends compute independently (JS via
  // `findParent`, Rust via descent flags), so every boundary needs a parity case.
  test('sole element child of a component', () =>
    compare(
      'const A = () => <Provider theme={t}><div class="x"><span>{v()}</span></div></Provider>',
    ))
  test('indented sole child (whitespace elided)', () =>
    compare('const A = () => (\n  <Provider>\n    <div><b>x</b></div>\n  </Provider>\n)'))
  test('nested inside an element parent', () =>
    compare('const A = () => <div><Provider><section><h1>t</h1></section></Provider></div>'))
  test('MULTIPLE children', () =>
    compare('const A = () => <Provider><div>{a()}</div><div>{b()}</div></Provider>'))
  test('a meaningful TEXT sibling', () =>
    compare('const A = () => <Provider> text <div><b>x</b></div></Provider>'))
  test('a FRAGMENT between component and template', () =>
    compare('const A = () => <Provider><><div><b>x</b></div></></Provider>'))
  test('a member-expression tag is not treated as a component (pre-existing boundary)', () =>
    compare('const A = () => <Provider.Sub><div><b>x</b></div></Provider.Sub>'))
  test('a DOM-element parent', () =>
    compare('const A = () => <section><div><b>x</b></div></section>'))
  test('a render-prop child is never a template call', () =>
    compare(
      'const A = () => <For each={xs} by={r => r.id}>{(row) => <li><b>{row.n}</b></li>}</For>',
    ))
  test('component child of a component (no template) is unchanged', () =>
    compare('const A = () => <Provider><Child /></Provider>'))

  // The SSR string template has the identical shape and the identical bug, and
  // TWO emission paths: a self-contained call, and a BRACKETED emission whose
  // closing edit has to grow the matching `)` for the wrap.
  test('ssrTemplate — sole child, self-contained call', () =>
    compareSsrTemplate('const A = () => <Provider><div class="k">{readCtx()}</div></Provider>'))
  test('ssrTemplate — sole child, BRACKETED emission (preserved component hole)', () =>
    compareSsrTemplate('const A = () => <Provider><div class="k"><Consumer /></div></Provider>'))
  test('ssrTemplate — multiple children stay eager', () =>
    compareSsrTemplate('const A = () => <Provider><div>{a()}</div><div>{b()}</div></Provider>'))

  // Whether something stands in front of an element in the fragment that is the root.
  const LABEL = '<b>{() => name()}<u /></b>'
  test.each([
    ['nothing', LABEL],
    ['a component', `<Tag />${LABEL}`],
    ['an element', `${LABEL}${LABEL}`],
    ['text', `text${LABEL}`],
    ['a space that is written', `{' '}${LABEL}`],
    ['a line break', `\n  ${LABEL}\n`],
    ['a comment', `{/* first */}${LABEL}<Tag />`],
    ['a value', `{props.x}${LABEL}`],
    ['a condition', `{props.x && ${LABEL}}${LABEL}`],
    ['the other arm of a condition', `{props.x ? ${LABEL} : <Tag />}`],
    ['a component, and it is in a condition', `<Tag />{props.x ? ${LABEL} : null}`],
    ['a component, and it is in a fragment', `<Tag /><>${LABEL}</>`],
    ['a component in a fragment', `<><Tag /></>${LABEL}`],
    ['nothing in its own fragment, a component in the outer one', `<Tag /><><>${LABEL}</></>`],
    ['an SVG element', `<path d="M0" /><circle r={props.r} />`],
  ])('in front of an element of a root fragment: %s', (_what, parts) => {
    compareTplComponents(`const A = (props) => <>${parts}</>`)
    compareTplComponents(`function A(props) { if (props.y) return <>${parts}</>\n return <Tag /> }`)
    compareTplComponents(`const A = (props) => <For each={xs} by={(x) => x}>{() => <>${parts}</>}</For>`)
    compareTplComponents(`const A = both((props) => <>${parts}</>)`)
  })
})

// ─── `templatizeComponentChildren` parity ────────────────────────────────────
//
// The hand corpus for the option that absorbs COMPONENT children into the
// enclosing `_tpl()`. This was the blocker that kept the option JS-only: the
// napi call is POSITIONAL, so before the 8th arg existed the native backend
// silently emitted the un-templatized shape.
//
// A hand corpus locks KNOWN shapes; the combinatoric space between them is the
// `client-tpl-components` mode in `fuzz-equivalence.test.ts`. Both are required
// — this file names the shapes a reader needs to see, the fuzzer covers the
// products of them nobody enumerated.
describe('templatizeComponentChildren syntax and optional native parity', () => {
  // ── The emit itself ──
  test('append form — sibling component children, no placeholder', () =>
    compareTplComponents('const A = () => <div class="branch"><Node /><Node /></div>'))
  test('append form — a single component child', () =>
    compareTplComponents('const A = () => <div class="k"><Leaf /></div>'))
  // A static element BEFORE the component is the TRAILING-hole shape: it
  // absorbs, baking the sibling and appending the component after it. Every
  // other arrangement bails to `h()` — the hole would no longer run to the
  // element's own closing tag, so its extent would need a marker.
  test('append form — static element BEFORE the component (trailing hole)', () =>
    compareTplComponents('const A = () => <div><span>x</span><Leaf /></div>'))
  test('append form — SEVERAL static elements before the component', () =>
    compareTplComponents('const A = () => <div><h2>t</h2><h3>u</h3><Leaf /></div>'))
  test('append form — static prefix then SEVERAL components', () =>
    compareTplComponents('const A = () => <div><h2>t</h2><Alpha /><Beta /></div>'))
  test('append form — a trailing run reached through a fragment', () =>
    compareTplComponents('const A = () => <div><h2>t</h2><><Alpha /><Beta /></></div>'))
  test('bail — static element AFTER the component', () =>
    compareTplComponents('const A = () => <div><Leaf /><span>x</span></div>'))
  test('bail — text BEFORE a component', () =>
    compareTplComponents('const A = () => <div>hi <Leaf /></div>'))
  test('bail — expression alongside a component', () =>
    compareTplComponents('const A = () => <div><Leaf />{x()}</div>'))
  test('multi-hole source ordering', () =>
    compareTplComponents('const A = () => <div class="b"><Alpha /><Beta /><Gamma /></div>'))
  test('bail — multi-hole with static between them', () =>
    compareTplComponents('const A = () => <div class="b"><Alpha /><i>s</i><Beta /></div>'))
  test('a component child nested under a baked element', () =>
    compareTplComponents('const A = () => <div class="o"><section><Leaf /></section></div>'))
  test('a component child with its own children', () =>
    compareTplComponents('const A = () => <div class="b"><Card><p>hi</p></Card></div>'))
  test('a MEMBER-tag component child is absorbable', () =>
    compareTplComponents('const A = () => <div class="b"><Ctx.Provider /></div>'))
  test('an absorbed <For>', () =>
    compareTplComponents(
      'const A = () => <div class="b"><For each={xs} by={r => r.id}>{(r) => <p>{r.id}</p>}</For></div>',
    ))
  test('a component child under a bare fragment', () =>
    compareTplComponents('const A = () => <div class="b"><><Leaf /></></div>'))
  test('a component child under NESTED fragments', () =>
    compareTplComponents('const A = () => <div class="b"><><><Leaf /></></></div>'))

  // ── Preservation: the hole must be WALKED, not sliced ──
  test('preserved hole keeps _rp on the absorbed component props', () =>
    compareTplComponents(
      'function C(props) { return <div class="b"><Leaf title={props.t} /></div> }',
    ))
  test('preserved hole keeps the signal auto-call', () =>
    compareTplComponentsWithSignals('const A = () => <div class="b"><Leaf n={s} /></div>', ['s']))
  test('preserved hole keeps a NESTED _tpl', () =>
    compareTplComponents('const A = () => <div class="b"><Card><div><b>x</b></div></Card></div>'))

  // ── Every position of an element that mounts components ──
  test('position — one of several children of a component', () =>
    compareTplComponents(
      'const A = () => <Provider><div class="k"><Leaf /></div><p>x</p></Provider>',
    ))
  test('position — the only child of a component', () =>
    compareTplComponents('const A = () => <Provider><div class="k"><Leaf /></div></Provider>'))
  test('position — a member-tag parent', () =>
    compareTplComponents(
      'const A = () => <Ctx.Provider><div class="k"><Leaf /></div></Ctx.Provider>',
    ))
  test('position — a fragment parent', () =>
    compareTplComponents('const A = () => <><div class="k"><Leaf /></div></>'))
  test('position — a DOM parent', () =>
    compareTplComponents('const A = () => <main><div class="k"><Leaf /></div></main>'))
  test('position — an expression container', () =>
    compareTplComponents('const A = () => <Comp>{<div class="k"><Leaf /></div>}</Comp>'))
  test('position — an attribute value', () =>
    compareTplComponents('const A = () => <Comp slot={<div class="k"><Leaf /></div>} />'))
  test('position — a map callback', () =>
    compareTplComponents(
      'const A = () => <Comp>{xs.map(x => <div class="k"><Leaf /></div>)}</Comp>',
    ))
  test('position — a ternary branch', () =>
    compareTplComponents('const A = () => <Comp>{c ? <div class="k"><Leaf /></div> : null}</Comp>'))
  test('position — a component inside nested fragments', () =>
    compareTplComponents(
      'const A = () => <Provider><div><><><Leaf /></></></div><p>x</p></Provider>',
    ))
  test('position — a static template next to another child', () =>
    compareTplComponents(
      'const A = () => <Provider><div class="k"><b>x</b></div><p>y</p></Provider>',
    ))

  // ── Scope: the option is additive ──
  // SSR reads it only to know which elements the client templates (#4385 D:
  // fixed placeholder children are bracketed); this source has none.
  test('SSR is unaffected by the option when no child is a placeholder', () => {
    const src = 'const A = () => <div class="b"><Leaf /></div>'
    const js = transformJSX_JS(src, 'test.tsx', { ssr: true, templatizeComponentChildren: true })
    expect(js.code).toBe(transformJSX_JS(src, 'test.tsx', { ssr: true }).code)
    if (!nativeTransform) return
    const rs = nativeTransform(src, 'test.tsx', true, null, false, undefined, false, true)
    expect(rs.code).toBe(js.code)
  expectSameMap(rs, js)
    // …and identical to the same source compiled with the option OFF.
    expect(rs.code).toBe(transformJSX_JS(src, 'test.tsx', { ssr: true }).code)
  })
  test('self-closing roots are untouched', () =>
    compareTplComponents('const A = () => <div class="b" />'))
  test('the deep-tree shape (the measured win)', () =>
    compareTplComponents(
      'const Node = (props) => <div class="branch"><Node d={props.d} /><Node d={props.d} /></div>',
    ))

  describe('prop-derived const initialized by a factory call (useX / createX)', () => {
    it('a `useX` result is referenced, not re-invoked, in both backends', () => {
      compare(
        `function C(props){ const s = useThing({ n: props.n }); return <div class={() => s.open() ? 'a' : 'b'}>{() => s.label()}</div> }`,
      )
    })
    it('a `createX` result is referenced, not re-invoked, in both backends', () => {
      compare(
        `function C(props){ const m = createModel(props.data); return <div class={() => m.view()}>{() => m.title()}</div> }`,
      )
    })
    it('the member form `Feature.useX(props.q)` agrees across backends', () => {
      compare(
        `function C(props){ const r = Posts.useSearch(props.q); return <div>{() => r.data()}</div> }`,
      )
    })
    it('an unrecognised callee still inlines identically in both backends', () => {
      compare(`function C(props){ const cls = cx(props.a, props.b); return <div class={cls}/> }`)
    })
    it('a lowercase `use`-prefixed name is not treated as a hook in either backend', () => {
      compare(`function C(props){ const v = username(props.id); return <div>{v}</div> }`)
    })
  })
})

describe('`_mountSlot` sole-slot verdict (both backends)', () => {
  // The flag is the compiler's SSR-level soleness verdict, emitted as a fourth
  // `_mountSlot` argument on exactly the sole shape; the same predicate gates
  // the lone-reactive-text `firstChild` fast form. Byte-parity here is what
  // keeps the two backends from disagreeing about which slots SSR marked.
  const both = (src: string): string => {
    compare(src)
    return transformJSX_JS(src, 'test.tsx').code
  }
  it('a sole accessor slot carries `, true`', () => {
    expect(
      both(`const A = () => <b>{() => (s() ? <>{() => t()}<input /></> : <i/>)}</b>`),
      // A conditional with pure arms lowers to `_cond`, whose sole flag is `1`.
    ).toMatch(/__p0, (true|1)\)/)
  })
  it('a `{null}` sibling makes the slot NOT sole (SSR marks it)', () => {
    const js = both(`const A = () => <main>{null}{() => (s() ? <input /> : <i/>)}</main>`)
    expect(js).toContain('__root, __p0)')
    expect(js).not.toMatch(/, (true|1)\)/)
  })
  it('a fragment-wrapped slot is NOT sole', () => {
    expect(both(`const A = () => <span><>{() => (s() ? <b/> : <i/>)}</></span>`)).not.toMatch(
      /, (true|1)\)/,
    )
  })
  it('a slot with a static sibling before it is NOT sole', () => {
    expect(both(`const A = () => <p><i/>{() => (s() ? <b/> : <u/>)}</p>`)).not.toMatch(/, (true|1)\)/)
  })
  it('a wrapped `props.children` sole slot carries `, true`', () => {
    expect(both(`const C = (props) => <div class="c">{props.children}</div>`)).toContain(
      '_mountSlot(() => (props.children), __root, __p0, true)',
    )
  })
  it('a lone reactive text SSR does not treat as sole takes the `_textSlot` form', () => {
    expect(both(`const A = () => <p>{null}{() => n()}</p>`)).toContain('_textSlot(__root, __p0)')
    expect(both(`const A = () => <p><>{() => n()}</></p>`)).toContain('_textSlot(__root, __p0)')
    expect(both(`const A = () => <p>{() => n()}</p>`)).toContain('__root.firstChild')
  })
})

describe('text fusion — syntax and optional native parity', () => {
  // `<p>Hello {name}!</p>` lowers to ONE `_fuse(...)` accessor child on the
  // client, `_ssr` and h() paths (see jsx.ts `fuseTextChildren`). The native
  // backend must emit the same bytes AND draw the same fusion boundary — a
  // backend that fuses one shape more or less than the other diverges on the
  // wire, not just in the template.
  const SIG = `const name = signal('x'); const n = signal(1); `
  const shapes = [
    SIG + `const v = <p>Hello {name}!</p>`,
    SIG + `const v = <p>{name}{n}</p>`,
    SIG + `const v = <p>{n} items</p>`,
    SIG + `const v = <p>{"a"}{name} {"b"}{54}</p>`,
    SIG + `const v = <p>x {() => name()} y</p>`,
    SIG + `const v = <p>a "q" \\ {name}</p>`,
    `function C(props){ return <p>Hello {props.name}!</p> }`,
    `function C(props){ return <div><p>Hello {props.name}!</p><i>{props.n} items</i></div> }`,
    `function C(props){ return <ul>{props.items.map((r) => <li>{r.a} / {r.b}</li>)}</ul> }`,
    // boundary: none of these fuse, on either backend
    SIG + `const v = <p>{name()}</p>`,
    `const x = 1; const v = <p>Hello {x}!</p>`,
    SIG + `const v = <p>Hello {name}!<i></i></p>`,
    `function C(props){ return <p>a {props.children} b</p> }`,
    `const cell = (v) => <b>{v}</b>; ` + SIG + `const v = <p>a {cell(n())} b</p>`,
    SIG + `const v = <p>a {n() && <i/>} b</p>`,
    `const el = <b/>; ` + SIG + `const v = <p>{name} {el}</p>`,
    SIG + `const v = <Comp>Hello {name}!</Comp>`,
    SIG + `const v = <p>{name}<>!</></p>`,
  ]
  for (const src of shapes) {
    test(`client: ${src}`, () => compare(src))
    test(`ssr h(): ${src}`, () => compareSsr(src))
    test(`ssr _ssr: ${src}`, () => compareSsrTemplate(src))
  }
  test('lens parity on a fused run with a static part', () =>
    compareLens(`const x = 1; ` + SIG + `const v = <p>Hello {name}, {x}!</p>`))
  test('the fused emit is real on both backends', () => {
    const src = SIG + `const v = <p>Hello {name}!</p>`
    expect(transformJSX_JS(src, 'test.tsx').code).toContain('_fuse("Hello ", name(), "!")')
    if (!nativeTransform) return
    expect(nativeTransform(src, 'test.tsx', false, null).code).toContain(
      '_fuse("Hello ", name(), "!")',
    )
  })
})

/**
 * A NAMESPACED attribute name (`xlink:href`, `xml:lang`) parses as
 * `JSXNamespacedName`, not `JSXIdentifier`. Every name reader in the template
 * emitter used to be written `name?.type === 'JSXIdentifier' ? … : ''`, so the
 * qualified name arrived as the EMPTY STRING — and the two backends then
 * produced two DIFFERENT wrong answers, neither of them an error:
 *
 *   JS      static  → baked `<use ="/static">` (malformed HTML) into `_tpl`
 *           dynamic → `_setAttr(el, "", u)` (writes an empty-named attribute)
 *   native  static  → attribute DROPPED from the baked HTML
 *           dynamic → no setter emitted at all
 *
 * So `<use xlink:href="#icon">` — the SVG sprite idiom — rendered nothing in
 * every compiled app, silently, and differently per backend.
 *
 * Both backends now read the name through ONE helper (`jsxAttrName` /
 * `jsx_attr_name`), so the qualified name reaches the bake, the dynamic setter
 * and the prescan alike, and the element KEEPS its template. The bail that
 * stood here first was the safe half of the fix and is gone: it cost the
 * element its template AND landed on an `h()` path that was itself wrong for
 * this shape (`setAttribute('xlink:href')` writes a null-namespace attribute an
 * SVG `<use>` ignores — measured `bbox.width === 0` in Chromium), so it moved
 * the bug rather than closing it. The namespace is resolved in the runtime now;
 * see `foreignAttrNamespace` in runtime-dom's props.ts.
 *
 * The equivalence assertion is the load-bearing half: a one-sided fix is
 * exactly the byte-divergence this file exists to catch, and the corpus here is
 * the ONLY thing that exercises the shape on both backends.
 */
describe('namespaced attribute names — both backends emit identically', () => {
  const shapes = [
    '<div><use xlink:href={u} /></div>',
    '<div><use xlink:href="/static" /></div>',
    '<div><a xlink:href={u}>x</a></div>',
    '<div><span xml:lang="cs">x</span></div>',
    '<svg><use xlink:href={u} /></svg>',
    '<svg><use xlink:href="#icon" /></svg>',
    // Mixed with ordinary attributes on the same element.
    '<div><use href={a} xlink:href={b} class="c" /></div>',
    // A namespaced attribute on a NESTED element, with static siblings whose
    // ref walks must survive it.
    '<div><p>ok</p><use xlink:href={u} /></div>',
    '<svg><title>t</title><use xlink:href={u} class="i" /><desc>d</desc></svg>',
    // Two namespaced attributes on one element.
    '<svg><use xlink:href="#a" xlink:title="t" /></svg>',
    // A namespaced attribute on the ROOT element.
    '<use xlink:href={u} />',
    // A namespaced attribute inside a `.map` row (the per-item emit path).
    '<ul>{items.map((i) => <use xlink:href={i.id} />)}</ul>',
    // Namespaced on a COMPONENT — must reach the props object, not the template.
    '<Comp xlink:href={u} />',
    // Duplicate namespaced attrs — JSX last-wins, which the emitter dedupes.
    '<svg><use xlink:href="#a" xlink:href="#b" /></svg>',
  ]
  for (const src of shapes) {
    test(`client: ${src}`, () => compare(src))
    test(`ssr h(): ${src}`, () => compareSsr(src))
    test(`ssr _ssr: ${src}`, () => compareSsrTemplate(src))
  }

  test('the element KEEPS its template and carries the QUALIFIED name', () => {
    for (const [src, expected] of [
      // The value is read where the JSX stands and handed to the build as `__v0`.
      ['<div><use xlink:href={u} /></div>', '_setAttrStatic(__e0, "xlink:href", __v0)'],
      ['<div><use xlink:href="/static" /></div>', 'xlink:href=\\"/static\\"'],
    ] as const) {
      for (const [name, code] of [
        ['js', transformJSX_JS(src, 'test.tsx').code],
        ...(nativeTransform
          ? [['native', nativeTransform(src, 'test.tsx', false, null).code]]
          : []),
      ] as const) {
        expect(code, `${name}: must templatize`).toContain('_tpl(')
        expect(code, `${name}: must carry the qualified name`).toContain(expected)
        // The two pre-fix wrong answers, one per backend.
        expect(code, `${name}: no empty-named setter`).not.toMatch(/_setAttr(?:Static)?\(__e0, ""/)
        expect(code, `${name}: no empty-named bake`).not.toContain('<use =')
      }
    }
  })

  test('an ordinary attribute on the same tag keeps its plain name', () => {
    for (const code of [
      transformJSX_JS('<div><use href={u} /></div>', 'test.tsx').code,
      ...(nativeTransform
        ? [nativeTransform('<div><use href={u} /></div>', 'test.tsx', false, null).code]
        : []),
    ]) {
      expect(code).toContain('_setAttrStatic(__e0, "href", __v0)')
      expect(code).toContain('}))(u)')
    }
  })
})


describe('JS syntax and optional native parity — static mixed checkbox state', () => {
  for (const attr of ['indeterminate', 'indeterminate={true}', 'indeterminate={false}', 'indeterminate={null}', 'indeterminate="true"']) {
    test(attr, () => compare(`<div><input type="checkbox" ${attr} /></div>`))
  }
})

// ─── Backend parity — four divergences (audit 2026-10-20) ─────────────────
//
// Each block asserts the two backends agree AND the agreed output is the
// CORRECT shape. Agreement alone is not enough: a both-wrong pair (the
// `i() = 1` syntax error, for one) would pass a pure equality check.

describe('backend parity #1 — transitive prop-derived inlining in non-top-level containers', () => {
  const body = 'const a = props.s; const b = a + 1; return <Foo x={b} />'
  const shapes: Array<[string, string]> = [
    ['object-literal method', `const o = { r: (props) => { ${body} } }`],
    ['higher-order wrapper', `const W = (C) => (props) => { ${body} }`],
    ['class field arrow', `class K { f = (props) => { ${body} } }`],
    ['array element', `const arr = [(props) => { ${body} }]`],
    ['ternary branch', `const t = cond ? (props) => { ${body} } : null`],
    ['export default object', `export default { r: (props) => { ${body} } }`],
  ]
  for (const [name, src] of shapes) {
    test(`${name}: b resolves through a → props.s, not the captured const`, () => {
      const code = transformJSX_JS(src, 'test.tsx').code
      assertJavaScript(code)
      expect(code, `${name}: transitive resolution reached props.s`).toContain('(props.s) + 1')
      expect(code, `${name}: no unresolved captured const in the _rp thunk`).not.toContain('_rp(() => (a + 1))')
      compare(src)
    })
  }
})

describe('backend parity #2 — defaulted props param (`props = {}`) is a props param', () => {
  for (const src of [
    'function C(props = {}) { return <div>{props.x}</div> }',
    'const C = (props = {}) => <div>{props.x}</div>',
    'const C = (props = { x: 1 }) => <div>{props.x}</div>',
  ]) {
    test(src, () => {
      const code = transformJSX_JS(src, 'test.tsx').code
      assertJavaScript(code)
      expect(code, 'props.x is bound reactively').toContain('_bindProp(props, "x"')
      expect(code, 'props.x is not baked as a static child').not.toContain('_setChild')
      compare(src)
    })
  }
})

describe('backend parity #3 — object/class KEY named like a signal is not a read', () => {
  test('`{ source: 1 }` stays a static literal (no _rp wrap)', () => {
    const src = 'const source = signal(0)\nconst el = <Foo g={{ source: 1 }} />'
    const code = transformJSX_JS(src, 'test.tsx').code
    assertJavaScript(code)
    expect(code).toContain('g={{ source: 1 }}')
    expect(code).not.toContain('_rp(() => ({ source: 1 }))')
    compare(src)
  })
  test('object method named like a signal is not a read', () => {
    const src = 'const source = signal(0)\nconst el = <Foo g={{ source() { return 1 } }} />'
    const code = transformJSX_JS(src, 'test.tsx').code
    assertJavaScript(code)
    expect(code).not.toContain('_rp(() => ({ source() { return 1 } }))')
    compare(src)
  })
  test('shorthand `{ source }` is still a READ and stays wrapped', () => {
    const src = 'const source = signal(0)\nconst el = <Foo h={{ source }} />'
    const code = transformJSX_JS(src, 'test.tsx').code
    expect(code).toContain('_rp(() => ({ source }))')
    compare(src)
  })
  test('prop-derived key named like the const is not a read either', () => {
    const src = 'function C(props) { const r = props.x; return <Foo k={{ r: 1 }} /> }'
    const code = transformJSX_JS(src, 'test.tsx').code
    expect(code).toContain('k={{ r: 1 }}')
    compare(src)
  })
})

describe('backend parity #4 — signal in an assignment / update TARGET', () => {
  const handlers: Array<[string, string, string[], string[]]> = [
    // [name, handler body, must contain, must not contain]
    ['member write indexed by a signal', '{ a[i] = 1 }', ['a[i()] = 1'], ['i() =']],
    ['postfix update of a signal', 'i++', ['i++'], ['i()++']],
    ['assignment to a signal', '{ i = 2 }', ['i = 2'], ['i() =']],
    ['update of a signal member', 's.value++', ['s().value++'], []],
    ['destructuring target (bare)', '{ [i] = arr }', ['[i] = arr'], ['i()']],
    ['destructuring target (member, computed key read)', '{ [a[i]] = arr }', ['[a[i()]] = arr'], ['[i()] =']],
  ]
  for (const [name, handler, must, mustNot] of handlers) {
    test(name, () => {
      const src = `function App() {
  const i = signal(0)
  const a = []
  const s = signal({ value: 0 })
  const arr = []
  return <div><button onClick={() => ${handler}} /></div>
}`
      const code = transformJSX_JS(src, 'test.tsx').code
      assertJavaScript(code)
      for (const m of must) expect(code, `${name}: contains ${m}`).toContain(m)
      for (const m of mustNot) expect(code, `${name}: must not contain ${m}`).not.toContain(m)
      compare(src)
    })
  }
  test('for-in/of with a bare signal target keeps the head bare', () => {
    const src = `function App() {
  const i = signal(0)
  const xs = []
  return <div><button onClick={() => { for (i of xs) {} }} /></div>
}`
    const code = transformJSX_JS(src, 'test.tsx').code
    assertJavaScript(code)
    expect(code).toContain('for (i of xs)')
    expect(code).not.toContain('i() of')
    compare(src)
  })
})

describe('backend parity — a reactive expression that STARTS with an object literal parses', () => {
  for (const [name, src] of [
    ['member of an object literal (attr)', 'function App() {\n  const s = signal(1)\n  return <div title={{ a: s() }.a} />\n}'],
    ['bare object literal (attr)', 'function App() {\n  const s = signal(1)\n  return <div title={{ a: s() }} />\n}'],
    ['computed member of an object literal', 'function App() {\n  const s = signal(1)\n  return <div title={{ a: s() }["a"]} />\n}'],
  ] as const) {
    test(name, () => {
      const code = transformJSX_JS(src, 'test.tsx').code
      assertJavaScript(code)
      expect(code).toContain('() => ({ a: s() }')
      compare(src)
    })
  }
})

describeNative('re-mountable component-child templates (#3955)', () => {
  // A template emitted as a component's CHILD is built once and may be mounted
  // again as the same object, so it carries `_tpl`'s third argument. Locked in
  // BOTH backends — the JS oracle and the Rust mirror must agree byte for byte.
  const cases: Array<[string, string]> = [
    ['sole child', `const A = () => <Show when={g()}><p>{() => v()}</p></Show>`],
    ['several children', `const A = () => <Show when={g()}><p>h</p><p>{() => v()}</p></Show>`],
    ['inside a fragment', `const A = () => <Show when={g()}><><p>{() => v()}</p></></Show>`],
    ['a root template is not a child', `const A = () => <p>{() => v()}</p>`],
  ]
  for (const [name, source] of cases) {
    test(name, () => compare(source))
  }

  test('flags a braced child, and only a braced child', () => {
    const child = transformJSX_JS(`const A = () => <Show when={g()}><p>{() => v()}</p></Show>`, 't.tsx').code
    const root = transformJSX_JS(`const A = () => <p>{() => v()}</p>`, 't.tsx').code
    expect(child).toMatch(/_tpl\([^]*?, 1\)/)
    expect(root).not.toMatch(/, 1\)/)
  })
})

describe('JS syntax and optional native parity — SSR props with a different content attribute, or none', () => {
  // `<textarea defaultValue>` bails to the h() path (its default is text
  // content); `indeterminate` / `volume` have no content attribute and are
  // skipped rather than baked. Both backends must agree byte for byte.
  test('textarea defaultValue bails', () =>
    compareSsrTemplate('export const C = () => <div><textarea defaultValue="draft" /></div>'))
  test('indeterminate is skipped, not baked', () =>
    compareSsrTemplate('export const C = () => <input type="checkbox" indeterminate />'))
  test('volume is skipped, not baked', () =>
    compareSsrTemplate('export const C = () => <video volume={0.5} />'))
  test('input defaultValue reaches _ssrAttr', () =>
    compareSsrTemplate('export const C = () => <input defaultValue="x" />'))
  // A live prop and its default share one content attribute; which wins is a
  // runtime question, so the element bails to the h() path in BOTH backends.
  for (const src of [
    '<input value="cur" defaultValue="def" />',
    '<input defaultValue="def" value={v} />',
    '<input type="checkbox" defaultChecked checked={c} />',
    '<video defaultMuted muted={m} />',
    '<div class="f"><input defaultValue="def" value={v} /></div>',
  ]) {
    test(`live prop + default bails: ${src}`, () => {
      compareSsrTemplate(`export const C = () => ${src}`)
      const js = transformJSX_JS(`export const C = () => ${src}`, 'test.tsx', { ssr: true, ssrTemplate: true }).code
      expect(js).not.toContain('_ssr(')
    })
  }
})

describe('JS syntax and optional native parity — named accessor DOM props (#4086)', () => {
  // A non-literal DOM-property value may be an accessor: static position emits
  // `_setPropStatic`, reactive position `_setProp`; literals keep the raw
  // assignment. Both backends must make the same three-way decision.
  test('static named binding / member / literal', () => {
    compare('<div><input type="checkbox" checked={isOn} /><span>x</span></div>')
    compare('<div><input disabled={x.y} value={getV} /><span>x</span></div>')
    compare('<div><input checked={true} disabled={-1} /><select value={`b`}><option/></select></div>')
  })
  test('reactive function-valued prop', () => {
    compare('function A(p) { return <div><input checked={p.c} /><span>x</span></div> }')
    compare('<div><input checked={sel(k) ? on : off} /><span>x</span></div>')
  })
  test('named accessor child', () => {
    compare('function A() { const label = () => n(); return <p>{label}</p> }')
    compare('function A() { function label() { return n() } return <p><b/>{label}<i/></p> }')
  })
})

describe('JS syntax and optional native parity — named accessor attributes (#5182)', () => {
  // A static-position class / generic attribute / dangerouslySetInnerHTML whose
  // value may be a function goes through the sink's static twin; a value that
  // can never be one (literal, template, object, array, unary, binary, a
  // conditional of those) keeps the one-shot setter. Both backends must draw
  // the line in the same place, and a class served only by the twin must not
  // import `_setClass`.
  test('named binding / member / call / logical on each sink', () => {
    compare('function A() { const f = () => n(); return <div><span title={f} class={f} style={f} /><b/></div> }')
    compare('<div><span title={x.y} class={pick()} dangerouslySetInnerHTML={html} data-a={a || b} /><b/></div>')
    compare('<div><span title={c ? f : "b"} aria-label={(f as never)} onclick={f} /><b/></div>')
    compare('import f from "./f"; export const C = () => <div><span title={f} /><b/></div>')
  })
  test('never-function values keep the one-shot setter', () => {
    compare('<div><span title={`a${b}`} class={["a", b]} dangerouslySetInnerHTML={{ __html: h }} /><b/></div>')
    compare('<div><span data-n={a + 1} data-u={-a} data-t={typeof a} data-c={c ? "a" : `b${d}`} /><b/></div>')
    compare('<div><span title={null} class={undefined} /><b/></div>')
    compare("<div><span id={String(x)} data-m={Math.max(1, 2)} data-o={Math.max(1, x)} /><b/></div>")
  })
  test('reactive position is unchanged', () => {
    compare('function A(p) { return <div><span title={p.t} class={p.c} style={p.s} /><b/></div> }')
  })
  // #5182 review: a static setter that may start a live binding returns its
  // disposer into the template's cleanup; one that never can stays a plain
  // statement. Both backends must collect the same calls in the same order.
  test('static setters that may bind are collected into the template cleanup', () => {
    compare('function A() { const f = () => n(); return <div>{() => s() ? <p><i title={f} class={f} style={f} /><b/></p> : <b/>}</div> }')
    compare('<div><input checked={f} value={g} /><input checked={a > b} /><b/></div>')
    compare('<div><span style={f} /><span style={{ color: c }} /><span style={`w:${w}`} /><b/></div>')
    compare('<div><i>{f}</i><i>a{f}b</i><i>{x.y}</i><i>{a + b}</i><i>{c ? "a" : "b"}</i><i>{[a, b]}</i><b/></div>')
    compare('<ul><b/>{items}<i>{n}</i><b/></ul>')
    compare('function A(r) { return <For each={rows} by={(x) => x.id}>{(x) => <li title={x.t}>{x.label}</li>}</For> }')
  })
})

// Static-prop fold (`_pk` / `_pp`, core `props.ts`): eligibility (capitalized
// component, never re-bound props param) and the operator whitelist must agree
// byte-for-byte between backends.
describe('JS syntax and optional native parity — static-prop fold', () => {
  const cases: [string, string][] = [
    ['fn decl, arithmetic + pass-through', 'function Node(props) { return <div><Node depth={props.depth - 1} tag={props.tag} /></div> }'],
    ['template, ternary, logical', 'const C = (props) => <R n={`x${props.a}`} c={props.a ? "y" : props.b} l={props.a || 0} />'],
    ['unary whitelist', 'const C = (props) => <R v={-props.n} u={typeof props.n} b={!props.f} />'],
    ['rejected shapes keep _rp', 'const C = (props) => <R y={props.y + count()} z={props.o.k} w={props.s instanceof props.t} i={"k" in props.o} o={props?.z} g={1n + props.y} />'],
    ['lowercase helper keeps _rp', 'const row = (item) => <R x={item.x} y={item.x + 1} />'],
    ['re-bound param', 'function C(props) { props = other; return <R y={props.y} /> }'],
    ['destructuring write', 'function C(props) { ({ props } = o); return <R y={props.y} /> }'],
    ['catch shadow', 'function C(props) { try {} catch (props) {} return <R y={props.y} /> }'],
    ['nested shadowing param', 'function C(props) { const f = (props) => <R x={props.x} />; return <R y={props.y} /> }'],
    ['update write', 'function C(props) { props++; return <R y={props.y} /> }'],
    ['exported fn expression', 'export const C = function (props) { return <R y={props.y * 2} /> }'],
    ['export default + TS layers', 'export default function C(props) { return <R y={props.y as number} k={(props.k)!} /> }'],
    ['splitProps result not folded', 'const C = (props) => { const [own] = splitProps(props, ["a"]); return <R a={own.a} b={props.b == null} /> }'],
    ['class method not folded', 'class X { render(props) { return <R a={props.a} /> } }'],
    ['map callback param', 'const Outer = (props) => <div>{list.map((p) => <R a={p.a} b={props.b} />)}</div>'],
  ]
  for (const [name, src] of cases) test(name, () => compare(src, 'test.tsx'))
})

// ─── SSR ranges for client placeholders (#4385 case D) ───────────────────────
// Every child the client template lowers to `<!>` is a range on the server; a
// FIXED child gets `_slot(x)` (h() path) or `<!--$-->` + `_escSole(x)` +
// `<!--/$-->` (`_ssr` path), only where the client templates the element. The
// expected strings are the JS emit's own contract (no backend agreement
// involved); the native backend must then match byte for byte in every mode.
function compareSsrAllModes(input: string) {
  for (const ssrTemplate of [false, true]) {
    for (const tcc of [false, true]) {
      const js = transformJSX_JS(input, 'test.tsx', {
        ssr: true,
        ssrTemplate,
        templatizeComponentChildren: tcc,
      })
      assertJavaScript(js.code)
      if (!nativeTransform) continue
      const rs = nativeTransform(input, 'test.tsx', true, null, false, undefined, ssrTemplate, tcc)
      expect(rs.code, `ssrTemplate=${ssrTemplate} tcc=${tcc}`).toBe(js.code)
      expectSameMap(rs, js)
    }
  }
}

describe('SSR brackets a fixed child on a client placeholder (#4385 D)', () => {
  const ssrH = (src: string, tcc = false) =>
    transformJSX_JS(src, 'test.tsx', { ssr: true, templatizeComponentChildren: tcc }).code
  const ssrT = (src: string, tcc = false) =>
    transformJSX_JS(src, 'test.tsx', { ssr: true, ssrTemplate: true, templatizeComponentChildren: tcc }).code

  test('a mid static conditional: `_slot` on the h() path, baked range on `_ssr`', () => {
    const src = 'const A = () => <span>{flag ? <b>{flag}</b> : null}<i /></span>'
    expect(ssrH(src)).toContain('<span>{_slot(flag ? <b>{flag}</b> : null)}<i /></span>')
    expect(ssrH(src)).toContain('import { _slot } from "@pyreon/core"')
    expect(ssrT(src)).toContain('_ssr(["<span><!--$-->", "<!--/$--><i></i></span>"], _escSole(')
  })
  test('a sole child takes no range (both sides elide it)', () => {
    expect(ssrH('const A = () => <span>{flag ? <b /> : null}</span>')).not.toContain('_slot')
  })
  test('a literal, an accessor and a reactive child keep their own form', () => {
    const out = ssrH('const A = (p) => <span><b />{"lit"}{() => x}{p.y}<i /></span>')
    expect(out).not.toContain('_slot')
    expect(out).toContain('{() => x}{() => p.y}')
  })
  test('a static text mix the client fuses into one node takes no range', () => {
    expect(ssrH('const A = () => <span>a{v}b</span>')).not.toContain('_slot')
  })
  test('an element the client does not template (component child mid-run) takes no range', () => {
    const src = 'const A = () => <span><Comp />{v}<i /></span>'
    expect(ssrH(src, true)).not.toContain('_slot')
  })
  test('JSX inside a placeholder child is walked on the client, so its own placeholders take a range', () => {
    // The hole is preserved and walked: `<b>` is a template of its own on the
    // client, whose `{v}` is a `<!>` placeholder that needs a server range.
    const out = ssrH('const A = () => <span>{flag ? <b><i />{v}<u /></b> : null}<s /></span>')
    expect(out).toContain('<span>{_slot(flag ? <b><i />{_slot(v)}<u /></b> : null)}<s /></span>')
  })
  test('a <For> row the client templates brackets its fixed field', () => {
    const src = 'const A = () => <ul><For each={rows} by={(r) => r.id}>{(r) => <li><b />{r.name}<i /></li>}</For></ul>'
    expect(ssrH(src)).toContain('<li><b />{_slot(r.name)}<i /></li>')
    expect(ssrT(src)).toContain('"<li><b></b><!--$-->" + _h0 + "<!--/$--><i></i></li>"')
  })
  test('a `.map` item the client templates brackets its fixed field', () => {
    const src = 'const A = () => <ul><b />{xs.map((x) => <li><b />{x}<i /></li>)}</ul>'
    expect(ssrH(src)).toContain('{() => (xs.map((x) => <li><b />{_slot(x)}<i /></li>))}')
    // `_ssr` keeps its `.map` fast path, with a `<For>` row's item semantics.
    expect(ssrT(src)).toContain('_ssrChildren(xs.map((x) => {')
    expect(ssrT(src)).toContain('"<li><b></b><!--$-->" + _h0 + "<!--/$--><i></i></li>"')
  })
  test('a `.map` item under an h() parent is a slice on both sides, so it takes no range', () => {
    // A component parent wraps the child as a slice: nothing in it is a template.
    expect(ssrH('const A = () => <List><b />{xs.map((x) => <li><b />{x}<i /></li>)}</List>')).not.toContain('_slot')
  })
  test('an element the client templates only with templatizeComponentChildren', () => {
    // `<p>` absorbs `<Comp />` only with the option; without it `<div>` holds a
    // component and stays on the h() path.
    const src = 'const A = () => <div><b />{v}<p><Comp /></p></div>'
    expect(ssrH(src, false)).not.toContain('_slot')
    expect(ssrH(src, true)).toContain('{_slot(v)}')
  })

  describeNative('native parity in every SSR mode', () => {
    const corpus = [
      'const A = () => <span>{flag ? <b>{flag}</b> : null}<i /></span>',
      'const A = () => <span><i />{v}<i /></span>',
      'const A = () => <span>{v}{w}<i /></span>',
      'const A = () => <span>a{flag ? <b /> : null}b</span>',
      'const A = () => <span><>{v}</></span>',
      'const A = () => <span><b />{(<u>u</u>) as never}</span>',
      'const A = () => <span><b />{v as never}<i /></span>',
      'const A = ({ children }) => <div><h1>t</h1>{children}</div>',
      'const A = () => <span>{flag && <b><i />{v}<u /></b>}<s /></span>',
      'const A = () => <ul><For each={rows} by={(r) => r.id}>{(r) => <li><b />{r.name}<i /></li>}</For></ul>',
      'const A = () => <div><b />{v}<p><Comp /></p></div>',
      'const A = () => <div><Comp />{v}<p /></div>',
      'const A = () => <section><Show when={() => true}><span><b />{v}</span></Show></section>',
      'const A = () => <Show fallback={<div><b />{v}<i /></div>}><p /></Show>',
      'const A = () => <div class={x ? <b /> : "c"}><b />{v}</div>',
      'const A = () => <svg><g />{v}<path /></svg>',
      'const A = () => <ul><b />{xs.map((x) => <li><b />{x}<i /></li>)}</ul>',
      'const A = () => <p>{flag ? <span><b />{v}</span> : null}</p>',
      'const A = () => <p><b />{<span><b />{v}<i /></span>}</p>',
    ]
    for (const src of corpus) test(src, () => compareSsrAllModes(src))
  })
})

// Template cleanup helpers (`_dispose2/3/4/N`). A multi-disposer template
// returns its combined cleanup through a runtime helper instead of an arrow
// built inside the bind function, whose context chained to the component's and
// kept its props and captured locals alive. Both backends must emit the same
// helper, the same argument order and the same import list.
describeNative('native equivalence — template cleanup helpers', () => {
  const SIGS = 'const a = signal(0); const b = signal(0); const c = signal(0); const d = signal(0); const e = signal(0)\n'
  const cases: [number, string, string][] = [
    [2, '<div><b>{a()}</b><i>{b()}</i></div>', 'return _dispose2(__d0, __d1)'],
    [3, '<div><b>{a()}</b><i>{b()}</i><u>{c()}</u></div>', 'return _dispose3(__d0, __d1, __d2)'],
    [4, '<div><b>{a()}</b><i>{b()}</i><u>{c()}</u><s>{d()}</s></div>', 'return _dispose4(__d0, __d1, __d2, __d3)'],
    [
      5,
      '<div><b>{a()}</b><i>{b()}</i><u>{c()}</u><s>{d()}</s><em>{e()}</em></div>',
      'return _disposeN([__d0, __d1, __d2, __d3, __d4])',
    ],
  ]
  for (const [n, jsx, expected] of cases) {
    test(`${n} disposers`, () => {
      const input = `import { signal } from '@pyreon/reactivity'\n${SIGS}export const X = () => ${jsx}`
      compare(input)
      const out = transformJSX_JS(input, 'test.tsx').code
      expect(out).toContain(expected)
      expect(out).not.toMatch(/return \(\) => \{ __d0\(\)/)
      const helper = expected.slice('return '.length, expected.indexOf('('))
      expect(out).toMatch(new RegExp(`import \\{[^}]*\\b${helper}\\b[^}]*\\} from "@pyreon/runtime-dom"`))
    })
  }

  test('two templates in one file import each helper once', () => {
    const input = `import { signal } from '@pyreon/reactivity'\n${SIGS}export const X = () => <div><b>{a()}</b><i>{b()}</i></div>\nexport const Y = () => <p><b>{c()}</b><i>{d()}</i></p>`
    compare(input)
    const out = transformJSX_JS(input, 'test.tsx').code
    expect(out.match(/_dispose2\b/g)?.length).toBe(3)
  })
})

// An awaited / yielded expression is a VALUE evaluated once, where the async or
// generator function runs (#5006): it is never moved into an accessor (`_rp`,
// `() => …`, a `_tpl` bind callback, `_fuse`, `_ssrDeferred`). Every shape in
// every mode must parse, and the backends must agree byte for byte.
describe('JS syntax and optional native parity — await and yield stay values (#5006)', () => {
  const sig = `import { signal } from '@pyreon/reactivity'\nconst s = signal(0)\n`
  const SHAPES: Record<string, string> = {
    'component prop': `const A = async () => <List items={await load()} />`,
    'Show when': `const A = async () => <Show when={await load()}><b>x</b></Show>`,
    'For each': `const A = async () => <For each={await load()} by={(r) => r.id}>{(r) => <li>{r.id}</li>}</For>`,
    'several props, source order': `const A = async (props) => <List a={await f(1)} b={props.x} c={await f(2)}>{await g()}</List>`,
    'ternary beside a signal read': `${sig}const A = async () => <List items={s() ? await load() : 1} />`,
    'template literal': `const A = async (props) => <div class={\`a \${await load(props.id)}\`}>x</div>`,
    'DOM attribute': `const A = async () => <div title={await load()}>x</div>`,
    'DOM text child': `const A = async () => <div>{await load()}</div>`,
    'nested element under a templatable root': `${sig}const A = async () => <div><span>{await load()}</span><p class={s()}>{s()}</p></div>`,
    'fused text': `${sig}const A = async () => <p>a {s()} b {await load()}</p>`,
    'class and style objects': `${sig}const A = async () => <div class={{ a: s(), b: await f() }} style={{ color: await c() }}>x</div>`,
    'spread on a component': `const A = async () => <List {...(await load())} />`,
    'spread on an element': `const A = async () => <div {...(await load())}>x</div>`,
    'component child': `const A = async () => <Comp>{await load()}</Comp>`,
    'render prop holding await': `${sig}const A = async () => <Comp x={s() ? <B y={await f()} /> : null} />`,
    'map over an awaited list': `const A = async () => <ul>{(await load()).map((r) => <li>{r}</li>)}</ul>`,
    'template root key': `const A = async () => <li key={await k()}>x</li>`,
    'nested element key': `const A = async () => <ul><li key={await k()}>x</li></ul>`,
    'module top-level await': `const el = <div title={await load()}>{await load()}</div>`,
    'yield in a generator': `function* G(props) { yield <List items={yield props.x} /> }`,
    'yield in a DOM child': `function* G() { yield <div>{yield 1}</div> }`,
    // Nested functions own their `await`: these keep their wrapping as before.
    'await inside a handler': `const A = async (props) => <button onClick={async () => { await save(props.id) }}>{props.label}</button>`,
    'await inside an async IIFE prop': `const A = async () => <List items={(async () => await load())()} />`,
    'await inside an async render prop': `const A = () => <Comp render={async () => <b>{await f()}</b>} />`,
    'prop-derived const with await is not inlined': `const A = async (props) => { const x = await f(props.id); return <List items={x} title={x} /> }`,
  }
  for (const [name, src] of Object.entries(SHAPES)) {
    test(`${name} — client`, () => compare(src))
    test(`${name} — ssr`, () => compareSsr(src))
    test(`${name} — ssrTemplate`, () => compareSsrTemplate(src))
    test(`${name} — templatizeComponentChildren`, () => compareTplComponents(src))
    test(`${name} — knownSignals`, () => compareWithSignals(src, ['s', 'load']))
  }
})

describe('JS syntax and optional native parity — a sequence expression keeps its parentheses (#5215)', () => {
  const SHAPES: Record<string, string> = {
    attribute: `export const A = () => <div><i data-s={(a, b)} /></div>`,
    'class and style': `export const A = () => <div><i class={(a, b)} style={(a, b)} /></div>`,
    'text child': `export const A = () => <div><i>{(a, b)}</i></div>`,
    'reactive attribute': `const s = signal(0)\nexport const A = () => <div><i title={(log(), s())} /></div>`,
    'component prop and child': `const s = signal(0)\nexport const A = (props) => <Comp x={(a, s())} y={(a, props.y)}>{(a, s())}</Comp>`,
  }
  for (const [name, src] of Object.entries(SHAPES)) {
    test(`${name} — client`, () => compare(src))
    test(`${name} — ssr`, () => compareSsr(src))
    test(`${name} — ssrTemplate`, () => compareSsrTemplate(src))
    test(`${name} — templatizeComponentChildren`, () => compareTplComponents(src))
  }

  test('no sink receives the operands as separate arguments', () => {
    const { code } = transformJSX_JS(SHAPES.attribute!, 'test.tsx')
    expect(code).toContain('(__e0, "data-s", (a, b))')
    expect(code).not.toMatch(/"data-s", a, b/)
    const tpl = transformJSX_JS(SHAPES.attribute!, 'test.tsx', { ssr: true, ssrTemplate: true }).code
    expect(tpl).toContain('(a, b)')
    expect(tpl).not.toMatch(/"data-s", a, b/)
  })
})

describe('JS syntax and optional native parity — a file-local String is not the pure coercion (#5217)', () => {
  const local = `const String = (x) => () => x\nexport const C = () => <div><i title={String(y)} /></div>`
  const global = `export const C = () => <div><i title={String(y)} /></div>`

  test('both backends agree', () => {
    compare(local)
    compare(global)
    compareSsr(local)
    compareSsrTemplate(local)
  })

  test('a rebound String is bound live; the global one is set once', () => {
    expect(transformJSX_JS(local, 'test.tsx').code).toContain('renderEffect(() => { _setAttr(__e0, "title", String(y)) })')
    expect(transformJSX_JS(global, 'test.tsx').code).toMatch(/^\s*_setAttr\(__e0, "title", String\(y\)\);?$/m)
  })
})

describe('JS syntax and optional native parity — a rebound PURE_CALLS root is not the pure static call (#5244)', () => {
  const REBOUND: Record<string, string> = {
    'local parseInt': `const parseInt = (s) => () => s.length\nexport const D = () => <div><i title={parseInt('abc')} /></div>`,
    'local Math object': `const Math = { max: (a, b) => () => a + b }\nexport const D = () => <div><i title={Math.max(1, 2)} /></div>`,
    'imported JSON': `import JSON from './json'\nexport const D = () => <div><i title={JSON.stringify(1)} /></div>`,
    'function declaration': `function parseFloat(s) { return () => s }\nexport const D = () => <div><i title={parseFloat('1')} /></div>`,
    'class declaration': `class Date { static now() { return () => 1 } }\nexport const D = () => <div><i title={Date.now()} /></div>`,
    parameter: `export const D = (isNaN) => <div><i title={isNaN(1)} /></div>`,
    'rest parameter': `export const D = (...Array) => <div><i title={Array.of(1)} /></div>`,
    'component prop': `const parseInt = (s) => () => s.length\nexport const D = () => <Comp x={parseInt('abc')} />`,
    'optional call': `export const D = () => <div><i title={Math?.max(1, 2)} /></div>`,
  }
  const GLOBAL: Record<string, string> = {
    'global parseInt': `export const D = () => <div><i title={parseInt('42')} /></div>`,
    'global Math with member reads': `const m = Math.PI\nexport const D = () => <div><i title={Math.max(1, 2)} data-m={m} /></div>`,
    'global JSON beside a member named JSON': `const o = { x: a.JSON }\nexport const D = () => <div><i title={JSON.stringify(1)} /></div>`,
    'global String and Number beside their member reads (SSR)': `const c = String.fromCharCode(65)\nconst ok = Number.isFinite(n)\nexport const D = () => <div><i title={String(x)} data-n={Number(y)} data-c={c} data-ok={ok} /></div>`,
  }
  for (const [name, src] of Object.entries({ ...REBOUND, ...GLOBAL })) {
    test(`${name} — client`, () => compare(src))
    test(`${name} — ssr`, () => compareSsr(src))
    test(`${name} — ssrTemplate`, () => compareSsrTemplate(src))
    test(`${name} — templatizeComponentChildren`, () => compareTplComponents(src))
  }

  test('a rebound root is bound live; the global one is set once', () => {
    expect(transformJSX_JS(REBOUND['local parseInt']!, 'test.tsx').code).toContain(
      `renderEffect(() => { _setAttr(__e0, "title", parseInt('abc')) })`,
    )
    expect(transformJSX_JS(REBOUND['local Math object']!, 'test.tsx').code).toContain(
      'renderEffect(() => { _setAttr(__e0, "title", Math.max(1, 2)) })',
    )
    expect(transformJSX_JS(GLOBAL['global parseInt']!, 'test.tsx').code).toMatch(
      /^\s*_setAttr\(__e0, "title", parseInt\('42'\)\);?$/m,
    )
    expect(transformJSX_JS(GLOBAL['global Math with member reads']!, 'test.tsx').code).toMatch(
      /^\s*_setAttr\(__e0, "title", Math\.max\(1, 2\)\);?$/m,
    )
  })
})

describe('#5244 review: JS whitespace and comments in the global scan agree across backends', () => {
  // JS `\s` (what the tokenizer treats as whitespace) between a callee and `(`
  // or `.`, or inside a member chain; the Rust scan must use the same set.
  const SPACES: Record<string, string> = {
    NBSP: '\u00A0',
    VT: '\v',
    FF: '\f',
    BOM: '\uFEFF',
    LS: '\u2028',
    PS: '\u2029',
  }
  const WS: Record<string, string> = {}
  for (const [label, ws] of Object.entries(SPACES)) {
    WS[`${label} between callee and (`] = `export const D = () => <div><i title={parseInt${ws}('42')} /></div>`
    WS[`${label} between callee and .`] = `export const D = () => <div><i title={Math${ws}.max(1, 2)} /></div>`
    WS[`${label} inside a member chain`] = `export const D = () => <div><i title={Math.${ws}max${ws}(1, 2)} /></div>`
  }
  // A comment between the keyword and the name is still a declaration.
  const COMMENTED: Record<string, string> = {
    'function /* c */ name': `function /* c */ parseInt(s) { return () => s }\nexport const D = () => <div><i title={parseInt('abc')} /></div>`,
    'function // c (newline) name': `function // c\nparseInt(s) { return () => s }\nexport const D = () => <div><i title={parseInt('abc')} /></div>`,
    'function* /* c */ name': `function* /* c */ parseInt(s) { yield s }\nexport const D = () => <div><i title={parseInt('abc')} /></div>`,
    'function /* a */ * /* b */ name': `function /* a */ * /* b */ parseInt(s) { yield s }\nexport const D = () => <div><i title={parseInt('abc')} /></div>`,
    'class /* c */ name': `class /* c */ Math { static max() { return () => 1 } }\nexport const D = () => <div><i title={Math.max(1, 2)} /></div>`,
    'import /* c */ name from': `import /* c */ Math from './m'\nexport const D = () => <div><i title={Math.max(1, 2)} /></div>`,
    'const /* c */ name =': `const /* c */ Math = { max: () => () => 1 }\nexport const D = () => <div><i title={Math.max(1, 2)} /></div>`,
  }
  // A comment is one unit: backtracking must not split it and find the name
  // inside (the scan also reads strings, so this source has no declaration).
  const NOT_DECLARED: Record<string, string> = {
    'block comment not split': `const s = 'function /* x */ y */ parseInt(1)'\nexport const D = () => <div><i title={parseInt('42')} data-s={s} /></div>`,
    'line comment not split': `const s = 'function // parseInt(1)'\nexport const D = () => <div><i title={parseInt('42')} data-s={s} /></div>`,
  }
  // Long gaps (the inputs that were quadratic in the JS regex): both backends
  // must reach the same verdict. Linearity itself is locked by counting in
  // global-scan-linear.test.ts.
  const LONG: Record<string, string> = {
    '20,000 spaces before a declared name': `function${' '.repeat(20_000)}parseInt(s) { return () => s }\nexport const D = () => <div><i title={parseInt('abc')} /></div>`,
    '40,000 empty comments before a declared name': `function ${'/**/'.repeat(40_000)}parseInt(s) { return () => s }\nexport const D = () => <div><i title={parseInt('abc')} /></div>`,
    '16,000 unclosed function comments in a template': `const t = \`${'function /*'.repeat(16_000)}\`\nexport const D = () => <div><i title={parseInt('42')} data-t={t} /></div>`,
  }
  for (const [name, src] of Object.entries({ ...WS, ...COMMENTED, ...NOT_DECLARED, ...LONG })) {
    test(`${name} — client`, () => compare(src))
    test(`${name} — ssr`, () => compareSsr(src))
    test(`${name} — ssrTemplate`, () => compareSsrTemplate(src))
    test(`${name} — templatizeComponentChildren`, () => compareTplComponents(src))
  }

  test('JS whitespace keeps the global call static; a commented declaration binds live', () => {
    for (const [label, ws] of Object.entries(SPACES)) {
      const code = transformJSX_JS(WS[`${label} between callee and (`]!, 'test.tsx').code
      expect(code, label).not.toContain('renderEffect')
      expect(code, label).toContain(`_setAttr(__e0, "title", parseInt${ws}('42'))`)
    }
    for (const [name, src] of Object.entries(COMMENTED)) {
      expect(transformJSX_JS(src, 'test.tsx').code, name).toContain('renderEffect(() => { _setAttr(__e0, "title", ')
    }
    for (const [name, src] of Object.entries(NOT_DECLARED)) {
      expect(transformJSX_JS(src, 'test.tsx').code, name).toMatch(/^\s*_setAttr\(__e0, "title", parseInt\('42'\)\);?$/m)
    }
  })
})

describe('JS syntax and optional native parity — a plain value next to a live one in the text of a late element (#5500)', () => {
  const late = (jsx: string) => `const x = signal(1)\nexport const A = (p) => { let n = 5; const o = { n }; const el = ${jsx}; n = 6; return <div>{el}</div> }`
  const SOURCES: Record<string, string> = {
    'one plain part': late('<p>{n} {x()}</p>'),
    'two plain parts and an attribute': late('<p title={n}>{n}-{o.n} {x()}</p>'),
    'the live part first': late('<p>{x()} of {n}</p>'),
    'a type layer': late('<p>{n as number} {x()!}</p>'),
    'one expression that mixes both': late('<p>{`${n} ${x()}`} {n}</p>'),
    'a value that never changes': 'const x = signal(1)\nexport const A = () => { const n = 5; const el = <p>{n} {x()}</p>; return <div>{el}</div> }',
    'an element without a template': late('<p {...p.rest} a:b="c">{n} {x()} {o.n}</p>'),
    'a child of an element without a template': late('<p {...p.rest} a:b="c"><i>{n} {x()}</i></p>'),
    'an object as the only value': late('<Card style={n}><p style={{ order: n }}>a</p></Card>'),
    'a value that content guards': 'const x = signal(1)\nexport const A = (p) => { const u = load(); return <Show when={() => !!u}><p title={u.name}>{u.name} {x()}</p></Show> }',
    'a keyed row': 'const x = signal(1)\nexport const A = () => { let n = 0; return <ul>{[1].map((k) => { n++; return <li key={k}>{n}. {x()}</li> })}</ul> }',
    'a child of a component': late('<Card><p>{n} {x()}</p><b>{n}</b></Card>'),
    'a root and a <For> row': 'const x = signal(1)\nexport const A = (p) => { let n = 0; return <ul title={n}>{n} {x()}</ul> }\nexport const B = (p) => <For each={p.rows} by={(r) => r.id}>{(r) => <li>{r.t} {x()}</li>}</For>',
  }
  for (const [name, src] of Object.entries(SOURCES)) {
    test(`${name} — client`, () => compare(src))
    test(`${name} — ssr`, () => compareSsr(src))
    test(`${name} — ssrTemplate`, () => compareSsrTemplate(src))
    test(`${name} — templatizeComponentChildren`, () => compareTplComponents(src))
  }

  test('the binding of a component root and of a <For> row reads the plain part itself', () => {
    const code = transformJSX_JS(SOURCES['a root and a <For> row']!, 'test.tsx').code
    expect(code).toContain('_fuse(n, " ", x())')
    expect(code).toContain('_fuse(r.t, " ", x())')
    expect(code).not.toContain('__v0')
  })
})

describe('JS syntax and optional native parity — what the walks look into', () => {
  const SOURCES: Record<string, string> = {
'a signal that a parameter property assigns': "import { signal } from '@pyreon/reactivity'\nconst A = () => { let s = signal(1); class Row { constructor(public a = (s = signal(2), 1)) {} } const el = <li>{s()}</li>; return <ul>{el}</ul> }",
    'an element in a parameter property': 'const A = () => { const el = <li>{format(1)}</li>; class Row { constructor(public cell = <ul title={format(2)}>{el}</ul>) {} } return new Row().cell }',
    'a value in brackets': "const A = () => <Card>{<b title={('t')}>x</b>}</Card>",
    'a value with a type': "const A = () => <Card>{<b title={'t' as string}>x</b>}{<img alt={('t')!} />}</Card>",
    'a text with a type': 'const A = () => <Card>{<b>{1 as number}</b>}</Card>',
  }
  for (const [name, src] of Object.entries(SOURCES)) {
    test(`${name} — client`, () => compare(src))
    test(`${name} — ssrTemplate`, () => compareSsrTemplate(src))
    test(`${name} — templatizeComponentChildren`, () => compareTplComponents(src))
  }
})
