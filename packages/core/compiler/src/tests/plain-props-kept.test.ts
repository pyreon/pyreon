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
 *   site and resolved there.
 *
 * A component without such a collision compiles exactly as before.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { transformPlain } from '../plain'

type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string; warnings: Array<{ message: string }> } | null

let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativePlain =
    (createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run: the JS pre-pass is still executed.
}

/** A minimal runtime for the output: a signal is a getter with `.set` / `.peek`; `splitProps` drops keys; JSX renders to a string. */
const RUNTIME = `
const h = (t, p, ...c) => typeof t === 'function' ? t({ ...(p ?? {}), children: c }) : '<' + t + '>' + c.flat().join('');
const signal = (v) => { const s = () => v; s.set = (n) => { v = n }; s.peek = () => v; return s };
const __plainSplitProps = (p, keys) => { const r = { ...p }; for (const k of keys) delete r[k]; return [null, r] };
`

/** Strip types, imports and `export`, then run; the program writes its result to `__o.v`. */
function execute(code: string): unknown {
  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
    fileName: 'c.tsx',
  }).outputText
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
  ['the rest is written', 0, `function Comp({ a, ...rest }) { rest = { b: 9 }; return [a, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  ['the rest is written by destructuring', 0, `function Comp({ a, ...rest }) { [rest] = [{ b: 8 }]; return [a, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  // a default pasted where its free names mean something else (second review, T1 / T2)
  ['default chain reads state, callback param of that name', 3, `function Comp({ a = count, b = a }) { return [1].map((count) => b) }\n__o.v = Comp({})`],
  ['default chain reads state, body var of that name', 3, `function Comp({ a = count, b = a }) { var count = 5; return b }\n__o.v = Comp({})`],
  ['a prop read where a closure binds props', 0, `function Comp({ a }) { const f = (props) => a; return f({ a: 'inner' }) }\n__o.v = Comp({ a: 'outer' })`],
  ['a defaulted prop read where a closure binds props', 0, `function Comp({ a = 'd' }) { const f = (props) => a; return f({ a: 'inner' }) }\n__o.v = Comp({})`],
  // a component nested in a component: each gets its own props variable
  // (`props`, `__props`, …), so an outer prop read inside the inner one
  // does not read the inner props
  ['nested: a default reads an outer prop', 0, `function A({ x }) { const B = ({ y = x }) => <i>{y}</i>; return <B /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: the body reads an outer prop', 0, `function A({ x }) { const B = ({ y }) => <i>{y}{x}</i>; return <B y="in" /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: a function declaration', 0, `function A({ x }) { function B({ y }) { return y + x } return B({ y: 'in' }) }\n__o.v = A({ x: 'outer' })`],
  ['nested: a function declaration in JSX', 0, `function A({ x }) { function B({ y }) { return <i>{y}{x}</i> } return <B y="in" /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: three levels', 0, `function A({ x }) { const B = ({ y }) => { const C = ({ z }) => <i>{z}{y}{x}</i>; return <C z="c" /> }; return <B y="b" /> }\n__o.v = A({ x: 'a' })`],
  ['nested: the inner one reads its own prop of the same name', 0, `function A({ x }) { const B = ({ x }) => <i>{x}</i>; return <p><B x="inner" />{x}</p> }\n__o.v = A({ x: 'outer' })`],
  ['nested: the inner one names its parameter props', 0, `function A({ x }) { const B = (props) => <i>{props.y}{x}</i>; return <B y="in" /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: the inner one declares a local props', 0, `function A({ x }) { const B = ({ y }) => { const props = 'l'; return <i>{y}{x}{props}</i> }; return <B y="in" /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: the inner one declares a local __props', 0, `function A({ x }) { const B = ({ y }) => { const __props = 'l'; return <i>{y}{x}{__props}</i> }; return <B y="in" /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: an inner closure, not a component', 0, `function A({ x }) { const f = ({ y }) => y + x; return <i>{f({ y: 'in' })}</i> }\n__o.v = A({ x: 'outer' })`],
  ['nested: the outer one takes props whole', 0, `function A(props) { const B = ({ y }) => <i>{y}{props.x}</i>; return <B y="in" /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: the outer one destructures props in its body', 0, `function A(props) { const { x } = props; const B = ({ y }) => <i>{y}{x}</i>; return <B y="in" /> }\n__o.v = A({ x: 'outer' })`],
  ['nested: a defaulted props parameter re-binds the body form', 0, `function A(props) { const { x } = props; const B = (props = { y: x }) => props.y; return B() }\n__o.v = A({ x: 'outer' })`],
  // every parameter is in scope for every default
  ['a default reads a later parameter named like the state', 5, `function f(g = () => count, count = 1) { return g() }\n__o.v = f()`],
  ['a module-level props read in a component', 0, `const props = 'm'; function A({ x }) { return x + props }\n__o.v = A({ x: 'a' })`],
  ['a prop read where a catch binds props', 0, `function A({ x }) { try { throw 'e' } catch (props) { return x + props } }\n__o.v = A({ x: 'a' })`],
  // controls: no collision, rewritten to props reads as before
  ['plain props', 0, `function Comp({ a, b = 'd' }) { return a + b }\n__o.v = Comp({ a: 'x' })`],
  ['default reads state', 5, `function Comp({ a = count }) { return a }\n__o.v = Comp({})`],
  ['default reads another prop', 0, `function Comp({ a, b = a }) { return b }\n__o.v = Comp({ a: 'x' })`],
  ['body function of the prop name', 0, `function Comp({ a }) { function a() { return 'fn' } return a() }\n__o.v = Comp({ a: 'given' })`],
  // state writes through wrappers (#5149)
  ['wrapped state writes', 1, `(count as any) = 2; count! += 3; (count satisfies number)++; [(count as any)] = [count * 2]\n__o.v = count`],
]

describe('Plain Mode props — the output computes what the source does', () => {
  // Every JS-vs-Rust comparison below runs only when the binary loads. A
  // skipped native backend must not masquerade as coverage, but only a job
  // that BUILDS the binary can be held to it: the Build job's
  // "Test (Rust binary)" step sets PYREON_REQUIRE_NATIVE_COMPILER.
  it('the native binary is present wherever the job says it builds one', () => {
    if (process.env.PYREON_REQUIRE_NATIVE_COMPILER) expect(nativePlain).not.toBeNull()
  })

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

  // A default that reads a binding not yet initialized where JS evaluates it
  // (a later parameter, the pattern's own or a later key, its rest) throws a
  // TDZ ReferenceError when the prop is missing, unless the read is in a
  // function that runs later. Only a function stored as a value runs later:
  // the default itself, or an element or property value of an object or
  // array literal that is (through parentheses, TS wrappers, \`?:\`, \`&&\` /
  // \`||\` / \`??\` and sequences). Any member access, call, operator,
  // template, spread or assignment on the way may run it now, and so does a
  // default that runs a prop whose default reads a later name. Pasted at a
  // read site the default would read the initialized binding, so the pattern
  // is kept and the output throws the same error.
  const TDZ: Array<[string, string]> = [
    ['a later parameter', `function C({ a = b }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a later parameter, read in JSX', `function C({ a = b }, b) { return <p>{a}</p> }\n__o.v = C({}, 'B')`],
    ['a later parameter in an expression', `function C({ a = b + 1 }, b) { return a }\n__o.v = C({}, 1)`],
    ['a later parameter through an earlier prop', `function C({ a = b, c = a }, b) { return c }\n__o.v = C({}, 'B')`],
    ['a later destructured parameter', `function C({ a = b }, { b }) { return a }\n__o.v = C({}, { b: 'B' })`],
    ['a later defaulted parameter', `function C({ a = b }, b = 1) { return a }\n__o.v = C({})`],
    ['a later rest parameter', `function C({ a = r }, ...r) { return a }\n__o.v = C({}, 1)`],
    ['a later parameter named like the state', `function C({ a = count }, count) { return a }\n__o.v = C({}, 'P')`],
    ['a later key of the same pattern', `function C({ a = c, c }) { return a }\n__o.v = C({ c: 'C' })`],
    ['a later key of a nested part', `function C({ u: { a = c }, c }) { return a }\n__o.v = C({ u: {}, c: 'C' })`],
    ['its own key', `function C({ a = a }) { return a }\n__o.v = C({})`],
    ['the rest of the same pattern', `function C({ a = rest, ...rest }) { return a }\n__o.v = C({ z: 1 })`],
    ['a later key, body form', `function C(props) { const { a = c, c } = props; return a }\n__o.v = C({ c: 'C' })`],
    ['an immediately invoked arrow', `function C({ a = (() => b)() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['an immediately invoked function', `function C({ a = (function () { return b })() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a prop never read', `function C({ a = b }, b) { return 'x' }\n__o.v = C({}, 'B')`],
    // a function in the callee or an argument of a call, \`new\` or tag, at any depth, may run now
    ['a member call on an arrow', `function C({ a = (() => b).call() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a constructed function', `function C({ a = new (function () { this.v = b })().v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a tagged template calling its closure', `const t = (s, f) => f()\nfunction C({ a = t\`\${() => b}\` }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a tag that is a closure', `function C({ a = (() => b)\`x\` }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure passed to map', `function C({ a = [1].map(() => b)[0] }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure passed to a call', `const call = (f) => f()\nfunction C({ a = call(() => b) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure passed to an optional call', `const call = (f) => f()\nfunction C({ a = call?.(() => b) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure passed to a method', `function C({ a = ({ m: (f) => f() }).m(() => b) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure passed in a nested call', `const call = (f) => f()\nfunction C({ a = call(() => call(() => b)) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure returned by a closure passed to a call', `const call2 = (f) => f()()\nfunction C({ a = call2(() => () => b) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure in an object passed to a call', `function C({ a = ((o) => o.f())({ f: () => b }) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure in a spread argument', `const call = (f) => f()\nfunction C({ a = call(...[() => b]) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure passed to a constructor', `class K { constructor(f) { this.v = f() } }\nfunction C({ a = new K(() => b).v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a later key in a closure passed to map', `function C({ a = [1].map(() => c)[0], c }) { return a }\n__o.v = C({ c: 'C' })`],
    ['the rest in a closure passed to map', `function C({ a = [1].map(() => rest)[0], ...rest }) { return a }\n__o.v = C({ z: 1 })`],
    ['a nested component, its own later key', `function A({ x }) { const B = ({ y = z, z }) => <i>{y}{x}</i>; return <B z="Z" /> }\n__o.v = A({ x: 1 })`],
    // no call on the way: a getter, setter, coercion, iterator or another default runs the function now (#5277)
    ['a getter of a literal', `function C({ a = { get v() { return b } }.v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a getter, optional chaining', `function C({ a = { get v() { return b } }?.v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a getter, computed member', `function C({ a = { get v() { return b } }['v'] }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a getter of a nested literal', `function C({ a = { o: { get v() { return b } } }.o.v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure of an array literal, called', `function C({ a = [() => b][0]() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a setter assignment', `function C({ a = ({ set v(x) { this.w = b } }).v = 1 }, b) { return a }\n__o.v = C({}, 'B')`],
    ['valueOf through unary plus', `function C({ a = +{ valueOf: () => b } }, b) { return a }\n__o.v = C({}, 7)`],
    ['valueOf through a binary operator', `function C({ a = 1 + { valueOf: () => b } }, b) { return a }\n__o.v = C({}, 2)`],
    ['toString in a template literal', `function C({ a = \`\${{ toString: () => b }}\` }, b) { return a }\n__o.v = C({}, 'B')`],
    ['toString in a tagged template', `const t = (s, v) => String(v)\nfunction C({ a = t\`\${{ toString: () => b }}\` }, b) { return a }\n__o.v = C({}, 'B')`],
    ['an iterator spread in an array', `function C({ a = [...{ *[Symbol.iterator]() { yield b } }][0] }, b) { return a }\n__o.v = C({}, 'B')`],
    ['an iterator spread in a call', `const id = (...x) => x\nfunction C({ a = id(...{ *[Symbol.iterator]() { yield b } })[0] }, b) { return a }\n__o.v = C({}, 'B')`],
    ['getters spread in an object', `function C({ a = { ...{ get v() { return b } } }.v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a proxy trap of in', `function C({ a = 'x' in new Proxy({}, { has: () => b }) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['Symbol.hasInstance of instanceof', `function C({ a = ({}) instanceof { [Symbol.hasInstance]: () => b } }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a proxy trap of delete', `function C({ a = delete new Proxy({ x: 1 }, { deleteProperty: () => b }).x }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a static method run by a static field', `function C({ a = class { static m() { return b } static v = this.m() } }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a getter of a constructed class', `function C({ a = new (class { get v() { return b } })().v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure, called', `function C({ f = () => b, a = f() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure, through a third', `function C({ f = () => b, g = f, a = g() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure that calls a later one', `function C({ f = () => g(), g = () => b, a = f() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure that calls an earlier one', `function C({ g = () => b, f = () => g(), a = f() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s getter', `function C({ o = { get v() { return b } }, a = o.v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure in an array', `function C({ fs = [() => b], a = fs[0]() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure through a conditional', `function C({ f = 1 ? () => b : null, a = f() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure returned by an IIFE', `function C({ f = () => b, a = (() => f)()() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure reading a later key', `function C({ f = () => c, a = f(), c }) { return a }\n__o.v = C({ c: 'C' })`],
    ['another default\'s closure reading the rest', `function C({ f = () => rest.z, a = f(), ...rest }) { return a }\n__o.v = C({ z: 1 })`],
    ['another default\'s closure, body form', `function C(props) { const { f = () => c, a = f(), c } = props; return a }\n__o.v = C({ c: 'C' })`],
  ]
  for (const [label, body] of TDZ) {
    it(`a default reading ${label} throws as JS does`, () => {
      const expected = execute(reference(0, body))
      expect(String(expected)).toMatch(/^threw: Cannot access '.+' before initialization/)
      const js = transformPlain(plain(0, body), 'c.tsx')!
      expect(execute(js.code)).toEqual(expected)
      expect(js.warnings.map((w) => w.message).join('\n')).toMatch(/is read before it is initialized: props destructuring kept/)
      // given the prop, the kept pattern reads it
      const given = body.replace(/C\(\{\}/, "C({ a: 'given' }")
      if (given !== body) expect(execute(transformPlain(plain(0, given), 'c.tsx')!.code)).toEqual(execute(reference(0, given)))
      if (nativePlain) {
        const rs = nativePlain(plain(0, body), 'c.tsx', null)
        expect(rs?.code).toBe(js.code)
        expect(rs?.warnings.map((w) => w.message)).toEqual(js.warnings.map((w) => w.message))
      }
    })
  }
  // A read inside a function that is the default value, or in an object or
  // array literal that is (also through \`?:\`, \`||\`, a sequence, \`as\`),
  // runs later, when the binding is initialized: no TDZ error in JS, so it
  // stays live.
  const DEFERRED: Array<[string, string, string]> = [
    ['a closure reads a later parameter', `function C({ a = () => b }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? (() => b))'],
    ['a closure reads a later key', `function C({ a = () => c, c }) { return a() }\n__o.v = C({ c: 'C' })`, '(props.a ?? (() => props.c))'],
    ['an IIFE inside a closure', `function C({ a = () => (() => b)() }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? (() => (() => b)()))'],
    ['an object method', `function C({ a = { m() { return b } } }, b) { return a.m() }\n__o.v = C({}, 'B')`, '(props.a ?? ({ m() { return b } }))'],
    ['a closure in an object literal', `function C({ a = { f: () => b } }, b) { return a.f() }\n__o.v = C({}, 'B')`, '(props.a ?? ({ f: () => b }))'],
    ['a closure in an array literal', `function C({ a = [() => b] }, b) { return a[0]() }\n__o.v = C({}, 'B')`, '(props.a ?? ([() => b]))'],
    ['a call inside a closure', `const call = (f) => f()\nfunction C({ a = () => call(() => b) }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? (() => call(() => b)))'],
    ['a component passed to a call', `const wrap = (c) => c\nconst C = wrap(({ a = () => b }, b) => <p>{a()}</p>)\n__o.v = C({}, 'B')`, '(props.a ?? (() => b))'],
    ['an earlier key', `function C({ c, a = c }) { return a }\n__o.v = C({ c: 'C' })`, '(props.a ?? (props.c))'],
    ['an outer component parameter', `function A({ x }, b) { const B = ({ y = b }) => <i>{y}{x}</i>; return <B /> }\n__o.v = A({ x: 1 }, 'B')`, '(__props.y ?? (b))'],
    ['a closure in a nested literal', `function C({ a = { o: [{ g() { return b } }] } }, b) { return a.o[0].g() }\n__o.v = C({}, 'B')`, '(props.a ?? ({ o: [{ g() { return b } }] }))'],
    ['a getter nobody reads in the default', `function C({ a = { get v() { return b } } }, b) { return a.v }\n__o.v = C({}, 'B')`, '(props.a ?? ({ get v() { return b } }))'],
    ['a closure in a conditional', `const c = 1\nfunction C({ a = c ? () => b : null }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? (c ? () => b : null))'],
    ['a closure in a logical expression', `const c = 0\nfunction C({ a = c || (() => b) }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? (c || (() => b)))'],
    ['a closure at the end of a sequence', `function C({ a = (0, () => b) }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? ((0, () => b)))'],
    ['a closure through as', `function C({ a = (() => b) as () => string }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? ((() => b) as () => string))'],
    ['another default\'s closure, stored', `function C({ f = () => b, a = f }, b) { return a() }\n__o.v = C({}, 'B')`, '(props.a ?? ((props.f ?? (() => b))))'],
    ['another default\'s closure reading an earlier key, called', `function C({ c, f = () => c, a = f() }) { return a }\n__o.v = C({ c: 'C' })`, '(props.a ?? ((props.f ?? (() => props.c))()))'],
    ['another default\'s closure reading a key initialized by then, called', `function C({ f = () => c, c, a = f() }) { return a }\n__o.v = C({ c: 'C' })`, '(props.a ?? ((props.f ?? (() => props.c))()))'],
    ['a parameter of an IIFE named like a later one', `function C({ a = ((b) => b)(1) }, b) { return a }\n__o.v = C({}, 'B')`, '(props.a ?? (((b) => b)(1)))'],
    // a component element stores its attribute values in props; the component runs at mount
    ['a closure in a component attribute', `function X(p) { return 'x' }\nfunction C({ a = <X r={() => b} /> }, b) { return a }\n__o.v = C({}, 'B')`, '(props.a ?? (<X r={() => b} />))'],
    ['a closure in a member-tag component attribute', `const NS = { X: (p) => 'x' }\nfunction C({ a = <NS.X r={() => b} /> }, b) { return a }\n__o.v = C({}, 'B')`, '(props.a ?? (<NS.X r={() => b} />))'],
    ['a closure in a nested component attribute', `function X(p) { return 'x' }\nfunction C({ a = <X r={<X r={() => b} />} /> }, b) { return a }\n__o.v = C({}, 'B')`, '(props.a ?? (<X r={<X r={() => b} />} />))'],
  ]
  for (const [label, body, live] of DEFERRED) {
    it(`stays live — ${label}`, () => {
      const expected = execute(reference(0, body))
      expect(String(expected)).not.toMatch(/^threw/)
      const js = transformPlain(plain(0, body), 'c.tsx')!
      expect(js.code).toContain(live)
      expect(js.warnings).toEqual([])
      expect(execute(js.code)).toEqual(expected)
      if (nativePlain) expect(nativePlain(plain(0, body), 'c.tsx', null)?.code).toBe(js.code)
    })
  }

  // ACCEPTED IMPRECISION, not a contract: each function here runs later, so JS
  // does not throw, but the rule cannot prove it and keeps the pattern (read
  // once, with the warning); the output still computes what JS does. A later
  // rule that keeps one of these live is a precision GAIN: move the case to
  // \`DEFERRED\` above, do not read it as a regression.
  const KEPT_NO_THROW: Array<[string, string]> = [
    ['a closure passed to an IIFE', `function C({ a = ((f) => f)(() => b) }, b) { return a() }\n__o.v = C({}, 'B')`],
    ['a closure passed to a call that stores it', `const computed = (f) => f\nfunction C({ a = computed(() => b) }, b) { return a() }\n__o.v = C({}, 'B')`],
    ['a DOM event handler', `function C({ a = <u onClick={() => b} /> }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure as a component child', `function X(p) { return 'x' }\nfunction C({ a = <X>{() => b}</X> }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure in a component spread', `function X(p) { return 'x' }\nfunction C({ a = <X {...{ r: () => b }} /> }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure deleted from a literal', `function C({ a = delete ({ f: () => b }).f }, b) { return a }\n__o.v = C({}, 'B')`],
    ['another default\'s closure with a defaulted parameter, called with an argument', `function C({ f = (x = b) => x, a = f(1) }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a class method', `function C({ a = class { m() { return b } } }, b) { return new a().m() }\n__o.v = C({}, 'B')`],
    ['a class instance field', `function C({ a = class { v = b } }, b) { return new a().v }\n__o.v = C({}, 'B')`],
    ['a class static method', `function C({ a = class { static m() { return b } } }, b) { return a.m() }\n__o.v = C({}, 'B')`],
    ['another default\'s closure, read by an operator', `function C({ f = () => b, a = typeof f }, b) { return a }\n__o.v = C({}, 'B')`],
  ]
  for (const [label, body] of KEPT_NO_THROW) {
    it(`kept (accepted imprecision), as JS computes it — ${label}`, () => {
      const expected = execute(reference(0, body))
      expect(String(expected)).not.toMatch(/^threw/)
      const js = transformPlain(plain(0, body), 'c.tsx')!
      expect(execute(js.code)).toEqual(expected)
      expect(js.warnings.map((w) => w.message).join('\n')).toMatch(/`b` is read before it is initialized: props destructuring kept/)
      if (nativePlain) {
        const rs = nativePlain(plain(0, body), 'c.tsx', null)
        expect(rs?.code).toBe(js.code)
        expect(rs?.warnings.map((w) => w.message)).toEqual(js.warnings.map((w) => w.message))
      }
    })
  }

  // A DOM element's template runs its bindings when it is built, so a closure
  // in its attribute, child or \`ref\`, or in a DOM element passed to a
  // component, runs as the default is evaluated: kept, and the output throws
  // as JS does. The stand-in \`h\` above builds no template and cannot see
  // that run; \`runtime-dom/src/tests/compiled-plain-props-tdz.test.ts\`
  // executes these through the real pipeline. Here: kept, on both backends.
  const JSX_KEPT: Array<[string, string]> = [
    ['a closure in a DOM attribute', `export function C({ a = <u title={() => b} /> }, b) { return <p>{a}</p> }`],
    ['a closure as a DOM child', `export function C({ a = <u>{() => b}</u> }, b) { return <p>{a}</p> }`],
    ['a DOM ref', `export function C({ a = <u ref={(el) => b} /> }, b) { return <p>{a}</p> }`],
    ['a DOM element passed as a component prop', `export function C({ a = <X r={<u title={() => b} />} /> }, b) { return <p>{a}</p> }`],
    ['a component inside a DOM element', `export function C({ a = <u><X r={() => b} /></u> }, b) { return <p>{a}</p> }`],
  ]
  for (const [label, body] of JSX_KEPT) {
    it(`kept, JSX that runs its closure when built — ${label}`, () => {
      const js = transformPlain(plain(0, body), 'c.tsx')!
      expect(js.code).toContain('export function C({ a = <')
      expect(js.warnings.map((w) => w.message).join('\n')).toMatch(/`b` is read before it is initialized: props destructuring kept/)
      if (nativePlain) {
        const rs = nativePlain(plain(0, body), 'c.tsx', null)
        expect(rs?.code).toBe(js.code)
        expect(rs?.warnings.map((w) => w.message)).toEqual(js.warnings.map((w) => w.message))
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
      'a chain of defaults reads state through another prop',
      `export function C({ a = count, b = a }) { return <p>{b}</p> }`,
      '<p>{(props.b ?? ((props.a ?? (count()))))}</p>',
    ],
    [
      'a nested component whose default reads an outer prop',
      `export function A({ x }) { const B = ({ y = x }) => <i>{y}</i>; return <B /> }`,
      'export function A(props) { const B = (__props) => <i>{(__props.y ?? (props.x))}</i>; return <B /> }',
    ],
    [
      'three nested components',
      `export function A({ x }) { const B = ({ y }) => { const C = ({ z }) => <i>{z}{y}{x}</i>; return <C z="c" /> }; return <B y="b" /> }`,
      'const C = (__props2) => <i>{__props2.z}{__props.y}{props.x}</i>',
    ],
    [
      'a prop read where a closure binds props',
      `export function C({ a }) { return <ul>{[1].map((props) => <li>{a}{props}</li>)}</ul> }`,
      'export function C(__props) { return <ul>{[1].map((props) => <li>{__props.a}{props}</li>)}</ul> }',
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
        '[plain] `count` is re-bound where `b` is read: props destructuring kept, read once, not live. Rename that inner `count`.',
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

  it('an enum initializer is not walked: a prop read there compiles as on main', () => {
    const r = transformPlain(plain(0, `export function C({ a }) { enum E { A = a } return <p>{a}{E.A}</p> }`), 'c.tsx')!
    expect(r.code).toContain('export function C(props) { enum E { A = a } return <p>{props.a}{E.A}</p> }')
    expect(r.warnings).toEqual([])
  })

  /** The kept-pattern warning of each backend for one component. */
  const keptWarnings = (body: string): string[] => {
    const js = transformPlain(plain(0, body), 'c.tsx')!.warnings.map((w) => w.message)
    if (nativePlain) expect(nativePlain(plain(0, body), 'c.tsx', null)!.warnings.map((w) => w.message)).toEqual(js)

    return js
  }

  it('each reason names the binding, says why in a few words and gives one action, on both backends', () => {
    const tail = ': props destructuring kept, read once, not live. '
    expect(keptWarnings(`export function Comp({ a }) { a = 2; return a }`)).toEqual([`[plain] \`a\` is written${tail}Write a local copy instead.`])
    expect(keptWarnings(`export function Comp({ a, ...rest }) { rest = {}; return a }`)).toEqual([`[plain] \`rest\` is written${tail}Write a local copy instead.`])
    expect(keptWarnings(`export function Comp({ a }) { var a; return a }`)).toEqual([`[plain] \`a\` is re-declared with \`var\`${tail}Rename the \`var\`.`])
    expect(keptWarnings(`export function Comp(props) { const { a } = props; return (props) => a }`)).toEqual([`[plain] \`props\` is re-bound where \`a\` is read${tail}Rename that inner \`props\`.`])
    expect(keptWarnings(`export function Comp({ a = b }, b) { return a }`)).toEqual([`[plain] \`b\` is read before it is initialized${tail}Declare it before that default.`])
  })

  it('a kept pattern warns why, once', () => {
    const r = transformPlain(plain(0, `export function Comp({ a }) { var a = 1; a = 2; return a }`), 'c.tsx')!
    const kept = r.warnings.filter((w) => w.message.includes('props destructuring kept'))
    expect(kept).toHaveLength(1)
    expect(kept[0]!.message).toContain('`a` is re-declared with `var`:')
  })

  it('a component without a collision compiles to props reads', () => {
    const r = transformPlain(plain(0, `export function Comp({ a, b = count }) { return <p>{a}{b}</p> }`), 'c.tsx')!
    expect(r.code).toContain('export function Comp(props) { return <p>{props.a}{(props.b ?? (count()))}</p> }')
    expect(r.warnings).toEqual([])
  })
})
