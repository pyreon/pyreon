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
