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
import { diagnoseError } from '../diagnose'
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

/** A minimal runtime for the output: a signal is a getter with `.set` / `.peek`; a computed runs once; `splitProps` drops keys; JSX renders to a string. */
const RUNTIME = `
const h = (t, p, ...c) => typeof t === 'function' ? t({ ...(p ?? {}), children: c }) : '<' + t + '>' + c.flat().join('');
const signal = (v) => { const s = () => v; s.set = (n) => { v = n }; s.peek = () => v; return s };
const computed = (f) => { let c; return () => (c ??= [f()])[0] };
const __plainTag = ({ _tag, children, ...p }) => h(_tag, p, ...children);
const __plainSplitProps = (p, keys) => { const r = { ...p }; for (const k of keys) delete r[k]; return [null, r] };
`

/** Strip types, imports and `export`, then run; the program writes its result to `__o.v`. */
function execute(code: string): unknown {
  const { outputText: js, diagnostics } = ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
    fileName: 'c.tsx',
  })
  // TypeScript repairs a syntax error in what it prints, so ask for it.
  if (diagnostics?.length) return `threw: ${ts.flattenDiagnosticMessageText(diagnostics[0]!.messageText, ' ')}`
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
  ['a later parameter reads a default that is bound', 0, `function Comp({ a = [1] }, b = a, c = () => a) { b.push(2); return [a, c(), a === b] }\n__o.v = Comp({})`],
  ['a later parameter reads a prop whose default reads a bound one', 0, `function Comp({ a = [1], d = a }, b = d) { b.push(2); return [a, d] }\n__o.v = Comp({})`],
  ['a later parameter reads the rest', 0, `function Comp({ a, ...rest }, b = rest.z) { return [a, b, rest.z] }\n__o.v = Comp({ a: 1, z: 2 })`],
  ['a later parameter reads a literal default', 0, `function Comp({ a = 1 }, b = a) { return [a, b] }\n__o.v = Comp({})`],
  ['var with no initializer', 0, `function Comp({ a }) { var a; return a }\n__o.v = Comp({ a: 'given' })`],
  ['default reads state, body var of that name', 5, `function Comp({ a = count }) { var count = 1; return a }\n__o.v = Comp({})`],
  ['default reads state, body let of that name', 5, `function Comp({ a = count }) { let count = 1; return a }\n__o.v = Comp({})`],
  ['default reads state, body function of that name', 5, `function Comp({ a = count }) { function count() { return 2 } return a }\n__o.v = Comp({})`],
  ['default reads state, body let of that name below a function that reads it', 5, `function Comp({ a = count }) { const f = () => count; let count = 1; return [a, f()] }\n__o.v = Comp({})`],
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
  // a prop that is a tag, in the default of another
  ['a default holds an element whose tag is a prop with a default', 0, `function Comp({ as: Tag = 'b', icon = <Tag>i</Tag> }) { return <p>{icon}<Tag>t</Tag></p> }\n__o.v = Comp({})`],
  ['a default holds an element whose tag is a prop that is given', 0, `function Comp({ as: Tag = 'b', icon = <Tag>i</Tag> }) { return <p>{icon}<Tag>t</Tag></p> }\n__o.v = Comp({ as: 'i' })`],
  // controls: no collision, rewritten to props reads as before
  ['plain props', 0, `function Comp({ a, b = 'd' }) { return a + b }\n__o.v = Comp({ a: 'x' })`],
  ['default reads state', 5, `function Comp({ a = count }) { return a }\n__o.v = Comp({})`],
  ['default reads another prop', 0, `function Comp({ a, b = a }) { return b }\n__o.v = Comp({ a: 'x' })`],
  ['body function of the prop name', 0, `function Comp({ a }) { function a() { return 'fn' } return a() }\n__o.v = Comp({ a: 'given' })`],
  // `const { a } = props;` is taken out or replaced, and its `;` stays: what follows would continue the line before it
  ['the rest in the body, with more on its line', 0, `function Comp(props) { const { a, ...rest } = props; return [a, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  ['the rest in the body, before a parenthesis', 0, `const seen = []; function Comp(props) { const { a, ...rest } = props;\n(() => seen.push(a))(); return [seen, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  ['the rest in the body, before a bracket', 0, `const seen = []; function Comp(props) { const { a, ...rest } = props;\n[a].forEach((x) => seen.push(x)); return [seen, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  ['the rest in the body, the semicolon on the next line', 0, `const seen = []; function Comp(props) { const { a, ...rest } = props\n;[a].forEach((x) => seen.push(x)); return [seen, rest.b] }\n__o.v = Comp({ a: 1, b: 2 })`],
  ['props in the body, between a line without a semicolon and a bracket', 0, `const seen = []; function Comp(props) { seen.push(0)\nconst { a } = props;\n[a].forEach((x) => seen.push(x)); return seen }\n__o.v = Comp({ a: 1 })`],
  ['props in the body, the semicolon on the next line', 0, `const seen = []; function Comp(props) { seen.push(0)\nconst { a } = props\n;(() => seen.push(a))(); return seen }\n__o.v = Comp({ a: 1 })`],
  ['props in the body, no semicolons', 0, `const seen = []; function Comp(props) { seen.push(0)\nconst { a, ...rest } = props\nconst { b } = props\nseen.push(a, b, rest.b)\nreturn seen }\n__o.v = Comp({ a: 1, b: 2 })`],
  // state writes through wrappers (#5149)
  ['wrapped state writes', 1, `(count as any) = 2; count! += 3; (count satisfies number)++; [(count as any)] = [count * 2]\n__o.v = count`],
]

// A default that is more than a read is bound where the pattern stood: JS
// evaluates it there, once, and only for a prop that is not given.
const BOUND: Array<[string, number, string]> = [
  // what belongs to the function it is written in
  ['arguments, read in a function', 0, `function C({ a = arguments[1] }, b) { function f() { return a } return f('x', 'y') }\n__o.v = C({}, 'B')`],
  ['arguments, read in a method and a getter', 0, `function C({ a = arguments[1] }, b) { const o = { m() { return a }, get g() { return a } }; return [o.m('x', 'y'), o.g] }\n__o.v = C({}, 'B')`],
  ['arguments, read in a class field', 0, `function C({ a = arguments[1] }, b) { class K { v = a } return new K().v }\n__o.v = C({}, 'B')`],
  ['arguments in an arrow, called in a function', 0, `function C({ a = () => arguments[1] }, b) { function f() { return a() } return f('x', 'y') }\n__o.v = C({}, 'B')`],
  ['this, read in a method and a class field', 0, `function C({ a = this.k }) { class K { k = 'inner'; v = a; m() { return a } } return [new K().v, new K().m()] }\n__o.v = C.call({ k: 'outer' }, {})`],
  ['new.target, read in a constructor function', 0, `function C({ a = typeof new.target }) { function F() { this.v = a } return new F().v }\n__o.v = C({})`],
  ['its own function keeps its own arguments', 0, `function C({ a = function () { return arguments[0] } }) { return a('mine') }\n__o.v = C({}, 'B')`],
  // a function that reads a prop declared after it
  ['a function reads a later prop whose default reads an earlier one', 0, `function C({ size = 1, on = () => label, label = \`Size \${size}\` }) { return on() }\n__o.v = C({})`],
  ['the same in an object', 0, `function C({ size = 1, on = { run: () => label }, label = \`Size \${size}\` }) { return on.run() }\n__o.v = C({})`],
  ['two functions that read each other', 0, `function C({ a = () => b, b = () => a }) { return [a() === b, b() === a] }\n__o.v = C({})`],
  // one value
  ['a call', 0, `let n = 0; const make = () => ++n; function C({ a = make() }) { const f = () => a; return [a, f(), a] }\n__o.v = C({})`],
  ['an array that is written', 0, `function C({ a = [] }) { a.push(1); a.push(2); return a }\n__o.v = C({})`],
  ['an object that is written', 0, `function C({ a = { n: 1 } }) { a.n++; a.x = 'x'; return a }\n__o.v = C({})`],
  ['a function, a class, a regular expression', 0, `function C({ f = () => {}, K = class {}, r = /x/g }) { r.test('xx'); return [f === f, K === K, r.lastIndex] }\n__o.v = C({})`],
  ['an update expression', 0, `let n = 0; function C({ a = ++n }) { return [a, a] }\n__o.v = [C({}), C({}), n]`],
  ['one for each call of the component', 0, `function C({ a = [] }) { a.push(1); return a }\nC({})\n__o.v = C({})`],
  ['a default that is another prop with a made default', 0, `const make = () => ({}); function C({ a = make(), b = a }) { return [a === b, b === a] }\n__o.v = C({})`],
  ['made from state', 4, `const twice = (x) => [x * 2]; function C({ a = twice(count) }) { return [a, a === a] }\n__o.v = C({})`],
  ['in a nested pattern', 0, `let n = 0; const make = () => ++n; function C({ u: { a = make() } }) { return [a, a] }\n__o.v = C({ u: {} })`],
  // when it runs
  ['not for a prop that is given', 0, `let n = 0; const make = () => ++n; function C({ a = make() }) { return a }\n__o.v = [C({ a: 'given' }), n]`],
  ['for a prop that nothing reads', 0, `let n = 0; const make = () => ++n; function C({ a = make() }) { return 'x' }\n__o.v = [C({}), n]`],
  ['for a prop given as undefined', 0, `const make = () => 'made'; function C({ a = make() }) { return a }\n__o.v = C({ a: undefined })`],
  ['in order, before the body', 0, `const seen = []; const see = (x) => { seen.push(x); return x }; function C({ a = see('a'), b = see('b') }) { see('body'); return [b, a] }\nC({})\n__o.v = seen`],
  // where the pattern stands
  ['read where its name is re-bound', 3, `const twice = (x) => x * 2; function C({ a = twice(count) }) { return [1].map((count) => [a, count]) }\n__o.v = C({})`],
  ['the body re-binds a name it reads', 3, `const twice = (x) => x * 2; function C({ a = twice(count) }) { const count = 1; return [a, count] }\n__o.v = C({})`],
  ['an arrow with an expression body', 0, `const C = ({ a = [] }) => [a, a === a]\n__o.v = C({})`],
  ['an arrow with an expression body and a rest', 0, `const C = ({ a = [], ...rest }) => [a, a === a, rest]\n__o.v = C({ b: 1 })`],
  ['a pattern in the body', 0, `function C(props) { const { a = [], b = 1 } = props; return [a, a === a, b] }\n__o.v = C({})`],
  ['a pattern in the body, with a rest, on one line', 0, `function C(props) { const { a, ...rest } = props; return [a, rest] }\n__o.v = C({ a: 1, b: 2 })`],
  ['a pattern in the body without a semicolon', 0, `const make = () => ({}); function C(props) { const { a = make() } = props\nreturn a === a }\n__o.v = C({})`],
  ['a pattern in a for head', 0, `const make = () => ({}); function C(props) { for (const { a = make(), b = [] } = props; ;) return [a === a, b === b] }\n__o.v = C({})`],
]

describe('Plain Mode props — the output computes what the source does', () => {
  for (const [label, n, body] of [...SHAPES, ...BOUND]) {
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

  it('a bound default stays live, and only a name the body re-binds keeps the pattern', () => {
    const kept = BOUND.filter(([, n, body]) => transformPlain(plain(n, body), 'c.tsx')!.warnings.length > 0)
    expect(kept.map(([label]) => label)).toEqual(['the body re-binds a name it reads'])
  })

  it('an element default is made for each read; a name in the source is never taken', () => {
    const js = transformPlain(plain(0, `const __default0 = 1; export function C({ icon = <b>i</b> }) { return <p>{icon}{__default0}</p> }`), 'c.tsx')!
    expect(js.code).toContain('const __default_0 = () => (<b>i</b>); return <p>{(props.icon ?? __default_0())}{__default0}</p>')
  })

  it('an awaited default keeps the pattern', () => {
    const body = `export async function C(props) { const { a = await load() } = props; const f = () => a; return <p>{f()}</p> }`
    const js = transformPlain(plain(0, body), 'c.tsx')!
    expect(js.code).toContain('const { a = await load() } = props;')
    expect(js.warnings.map((w) => w.message)).toEqual([
      '[plain] the default of `a` is awaited: props destructuring kept, read once, not live. Await the value in a statement of its own.',
    ])
    if (nativePlain) expect(nativePlain(plain(0, body), 'c.tsx', null)).toMatchObject({ code: js.code, warnings: [{ message: js.warnings[0]!.message }] })
  })

  it.each([
    ['is written', `function C({ a }) { a = 1; return a }`],
    ['is re-declared', `function C({ a }) { var a; return a }`],
    ['is re-bound', `function C({ a = count }) { return [1].map((count) => a) }`],
    ['is awaited', `async function C(props) { const { a = await 1 } = props; return a }`],
    ['is read in the default of another parameter', `function C({ a = [] }, b = a) { return b }`],
    ['is read before it is initialized', `function C({ a = b, b }) { return a }`],
    ['is used above its declaration', `function C(props) { const f = () => a; const { a } = props; return f() }`],
  ])('the diagnose catalog explains a pattern that is kept: a name %s', (reason, body) => {
    const { message } = transformPlain(plain(0, body), 'c.tsx')!.warnings[0]!
    expect(message).toContain(reason)
    expect(diagnoseError(message)?.cause).toContain('its props are read once')
  })

  it('a pattern in the body with a rest leaves a statement of its own', () => {
    const js = transformPlain(plain(0, `function C(props) { const { a, ...rest } = props; return [a, rest] }`), 'c.tsx')!
    expect(js.code).toContain(`const rest = __plainSplitProps(props, ['a'])[1]; return [props.a, rest]`)
  })

  it('`native` writes every default where the prop is read', () => {
    const js = transformPlain(plain(0, `export function C({ a = [], f = () => {} }) { return <p on={f}>{a}</p> }`), 'c.tsx', { native: true })!
    expect(js.code).toContain('export function C(props) { return <p on={(props.f ?? (() => {}))}>{(props.a ?? ([]))}</p> }')
  })

  // A default that reads a binding not yet initialized where JS evaluates it
  // (a later parameter, the pattern's own or a later key, its rest) throws a
  // TDZ ReferenceError when the prop is missing, unless the read is in a
  // function that the default only holds (\`heldBy\`): that one runs later. Pasted
  // at a read site the default would read the initialized binding, so the
  // pattern is kept and the output throws the same error.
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
    // so may a function that anything but a call reaches
    ['a getter that is read', `function C({ a = { get v() { return b } }.v }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a setter that is written', `function C({ a = ({ set v(x) { b } }).v = 1 }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a coercion', `function C({ a = +{ valueOf: () => b } }, b) { return a }\n__o.v = C({}, 1)`],
    ['a comparison', `function C({ a = { valueOf: () => b } > 0 }, b) { return a }\n__o.v = C({}, 1)`],
    ['a template literal', `function C({ a = \`\${{ toString: () => b }}\` }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a spread iterator', `function C({ a = [...{ *[Symbol.iterator]() { yield b } }] }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a spread getter', `function C({ a = { ...{ get v() { return b } } } }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a computed key', `function C({ a = { [{ toString: () => b }]: 1 } }, b) { return a }\n__o.v = C({}, 'B')`],
    // and what another default holds
    ['a closure in an earlier default', `function C({ f = () => b, a = f(), b }) { return a }\n__o.v = C({ b: 'B' })`],
    ['a closure in an earlier default, a later parameter', `function C({ f = () => b, a = f() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure in an object in an earlier default', `function C({ o = { f: () => b }, a = o.f() }, b) { return a }\n__o.v = C({}, 'B')`],
    ['a closure through two more defaults', `function C({ f = () => b, g = () => f(), h = g, a = [h()] }, b) { return a }\n__o.v = C({}, 'B')`],
    ['itself through an earlier default', `function C({ f = () => a, a = f() }) { return a }\n__o.v = C({})`],
    ['a later key as a tag', `function C({ a = <Tag />, Tag = 'b' }) { return <p>{a}</p> }\n__o.v = C({})`],
    ['a nested component, its own later key', `function A({ x }) { const B = ({ y = z, z }) => <i>{y}{x}</i>; return <B z="Z" /> }\n__o.v = A({ x: 1 })`],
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
  // array literal that is, runs later, when the binding is initialized: no
  // TDZ error in JS, so it stays live. Such a default is bound once.
  const DEFERRED: Array<[string, string, string]> = [
    ['a closure reads a later parameter', `function C({ a = () => b }, b) { return a() }\n__o.v = C({}, 'B')`, 'const __default0 = () => b; return (props.a ?? __default0)()'],
    ['a closure reads a later key', `function C({ a = () => c, c }) { return a() }\n__o.v = C({ c: 'C' })`, 'const __default0 = () => props.c; return (props.a ?? __default0)()'],
    ['an IIFE inside a closure', `function C({ a = () => (() => b)() }, b) { return a() }\n__o.v = C({}, 'B')`, 'const __default0 = () => (() => b)(); return (props.a ?? __default0)()'],
    ['an object method', `function C({ a = { m() { return b } } }, b) { return a.m() }\n__o.v = C({}, 'B')`, 'const __default0 = { m() { return b } }; return (props.a ?? __default0).m()'],
    ['a closure in an object literal', `function C({ a = { f: () => b } }, b) { return a.f() }\n__o.v = C({}, 'B')`, 'const __default0 = { f: () => b }; return (props.a ?? __default0).f()'],
    ['a closure in an array literal', `function C({ a = [() => b] }, b) { return a[0]() }\n__o.v = C({}, 'B')`, 'const __default0 = [() => b]; return (props.a ?? __default0)[0]()'],
    ['a closure in a branch', `function C({ a = count ? () => 'no' : () => b }, b) { return a() }\n__o.v = C({}, 'B')`, `computed(() => (count() ? () => 'no' : () => b))`],
    ['a closure in an element', `const Row = ({ onClick }) => onClick\nfunction C({ a = <Row onClick={() => b} /> }, b) { return a() }\n__o.v = C({}, 'B')`, 'const __default0 = () => (<Row onClick={() => b} />)'],
    ['a closure that another default passes on', `function C({ f = () => b, g = f, o = { g } }, b) { return o.g() }\n__o.v = C({}, 'B')`, 'const __default0 = () => b'],
    ['a parameter of a called closure, named like a later one', `function C({ a = [1].map((b) => b)[0] }, b) { return a }\n__o.v = C({}, 'B')`, '[1].map((b) => b)[0]'],
    ['a call inside a closure', `const call = (f) => f()\nfunction C({ a = () => call(() => b) }, b) { return a() }\n__o.v = C({}, 'B')`, 'const __default0 = () => call(() => b); return (props.a ?? __default0)()'],
    ['a component passed to a call', `const wrap = (c) => c\nconst C = wrap(({ a = () => b }, b) => <p>{a()}</p>)\n__o.v = C({}, 'B')`, 'const __default0 = () => b; return (<p>{(props.a ?? __default0)()}</p>)'],
    ['an earlier key', `function C({ c, a = c }) { return a }\n__o.v = C({ c: 'C' })`, '(props.a ?? (props.c))'],
    ['an outer component parameter', `function A({ x }, b) { const B = ({ y = b }) => <i>{y}{x}</i>; return <B /> }\n__o.v = A({ x: 1 }, 'B')`, '(__props.y ?? (b))'],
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

  // A closure passed to a call may also run later: it is kept all the same
  // (read once, with the warning), and the output computes what JS does.
  const KEPT_NO_THROW: Array<[string, string]> = [
    ['a closure passed to an IIFE', `function C({ a = ((f) => f)(() => b) }, b) { return a() }\n__o.v = C({}, 'B')`],
    ['a closure passed to a call that stores it', `const store = (f) => f\nfunction C({ a = store(() => b) }, b) { return a() }\n__o.v = C({}, 'B')`],
  ]
  for (const [label, body] of KEPT_NO_THROW) {
    it(`kept, as JS computes it — ${label}`, () => {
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
      'a default holds an element whose tag is an earlier default: making the element does not run it',
      `export function C({ Tag = () => <b>{x}</b>, icon = <Tag />, x }) { return <p>{icon}{x}</p> }`,
      'const __default0 = () => <b>{props.x}</b>, __default1 = () => (<__plainTag _tag={(props.Tag ?? __default0)} />); return <p>{(props.icon ?? __default1())}{props.x}</p>',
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
