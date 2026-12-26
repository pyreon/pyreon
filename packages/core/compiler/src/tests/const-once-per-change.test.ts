/**
 * Which consts made from props are evaluated once per change for all their readers
 * (`_propConst`), and which are put in where they are read. What a page then does is in
 * `runtime-dom/src/tests/const-once-per-change.test.ts`.
 */
import { createRequire } from 'node:module'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type Native = (code: string, filename: string, ...options: unknown[]) => { code: string }
let native: Native | null = null

try {
  native = createRequire(import.meta.url)('../../native/pyreon-compiler.node').transformJsx
} catch {
  // The JavaScript backend is checked without the optional addon.
}

const MODES = [
  { ssr: false, ssrTemplate: false, templatizeComponentChildren: false },
  { ssr: false, ssrTemplate: false, templatizeComponentChildren: true },
  { ssr: true, ssrTemplate: false, templatizeComponentChildren: true },
  { ssr: true, ssrTemplate: true, templatizeComponentChildren: true },
]

/** The names that are evaluated once: the same in every mode and in both backends, in code that parses. */
function once(source: string): string[] {
  const found = MODES.map((mode) => {
    const { code } = transformJSX_JS(source, 'a.tsx', mode)
    if (native) expect(native(source, 'a.tsx', mode.ssr, null, null, null, mode.ssrTemplate, mode.templatizeComponentChildren).code).toBe(code)
    expect(parseSync('a.tsx', code).errors, code).toEqual([])
    const names = [...code.matchAll(/(\w+)(?:: \w+\[\])? = (?:\/\*.*?\*\/ )?__const\d+\(\)/g)].map((m) => m[1]!)
    expect(code.includes('import { _propConst } from "@pyreon/reactivity";')).toBe(names.length > 0)

    return names
  })
  for (const names of found) expect(names).toEqual(found[0])

  return found[0]!
}

/** A component with `before`, that shows `shown`. */
const component = (before: string, shown: string): string => `function A(props) { ${before}; return <ul>${shown}</ul> }`
const ROWS = '{props.items.map((i) => <li>{r[i]}</li>)}'
const MADE = 'const r = rank(props.items)'

describe('a const that is evaluated once per change', () => {
  it.each([
    ['a call', MADE],
    ['a call with a type', 'const r: Row[] = rank(props.items) as Row[]'],
    ['a method', 'const r = props.items.toSorted()'],
    ['an optional call', 'const r = props.items?.slice(1)'],
    ['a call of a prop with an argument', 'const r = props.rank(1)'],
    ['a tagged template', 'const r = css`a ${props.b}`'],
    ['a call inside of an object', 'const r = { a: rank(props.items), b: 1 }'],
    ['a call in a condition', "const r = props.open ? rank(props.items) : 'x'"],
    ['a comma and comments', 'const r = /* a */ (log(), rank(props.items)) /* b */'],
    ['a call in an if', `if (props.a) { ${MADE}; return <b>${ROWS}</b> }`],
    ['a call with `this` and `arguments`', 'const r = rank.call(this, props.items, arguments)'],
  ])('%s', (_what, made) => {
    expect(once(component(made, ROWS))).toEqual(['r'])
  })

  it.each([
    ['a row with a body', '{props.items.map((i) => { const n = r[i]; return <li>{n}</li> })}'],
    ['a function expression', '{props.items.map(function (i) { return <li>{r[i]}</li> })}'],
    ['an attribute of a row', '{props.items.map((i) => <li class={r[i]}>{i}</li>)}'],
    ['a spread in a row', '{props.items.map((i) => <li {...r}>{i}</li>)}'],
    ['a shorthand in a row', '{props.items.map((i) => <Row of={{ r, i }} />)}'],
    ['a key', '{props.items.map((i) => <li key={r[i]}>{i}</li>)}'],
    ['rows in rows', '{props.items.map((i) => <li>{i.map((x) => <b>{r[x]}</b>)}</li>)}'],
    ['a render prop', '<Table>{(row) => <td>{r[row]}</td>}</Table>'],
    ['a render prop in an attribute', '<Table cell={(row) => r[row]} />'],
    ['<For>', '<For each={r}>{(x) => <li>{r.length - x}</li>}</For>'],
    ['rows in an accessor', '{() => props.items.map((i) => <b>{r[i]}</b>)}'],
    ['a calculation', '{props.items.filter((i) => i > r.length).length}'],
    ['an accessor in a row', '{props.items.map((i) => <b>{() => r[i]}</b>)}'],
  ])('read in %s', (_what, shown) => {
    expect(once(component(MADE, shown))).toEqual(['r'])
  })

  it('a helper of the component reads it', () => {
    expect(once(component(`${MADE}; const row = (i) => <li>{r[i]}</li>`, '{props.items.map(row)}'))).toEqual(['r'])
    expect(once(component(`${MADE}; function row(i) { return <li>{r[i]}</li> }`, '{props.items.map(row)}'))).toEqual(['r'])
  })

  it.each([
    ['a calculation', 'const far = props.items.filter((i) => i > r.length)', '{far.length}'],
    ['a function that calculates', 'const far = (i) => i > r.length', '{props.items.filter(far).length}'],
    ['a calculation in an accessor', 'const far = () => props.items.filter((i) => i > r.length)', '{far().length}'],
  ])('%s in another const reads it', (_what, other, shown) => {
    expect(once(component(`${MADE}; ${other}`, shown))).toEqual(['r'])
  })

  it('what it is made from, through a cheap one too', () => {
    expect(once(component(`${MADE}, max = Math.max(...r), n = 1`, '{r.map((x) => <li>{x / max}</li>)}'))).toEqual(['r', 'max'])
    expect(once(component(`${MADE}; const first = r[0]`, '{props.items.map((i) => <li>{i / first}</li>)}'))).toEqual(['r'])
    expect(once(component(`const own = props.model; const r = rank(own)`, ROWS))).toEqual(['r'])
    expect(once(component(`const [own, rest] = splitProps(props, ['items']); const r = rank(own.items)`, ROWS))).toEqual(['r'])
  })

  it.each([
    ['an arrow', 'const A = (props) => { MADE; return ROWS }'],
    ['a function expression', 'const A = function (props) { MADE; return ROWS }'],
    ['a function with a type', 'const A = ((props) => { MADE; return ROWS }) as ComponentFn'],
    ['a function expression with a type', 'const A = (function (props) { MADE; return ROWS }) satisfies ComponentFn'],
    ['an exported function', 'export default function A(props) { MADE; return ROWS }'],
    ['a default export: an arrow', 'export default (props) => { MADE; return ROWS }'],
    ['a default export: a function', 'export default function (props) { MADE; return ROWS }'],
    ['a default export: an async function', 'export default async function (props) { MADE; await go(); return ROWS }'],
    ['a default export: a lowercase name', 'export default function table(props) { MADE; return ROWS }'],
    ['a default export in brackets', 'export default ((props) => { MADE; return ROWS })'],
    ['a default export with `as`', 'export default ((props) => { MADE; return ROWS }) as ComponentFn'],
    ['a default export with `satisfies`', 'export default (function (props) { MADE; return ROWS }) satisfies ComponentFn'],
    ['a component in a call', 'const A = memo((props) => { MADE; return ROWS })'],
    ['a component in a component', 'function B() { const A = (props) => { MADE; return ROWS }; return <A /> }'],
    ['a component in a test', "it('a', () => { function A(props) { MADE; return ROWS } })"],
    ['a component with a type in a test', "it('a', () => { const A = ((props) => { MADE; return ROWS }) as ComponentFn })"],
    ['an async component, before its await', 'async function A(props) { MADE; await go(); return ROWS }'],
    ['an async component whose helper awaits', 'async function A(props) { const go = async () => { await x() }; MADE; return ROWS }'],
  ])('in %s', (_what, source) => {
    expect(once(source.replace('MADE', MADE).replace('ROWS', `<ul>${ROWS}</ul>`))).toEqual(['r'])
  })

  it('two components have one each', () => {
    const { code } = transformJSX_JS(`${component(MADE, ROWS)}\n${component(MADE, ROWS)}`, 'a.tsx')
    expect(code.match(/__const\d+ = _propConst/g)).toEqual(['__const0 = _propConst', '__const1 = _propConst'])
    expect(once(`${component(MADE, ROWS)}\n${component(MADE, ROWS)}`)).toEqual(['r', 'r'])
  })
})

describe('a const that is put in where it is read', () => {
  it.each([
    ['a member', 'const r = props.items'],
    ['a literal', 'const r = [1, props.a]'],
    ['a condition', "const r = props.a ?? (props.b && 'x')"],
    ['a template string', 'const r = `${props.a} b`'],
    ['String and Number', 'const r = String(props.a) + Number(props.b)'],
    ['a prop that is an accessor', 'const r = props.items()'],
    ['an optional accessor', 'const r = props.items?.()'],
    ['a signal', 'const n = signal(0); const r = props.a + n()'],
    ['a function', 'const r = (i) => rank(props.items, i)'],
  ])('%s', (_what, made) => {
    expect(once(component(made, ROWS))).toEqual([])
  })

  it.each([
    ['directly', '<p class={r.k}>{r.n}</p>'],
    ['in an accessor', '{() => r.length}'],
    ['in a handler', '<button onClick={() => pick(r)}>x</button>'],
    ['in the handler of a row', '{props.items.map((i) => <li onClick={() => pick(r, i)}>{i}</li>)}'],
    ['under a name that the row binds itself', '{props.items.map((r) => <li>{r}</li>)}'],
    ['as the name of a property', '{props.items.map((i) => <li>{i.r}</li>)}'],
    ['in an accessor of its own', '{size}', '; const size = () => r.length'],
    ['in another const', '{size}', '; const size = r.length + 1'],
  ])('read %s', (_what, shown, more = '') => {
    expect(once(component(MADE + more, shown))).toEqual([])
  })

  it.each([
    ['an async component, behind its await', 'async function A(props) { await go(); MADE; return ROWS }'],
    ['an async component, behind a `for await`', 'async function A(props) { for await (const x of xs) use(x); MADE; return ROWS }'],
    ['a block of an async component', 'async function A(props) { if (props.a) { MADE; return ROWS } return null }'],
    ['a generator', 'function* A(props) { MADE; yield ROWS }'],
    ['a function that is no component', 'const cell = (props) => { MADE; return ROWS }'],
    ['a function with a type that is no component', 'const cell = ((props) => { MADE; return ROWS }) as Cell'],
    ['a function in a default export', 'export default () => { const cell = (props) => { MADE; return ROWS }; return cell }'],
    ['a method of a default export', 'export default { cell: (props) => { MADE; return ROWS } }'],
    ['a default export, behind its await', 'export default async (props) => { await go(); MADE; return ROWS }'],
    ['a default export that is a generator', 'export default function* (props) { MADE; yield ROWS }'],
  ])('in %s', (_what, source) => {
    expect(once(source.replace('MADE', MADE).replace('ROWS', `<ul>${ROWS}</ul>`))).toEqual([])
  })
})
