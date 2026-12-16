/**
 * The props rewrite (`{ a }` → `props.a` at every read) keeps the language's
 * values, checked by EXECUTING the output (both backends) against the same
 * source with the state as a plain `let`.
 *
 * A destructured prop is replaced by `props.<key>` only where that is safe;
 * otherwise the pattern is kept as written (its props are read once, not
 * live) with a warning. Four shapes were not safe, and the rewrite broke them:
 *
 * - the body re-declares the prop with `var` (that `var` starts with the
 *   prop's value): `{ a } … var a = String(a)` read `undefined`;
 * - the prop is written (`a = 2`, `(a as any) = 2`, `a++`, a for-of head):
 *   the output wrote a binding the rewrite removed (a written rest wrote the
 *   emitted `const`);
 * - a default reads a name bound differently where the prop is read
 *   (`{ a = count } … var count = 1`): the default is pasted at each read
 *   site and resolved there;
 * - a prop is read in an enum initializer, which the pre-pass does not walk:
 *   the output read the removed local.
 *
 * A component without such a collision compiles exactly as before.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { transformPlain } from '../plain'

type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string } | null

let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativePlain =
    (createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run: the JS pre-pass is still executed.
}

/** A minimal runtime for the output: a signal is a getter with `.set` / `.peek`; `splitProps` drops keys. */
const RUNTIME = `
const signal = (v) => { const s = () => v; s.set = (n) => { v = n }; s.peek = () => v; return s };
const __plainSplitProps = (p, keys) => { const r = { ...p }; for (const k of keys) delete r[k]; return [null, r] };
`

/** Strip types, imports and `export`, then run; the program writes its result to `__o.v`. */
function execute(code: string): unknown {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  const body = js.replace(/^import .*$/gm, '').replace(/^export /gm, '')
  const o: { v?: unknown } = {}
  try {
    new Function('__o', `'use strict';\n${RUNTIME}\n${body}`)(o)
  } catch (e) {
    return `threw: ${(e as Error).message}`
  }

  return o.v
}

const plain = (n: number, body: string): string =>
  `'use plain'\nimport { state } from '@pyreon/core/plain'\nlet count = state(${n});\n${body}`

const reference = (n: number, body: string): string => `let count = ${n};\n${body}`

const SHAPES: Array<[string, number, string]> = [
  // the reviewer's shapes
  ['var re-declares a prop, read through it', 0, `function Comp({ a, b }) { var a = String(a).toUpperCase(); return a + b }\n__o.v = Comp({ a: 'x', b: 'y' })`],
  ['var re-declares a prop with a fallback', 0, `function Comp({ a }) { var a = a ?? 'x'; return a }\n__o.v = Comp({ a: 'given' })`],
  ['var in a branch not taken', 0, `function Comp({ a }) { if (count > 0) { var a = 'branch' } return a }\n__o.v = Comp({ a: 'given' })`],
  ['var in a branch taken', 5, `function Comp({ a }) { if (count > 0) { var a = 'branch' } return a }\n__o.v = Comp({ a: 'given' })`],
  ['var with no initializer', 0, `function Comp({ a }) { var a; return a }\n__o.v = Comp({ a: 'given' })`],
  ['default reads state, body var of that name', 5, `function Comp({ a = count }) { var count = 1; return a }\n__o.v = Comp({})`],
  ['default reads state, body let of that name', 5, `function Comp({ a = count }) { let count = 1; return a }\n__o.v = Comp({})`],
  ['default reads state, body function of that name', 5, `function Comp({ a = count }) { function count() { return 2 } return a }\n__o.v = Comp({})`],
  ['default reads state, nested block let of that name', 5, `function Comp({ a = count }) { let r; { const count = 1; r = a } return r }\n__o.v = Comp({})`],
  ['default reads state, closure param of that name', 5, `function Comp({ a = count }) { const f = (count) => a; return f(9) }\n__o.v = Comp({})`],
  ['wrapped write to a prop', 0, `function Comp({ a }) { (a as any) = 2; return a }\n__o.v = Comp({ a: 1 })`],
  ['wrapped update of a prop', 0, `function Comp({ a }) { (a!)++; return a }\n__o.v = Comp({ a: 1 })`],
  ['bare write to a prop', 0, `function Comp({ a }) { a = 2; return a }\n__o.v = Comp({ a: 1 })`],
  ['destructuring write to a prop', 0, `function Comp({ a }) { [a] = [3]; return a }\n__o.v = Comp({ a: 1 })`],
  ['for-of head writes a prop', 0, `function Comp({ a }) { for (a of [4, 5]) {} return a }\n__o.v = Comp({ a: 1 })`],
  ['closure writes a prop', 0, `function Comp({ a }) { const set = () => { a = 7 }; set(); return a }\n__o.v = Comp({ a: 1 })`],
  ['body form, written', 0, `function Comp(props) { let { a } = props; a = 6; return a }\n__o.v = Comp({ a: 1 })`],
  ['kept pattern keeps the rest', 0, `function Comp({ a, ...rest }) { var a; return [a, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  ['a prop read in a local enum initializer', 0, `function Comp({ a }) { enum E { A = a } return E.A }\n__o.v = Comp({ a: 3 })`],
  ['the rest is written', 0, `function Comp({ a, ...rest }) { rest = { b: 9 }; return [a, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  ['the rest is written by destructuring', 0, `function Comp({ a, ...rest }) { [rest] = [{ b: 8 }]; return [a, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  // a default pasted where its free names mean something else (second review, T1 / T2)
  ['default chain reads state, callback param of that name', 3, `function Comp({ a = count, b = a }) { return [1].map((count) => b) }\n__o.v = Comp({})`],
  ['default chain reads state, body var of that name', 3, `function Comp({ a = count, b = a }) { var count = 5; return b }\n__o.v = Comp({})`],
  ['a prop read where a closure binds props', 0, `function Comp({ a }) { const f = (props) => a; return f({ a: 'inner' }) }\n__o.v = Comp({ a: 'outer' })`],
  ['a defaulted prop read where a closure binds props', 0, `function Comp({ a = 'd' }) { const f = (props) => a; return f({ a: 'inner' }) }\n__o.v = Comp({})`],
  // enums: members (of merged declarations too) are in scope in the initializers (third review)
  ['an enum member named like a prop', 0, `function Comp({ A }) { enum E { A = 1, B = A } return [A, E.B] }\n__o.v = Comp({ A: 'given' })`],
  ['a merged enum member named like a prop', 0, `function Comp({ A }) { enum E { A = 1 } enum E { B = A } return [A, E.B] }\n__o.v = Comp({ A: 'given' })`],
  ['another enum\'s member named like a prop', 0, `function Comp({ A }) { enum F { A = 1 } enum E { B = A } return [A, E.B] }\n__o.v = Comp({ A: 7 })`],
  // controls: no collision, rewritten to props reads as before
  ['plain props', 0, `function Comp({ a, b = 'd' }) { return a + b }\n__o.v = Comp({ a: 'x' })`],
  ['default reads state', 5, `function Comp({ a = count }) { return a }\n__o.v = Comp({})`],
  ['default reads another prop', 0, `function Comp({ a, b = a }) { return b }\n__o.v = Comp({ a: 'x' })`],
  ['body function of the prop name', 0, `function Comp({ a }) { function a() { return 'fn' } return a() }\n__o.v = Comp({ a: 'given' })`],
  // state writes through wrappers (#5149)
  ['wrapped state writes', 1, `(count as any) = 2; count! += 3; (count satisfies number)++; [(count as any)] = [count * 2]\n__o.v = count`],
]

describe('Plain Mode props — the output computes what the source does', () => {
  for (const [label, n, body] of SHAPES) {
    it(label, () => {
      const expected = execute(reference(n, body))
      expect(String(expected)).not.toMatch(/^threw/)
      const js = transformPlain(plain(n, body), 'c.tsx')
      if (!js) throw new Error('[test] not a Plain Mode module')
      expect(execute(js.code)).toEqual(expected)
      if (nativePlain) {
        const rs = nativePlain(plain(n, body), 'c.tsx', null)
        expect(rs?.code).toBe(js.code)
        expect(execute(rs!.code)).toEqual(expected)
      }
    })
  }

  // The names that matter are the free names of the default AS PASTED: a prop
  // a default reads contributes \`props\` and its own default's names, not its
  // local name. These stay live (second review, A1 / A16 — live on main).
  const LIVE: Array<[string, string, string]> = [
    [
      'A1: a default reads another prop, a callback param reuses that prop name',
      `export function C({ a, b = a }) { return <ul>{[1, 2].map((a) => <li>{b}{a}</li>)}</ul> }`,
      '<li>{(props.b ?? (props.a))}{a}</li>',
    ],
    [
      'A16: a default reads another prop, read in a block that declares that name',
      `export function C({ a, b = a }) { if (b) { const a = 1; return <p>{b}{a}</p> } return <p>{b}</p> }`,
      '<p>{(props.b ?? (props.a))}{a}</p>',
    ],
    [
      'an enum initializer names a function like the prop, but does not read the prop',
      `export function C({ a }) { enum E { A = String(function a() { return 1 }).length } return <p>{a}{E.A}</p> }`,
      '<p>{props.a}{E.A}</p>',
    ],
    [
      'an enum member named like the prop (third review, E12)',
      `export function C({ A }) { enum E { A = 1, B = A } return <p>{A}{E.B}</p> }`,
      '<p>{props.A}{E.B}</p>',
    ],
    [
      'a member of an earlier declaration of the same enum',
      `export function C({ A }) { enum E { A = 1 } enum E { B = A } return <p>{A}{E.B}</p> }`,
      '<p>{props.A}{E.B}</p>',
    ],
    [
      'a chain of defaults reads state through another prop',
      `export function C({ a = count, b = a }) { return <p>{b}</p> }`,
      '<p>{(props.b ?? ((props.a ?? (count()))))}</p>',
    ],
  ]
  for (const [label, body, live] of LIVE) {
    it(`stays live — ${label}`, () => {
      const js = transformPlain(plain(0, body), 'c.tsx')!
      expect(js.code).toContain(live)
      expect(js.warnings).toEqual([])
      if (nativePlain) expect(nativePlain(plain(0, body), 'c.tsx', null)?.code).toBe(js.code)
    })
  }

  it('T1 / T2 in JSX: a chain whose state name is re-bound at the read site is kept, naming that binding', () => {
    for (const body of [
      `export function C({ a = count, b = a }) { return <ul>{[1].map((count) => <li>{b}</li>)}</ul> }`,
      `export function C({ a = count, b = a }) { var count = 5; return <p>{b}</p> }`,
    ]) {
      const js = transformPlain(plain(0, body), 'c.tsx')!
      expect(js.code).toContain('export function C({ a = count(), b = a })')
      expect(js.warnings.map((w) => w.message)).toEqual([
        '[plain] the default of `b` reads `count` through `a`, but where `b` is read another `count` is in scope — the props destructuring is kept as written, so these props are read ONCE, not live. Rename that inner `count`.',
      ])
      if (nativePlain) expect(nativePlain(plain(0, body), 'c.tsx', null)?.code).toBe(js.code)
    }
  })

  it('a long chain and a cycle of defaults compile in linear time', () => {
    const n = 400
    const chain = Array.from({ length: n }, (_, i) => (i === 0 ? 'a0 = count' : `a${i} = a${i - 1}`)).join(', ')
    const body = `export function C({ ${chain} }) { return <p>{a${n - 1}}</p> }`
    const t0 = performance.now()
    const js = transformPlain(plain(0, body), 'c.tsx')!
    expect(performance.now() - t0).toBeLessThan(2000)
    expect(js.warnings).toEqual([])
    if (nativePlain) expect(nativePlain(plain(0, body), 'c.tsx', null)?.code).toBe(js.code)
    const cycle = transformPlain(plain(0, `export function C({ a = b, b = a }) { return <p>{a}{b}</p> }`), 'c.tsx')
    expect(cycle).not.toBeNull()
  })

  it('the enum probe leaves no trace: state, derived, effect and store inside an initializer add no import', () => {
    for (const inner of [
      'let z = state(1); return 1',
      'const d = derived(1); return 1',
      'effect(() => 1); return 1',
      'let z = state({ q: 1 }); z.q = 2; return 1',
    ]) {
      const src = `'use plain'\nimport { state, derived, effect } from '@pyreon/core/plain'\nexport function C({ a }) { enum E { X = (() => { ${inner} })() } return <p>{a}</p> }`
      const js = transformPlain(src, 'c.tsx')!
      expect(js.code).not.toContain('@pyreon/reactivity')
      expect(js.code).toContain('<p>{props.a}</p>')
      if (nativePlain) expect(nativePlain(src, 'c.tsx', null)?.code).toBe(js.code)
    }
  })

  it('advice to read props.<key> says it skips a default', () => {
    const r = transformPlain(plain(0, `export function Comp({ a = 1 }) { a = 2; return a }`), 'c.tsx')!
    expect(r.warnings[0]!.message).toContain('or read `props.a` directly (that skips its default value).')
  })

  it('a written prop advises copying it; a written rest too', () => {
    const prop = transformPlain(plain(0, `export function Comp({ a }) { a = 2; return a }`), 'c.tsx')!
    expect(prop.warnings[0]!.message).toBe(
      '[plain] `a` is written in the function — the props destructuring is kept as written, so these props are read ONCE, not live. Copy it into your own local or state and write that, or read `props.a` directly.',
    )
    const rest = transformPlain(plain(0, `export function Comp({ a, ...rest }) { rest = {}; return a }`), 'c.tsx')!
    expect(rest.warnings[0]!.message).toContain('`rest` is written in the function — ')
    expect(rest.warnings[0]!.message).toContain('Copy it into your own local and write that.')
  })

  it('a kept pattern warns why, once', () => {
    const r = transformPlain(plain(0, `export function Comp({ a }) { var a = 1; a = 2; return a }`), 'c.tsx')!
    const kept = r.warnings.filter((w) => w.message.includes('the props destructuring is kept as written'))
    expect(kept).toHaveLength(1)
    expect(kept[0]!.message).toContain('`a` is re-declared with `var` in the body')
  })

  it('a component without a collision compiles to props reads', () => {
    const r = transformPlain(plain(0, `export function Comp({ a, b = count }) { return <p>{a}{b}</p> }`), 'c.tsx')!
    expect(r.code).toContain('export function Comp(props) { return <p>{props.a}{(props.b ?? (count()))}</p> }')
    expect(r.warnings).toEqual([])
  })
})
