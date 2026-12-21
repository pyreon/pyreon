import { transformJSX_JS } from '../jsx'
import { analyzeReactivity, formatReactivityLens } from '../reactivity-lens'
import type { ReactivityFinding } from '../reactivity-lens'

/**
 * Reactivity Lens — unit + drift gate.
 *
 * The load-bearing correctness contract: a lens span is a FAITHFUL RECORD of
 * a codegen decision, never an approximation. Two invariants are gated here:
 *
 *  1. **Additive** — collecting the lens does NOT change emitted `code`
 *     (kill-criterion a). Bisect: if a future edit makes lens collection
 *     mutate codegen, `additive` fails.
 *  2. **Drift** — every positive `reactive*` span's OUTPUT carries the
 *     matching codegen token (`_bind`/`_bindText`/`_rp`), and every
 *     `static-text` span's text is NOT reactively bound (kill-criterion b).
 *     Bisect: reverting the `lens(...)` call at any instrumented site drops
 *     the corresponding span and the matching `expect(kinds).toContain(...)`
 *     fails — documented per-fixture below.
 */

function kindsAt(code: string): string[] {
  return analyzeReactivity(code).findings.map((f) => f.kind)
}
function find(code: string, kind: string): ReactivityFinding[] {
  return analyzeReactivity(code).findings.filter((f) => f.kind === kind)
}
function sliceFinding(code: string, f: ReactivityFinding): string {
  // Re-derive the byte slice from line/col for a human-readable assertion.
  const lines = code.split('\n')
  const line = lines[f.line - 1] ?? ''
  return f.endLine === f.line
    ? line.slice(f.column, f.endColumn)
    : line.slice(f.column)
}

describe('reactivity-lens — additive contract (kill-criterion a)', () => {
  const FIXTURES = [
    `function C(){ return <div>{count()}</div> }`,
    `function C(p){ return <span>{p.label}</span> }`,
    `function C(){ return <Box title={n()} /> }`,
    `function C(){ return <div class="static">hi</div> }`,
    `function C(){ return <a class={() => cls()}>x</a> }`,
    `const x = 1; function C(){ const {a}=props; return <i>{a}</i> }`,
  ]

  it('lens collection NEVER changes emitted code (byte-identical)', () => {
    for (const src of FIXTURES) {
      const off = transformJSX_JS(src, 'f.tsx').code
      const on = transformJSX_JS(src, 'f.tsx', { reactivityLens: true }).code
      expect(on).toBe(off)
    }
  })

  it('lens field is absent unless opted in', () => {
    const r = transformJSX_JS(FIXTURES[0]!, 'f.tsx')
    expect(r.reactivityLens).toBeUndefined()
    const r2 = transformJSX_JS(FIXTURES[0]!, 'f.tsx', { reactivityLens: true })
    expect(Array.isArray(r2.reactivityLens)).toBe(true)
  })
})

describe('reactivity-lens — drift gate (positive claim = codegen record)', () => {
  it('reactive text: {count()} → reactive span + _bind in output', () => {
    const src = `function C(){ return <div>{count()}</div> }`
    const reactive = find(src, 'reactive')
    expect(reactive.length).toBe(1)
    expect(sliceFinding(src, reactive[0]!)).toBe('count()')
    // Drift proof: the codegen actually emitted a reactive binding.
    const out = transformJSX_JS(src, 'f.tsx').code
    expect(out).toMatch(/_bind(Text|Direct)?\(/)
    expect(kindsAt(src)).not.toContain('static-text')
  })

  it('static text: {p.x}-free plain identifier → static-text, NOT reactive', () => {
    const src = `function C(){ const label = "hi"; return <div>{label}</div> }`
    const k = kindsAt(src)
    expect(k).toContain('static-text')
    expect(k).not.toContain('reactive')
    const st = find(src, 'static-text')[0]!
    expect(sliceFinding(src, st)).toBe('label')
    // Drift proof: codegen baked it (no reactive binding helper for this).
    const out = transformJSX_JS(src, 'f.tsx').code
    expect(out).not.toMatch(/_bind\(\(\) => \{ \w+\.data = label \}/)
  })

  it('reactive prop: <Box title={n()} /> → reactive-prop + _rp in output', () => {
    const src = `function C(){ return <Box title={n()} /> }`
    const rp = find(src, 'reactive-prop')
    expect(rp.length).toBe(1)
    expect(sliceFinding(src, rp[0]!)).toBe('n()')
    expect(transformJSX_JS(src, 'f.tsx').code).toContain('_rp(() =>')
  })

  it('hoisted static: static JSX in a non-template position → hoisted-static + module preamble', () => {
    // A top-level returned static element becomes a `_tpl()` clone (template
    // path) — that's not a hoist, and the lens correctly stays silent (no
    // span = "not asserted"). maybeHoist only fires for static JSX in an
    // expression slot of a non-DOM (component) parent; that's the faithful
    // trigger and what the lens records.
    const src = `function C(){ return <Comp>{<b class="x">hi</b>}</Comp> }`
    const hs = find(src, 'hoisted-static')
    expect(hs.length).toBeGreaterThanOrEqual(1)
    expect(transformJSX_JS(src, 'f.tsx').code).toMatch(/const _\$h\d+ =/)
  })

  it('reactive attr: class={() => cls()} → reactive-attr', () => {
    const src = `function C(){ return <span class={() => cls()}>x</span> }`
    const ra = find(src, 'reactive-attr')
    expect(ra.length).toBe(1)
    expect(ra[0]!.detail).toContain('class')
  })
})

describe('reactivity-lens — footgun merge (existing detectPyreonPatterns)', () => {
  it('param-destructured props surface a footgun finding with the detector code', () => {
    // detectPyreonPatterns catches the PARAMETER-destructure shape
    // `({ name })` (code `props-destructured`). The lens merges those
    // footguns faithfully alongside its structural codegen kinds.
    const src = `function C({ name }){ return <div>{name}</div> }`
    const fg = find(src, 'footgun')
    expect(fg.length).toBeGreaterThanOrEqual(1)
    expect(fg.some((f) => f.code === 'props-destructured')).toBe(true)
  })

  it('body-scope `const {x} = props` surfaces props-destructured-body via the merge', () => {
    // The body-scope shape was once the static layer's "doc-only cliff",
    // but `props-destructured-body` shipped (#618) as a reliable
    // TS-compiler-API detector (PascalCase JSX component + bare `= props`
    // first-param + top-of-body destructure, no descent into nested fns).
    // Because `analyzeReactivity` merges `detectPyreonPatterns`, the lens
    // surfaces it too — this locks that merge so the editor's body-scope
    // footgun can't silently regress.
    const src = `function Card(props){ const { title } = props; return <div>{title}</div> }`
    const fg = find(src, 'footgun')
    expect(fg.some((f) => f.code === 'props-destructured-body')).toBe(true)
  })

  it("a detector footgun carries the detector's suggested rewrite as `fix`", () => {
    // Atlas's Lens panel prints it under the verdict ("Fix: …"); without it a
    // reader is told WHAT is wrong but has to go find what to write instead.
    const src = `function C(){ return <For each={items()} key={(i) => i.id}>{(i) => <li>{i}</li>}</For> }`
    const fg = find(src, 'footgun').find((f) => f.code === 'for-with-key')
    expect(fg?.fix).toBe('by={(i) => i.id}')
    // Structural findings carry none.
    expect(find(src, 'reactive').every((f) => f.fix === undefined)).toBe(true)
  })

  it('findings are sorted by (line, column)', () => {
    const src = [
      `function C(props){`,
      `  const { a } = props`,
      `  return <div>{count()}</div>`,
      `}`,
    ].join('\n')
    const { findings } = analyzeReactivity(src)
    for (let i = 1; i < findings.length; i++) {
      const prev = findings[i - 1]!
      const cur = findings[i]!
      expect(
        prev.line < cur.line ||
          (prev.line === cur.line && prev.column <= cur.column),
      ).toBe(true)
    }
  })
})

describe('reactivity-lens — zero false "live" on idiomatic code (kill-criterion b)', () => {
  it('purely static component yields no reactive* findings', () => {
    const src = `function Card(){ return <div class="card"><h2>Title</h2><p>Body</p></div> }`
    const k = kindsAt(src)
    expect(k).not.toContain('reactive')
    expect(k).not.toContain('reactive-prop')
    expect(k).not.toContain('reactive-attr')
  })

  it('parse failure → empty, never throws', () => {
    const r = analyzeReactivity(`function C( { return <div`)
    expect(Array.isArray(r.findings)).toBe(true)
  })
})

describe('reactivity-lens — formatter', () => {
  it('renders annotated source with kind badges', () => {
    const src = `function C(){ return <div>{count()}</div> }`
    const out = formatReactivityLens(src, analyzeReactivity(src))
    expect(out).toContain('live')
    expect(out).toContain('1 |')
  })

  it('names each finding once (#4307: it printed "◆ live — live — …")', () => {
    const src = [
      `function C() {`,
      `  return <div><a class={() => cls()}>x</a>{count()} <b>{x}</b>`,
      `    <Comp value={count()}>{<b class="x">hi</b>}</Comp></div>`,
      `}`,
    ].join('\n')
    const result = analyzeReactivity(src)
    const kinds = new Set(result.findings.map((f) => f.kind))
    // The snippet must exercise every structural kind the badge map covers.
    expect([...kinds].sort()).toEqual(['hoisted-static', 'reactive', 'reactive-attr', 'reactive-prop', 'static-text'])
    // The contract the glyph-only badge relies on: a structural detail names its kind.
    for (const f of result.findings) {
      expect(f.detail).toMatch(/^(live|live prop|live attribute|baked once into the DOM|static) — /)
    }

    // Each note is the glyph and the detail, nothing restating it in between.
    const notes = formatReactivityLens(src, result)
      .split('\n')
      .filter((l) => l.trimStart().startsWith('^'))
      .map((l) => l.trim())
    const expected = result.findings.map((f) => `^ ${f.kind.startsWith('reactive') ? '◆' : '○'} ${f.detail}`)
    expect(notes.sort()).toEqual(expected.sort())
    expect(notes.join('\n')).not.toMatch(/live — live|live prop — live prop|baked once — baked once|static — static/)
  })
})

describe('Plain-Mode files', () => {
  it('surfaces plain pre-pass warnings as footgun findings with code plain-mode', () => {
    const src = `'use plain'
import { state } from '@pyreon/core/plain'
let cfg = state.raw({ a: 1 })
export const f = () => { cfg.a = 5 }
`
    const { findings } = analyzeReactivity(src, 'plain-lens.tsx')
    const plain = findings.filter((f) => f.code === 'plain-mode')
    expect(plain.length).toBeGreaterThan(0)
    expect(plain[0]!.kind).toBe('footgun')
    expect(plain[0]!.detail).toContain('does not notify')
    expect(plain[0]!.line).toBe(4)
  })

  it('a clean plain file produces structural spans and NO plain findings', () => {
    const src = `'use plain'
import { state } from '@pyreon/core/plain'
let count = state(0)
export const App = () => <button onClick={() => { count = count + 1 }}>{count}</button>
`
    const { findings } = analyzeReactivity(src, 'plain-clean.tsx')
    expect(findings.filter((f) => f.code === 'plain-mode')).toHaveLength(0)
    expect(findings.some((f) => f.kind !== 'footgun')).toBe(true)
  })
})
