/**
 * When the plain values of an element are read that is built where it is mounted, and
 * how they get to it (`taken-values.ts`). What the page shows is tested in runtime-dom,
 * `late-elements.test.tsx`; here is what each backend emits, and that both agree.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type Transform = (source: string, ssr: boolean) => string

const javascript: Transform = (source, ssr) => transformJSX_JS(source, 'a.tsx', { ssr, ssrTemplate: ssr, templatizeComponentChildren: true }).code
const backends: [string, Transform][] = [['JavaScript', javascript]]

try {
  const native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  backends.push(['Rust', (source, ssr) => native.transformJsx(source, 'a.tsx', ssr, null, null, null, ssr, true).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

/** `n` and `i` are assigned again, `x` is a signal and `s` a store. */
const app = (jsx: string): string => `import { signal } from '@pyreon/reactivity'
const x = signal(0); const s = createStore({}); const box = { current: null }
function App(props) { let n = 0, i = 0; const path = ['a']; const el = ${jsx}; n++; i++; return <main>{el}</main> }`

/**
 * An element in a `const`: the JSX, and the values that are taken there. It is built there too
 * (`built-here.ts`). They are handed over all the same, because a page that is hydrated builds
 * the element where it is placed.
 */
const AT_JSX: [name: string, jsx: string, values: string][] = [
  ['a variable', '<p>{n}</p>', 'n'],
  ['a property', '<p>{s.a}</p>', 's.a'],
  ['two, in the order of the source', '<p title={n}>{s.a}</p>', 'n, s.a'],
  ['two in one text', '<p>{n}. {s.a}</p>', 'n, s.a'],
  ['a variable as an index', '<p>{s.rows[i].t}</p>', 's.rows[i].t'],
  ['a built-in method', '<p title={path.join("/")}>{n}</p>', 'path.join("/"), n'],
  ['the length of an array made here', '<p title={path.length}>{n}</p>', 'path.length, n'],
  ['next to a signal', '<p title={n}>{x()}</p>', 'n'],
  ['next to a signal in one text', '<p>{n} {x()}</p>', 'n'],
]

/** With a component in it: its element is made where the JSX stands. The server makes it when it renders the element. */
const COMPONENTS: [name: string, jsx: string, values: string, waits: boolean][] = [
  ['with a property', '<p title="a"><Row n={s.a} /></p>', '<Row n={s.a} />', true],
  ['next to a signal', '<p title={x()}><Row n={n} /></p>', '<Row n={n} />', true],
  ['next to a variable', '<p title={n}><Row n={s.a} /></p>', 'n, <Row n={s.a} />', false],
]

/** A value in front of the first call or change is handed over; what comes behind is read in order. */
const BUILT_HERE: [name: string, jsx: string, values: string, inOrder: string][] = [
  ['an assignment', '<p title={s.b}>{n !== s.a && (n = s.a)}</p>', 's.b', 'n !== s.a && (n = s.a)'],
  ['a method that changes an array', '<p title={s.b}>{path.push("b")}</p>', 's.b', 'path.push("b")'],
  ['a call', '<p title={s.b}>{x.peek()}</p>', 's.b', 'x.peek()'],
  ['a value behind a call', '<p title={s.b}><b>{x.peek()}</b><i>{s.a}</i></p>', 's.b', 's.a'],
]

/** Where the element stands: are its values taken at the JSX, or read when it is built? */
const WHERE: [name: string, code: string, isTaken: boolean][] = [
  ['a const', 'const el = <p>{s.a}</p>', true],
  ['an array', 'const els = [<p>{s.a}</p>]', true],
  ['a row without a key', 'xs.map((x) => <p>{x.a}</p>)', true],
  ['in a condition', '<Card>{yes && <p>{s.a}</p>}</Card>', true],
  ['in braces', '<Card>{<p>{s.a}</p>}</Card>', true],
  ['a prop', '<Card head={<p>{s.a}</p>} />', true],
  ['in a function that a component gets', '<Card>{() => <p>{s.a}</p>}</Card>', true],
  ['a row with a key', 'xs.map((x) => <p key={x.id}>{x.a}</p>)', false],
  ['a child of a component', '<Card><p>{s.a}</p></Card>', false],
  ['one of two children', '<Card><p>{s.a}</p><i /></Card>', false],
  ['in a fragment', '<Card><><p>{s.a}</p></></Card>', false],
  ['a member as the component', '<ui.Card><p>{s.a}</p></ui.Card>', false],
]

interface Row {
  /** Above the loop, in the loop above the JSX, and below the loop. */
  above: string
  change: string
  jsx: string
  below?: string
}

const rows = ({ above, change, jsx, below = '' }: Row): string =>
  `const s = createStore({ rows: [] })\nexport function App(props) { ${above}; const rows = s.rows.map((r) => { ${change}; return ${jsx} }); ${below}; return <ul>{rows}</ul> }`

/** Read when they are built, except for what the loop around the JSX counts: the row, and what is handed to it. */
const COUNTERS: [name: string, row: Row, values: string][] = [
  ['`n++`', { above: 'let n = 0', change: 'n++', jsx: '<li key={r.id}>{n}</li>' }, 'n'],
  ['in a child of a component', { above: 'let n = 0', change: 'n++', jsx: '<Card><li>{n}</li></Card>' }, 'n'],
  ['in an expression', { above: 'let n = 0', change: 'n++', jsx: '<li key={r.id}>{n % 2 ? "odd" : "even"}</li>' }, 'n % 2 ? "odd" : "even"'],
  ['a sum in an object', { above: 'const sum = { q: 0 }', change: 'sum.q += r.q', jsx: '<li key={r.id}>{sum.q}</li>' }, 'sum.q'],
  ['an array', { above: 'const seen = []', change: 'seen.push(r.id)', jsx: '<li key={r.id}>{seen.length}</li>' }, 'seen.length'],
  ['with something that can change: only the counter', { above: 'let n = 0', change: 'n++', jsx: '<li key={r.id}>{n + r.t}</li>' }, '((n) => () => (n + r.t))(n)'],
  ['an object with a store, in a keyed row: all of it', { above: 'const sum = { q: 0 }', change: 'sum.q += r.q', jsx: '<li key={r.id}>{sum.q * r.p}</li>' }, 'sum.q * r.p'],
  ['the prop of a component in the row', { above: 'let n = 0', change: 'n++', jsx: '<li key={r.id}><Row n={n} /></li>' }, '((n) => () => (<Row n={n} />))(n)'],
  ['the store next to it is read when it is built', { above: 'let n = 0', change: 'n++', jsx: '<li key={r.id} title={r.t}>{n}</li>' }, 'n'],
  ['a component next to it', { above: 'let n = 0', change: 'n++', jsx: '<li key={r.id} title={n}><Row t={r.t} /></li>' }, 'n, () => (<Row t={r.t} />)'],
]

/** Another function can change it, or the compiler cannot tell. Then it is read when the row is built. */
const NO_COUNTERS: [name: string, row: Row][] = [
  ['nothing changes it', { above: 'let n = 0', change: 'log(1)', jsx: '<li key={r.id}>{n}</li>' }],
  ['a handler changes it too', { above: 'let n = 0; const reset = () => { n = 0 }', change: 'n++', jsx: '<li key={r.id}>{n}</li>' }],
  ['a helper function counts', { above: 'let n = 0; const next = () => { n++ }', change: 'next()', jsx: '<li key={r.id}>{n}</li>' }],
  ['the JSX counts', { above: 'let n = 0', change: 'n++', jsx: '<li key={r.id} title={n++}>{n}</li>' }],
  ['assigned by a destructuring', { above: 'let n = 0', change: '[n] = [r.q]', jsx: '<li key={r.id}>{n}</li>' }],
  ['the object is handed to a function', { above: 'const sum = { q: 0 }', change: 'sum.q++; log(sum)', jsx: '<li key={r.id}>{sum.q}</li>' }],
  ['the object has a second name', { above: 'const sum = { q: 0 }; const all = sum', change: 'sum.q++', jsx: '<li key={r.id}>{sum.q}</li>' }],
  ['a method of its own', { above: 'const sum = { q: 0, add() { this.q++ } }', change: 'sum.q++; sum.add()', jsx: '<li key={r.id}>{sum.q}</li>' }],
  ['the object comes from somewhere else', { above: 'const sum = props.sum', change: 'sum.q++', jsx: '<li key={r.id}>{sum.q}</li>' }],
  ['what is in the object can be of somebody else', { above: 'const sum = { in: props.sum }', change: 'sum.in.q++', jsx: '<li key={r.id}>{sum.in.q}</li>' }],
  ['the array and the variable both change', { above: 'let seen = []', change: 'seen.push(r); seen = []', jsx: '<li key={r.id}>{seen.length}</li>' }],
  ['an object with a store, in a child of a component', { above: 'const sum = { q: 0 }', change: 'sum.q += r.q', jsx: '<Card><li>{sum.q * r.p}</li></Card>' }],
  ['the variable of the round', { above: '', change: 'let n = 0; n++', jsx: '<li key={r.id}>{n}</li>' }],
  ['it changes below the loop as well', { above: 'let n = 0; const later = () => { n = 5 }', change: 'n++', jsx: '<li key={r.id}>{n}</li>', below: 'n = 6' }],
]

const EXPORTED = 'export let n = 0\nexport function App(p) { return <ul>{p.rows.map((r) => { n++; return <li key={r.id}>{n}</li> })}</ul> }'
const ONCE = 'function App() { let n = 5; const el = <Card><p>{n}</p></Card>; n = 6; return el }'

const VALUES = ['n', 'n++', '(n = s.a)', 's.a && (n = s.a)', '[n] = [s.a]', 'delete s.a', 'path.push(s.a)', '() => { n = s.a }', '() => n', 's.a', 's?.a.b', 's[n]', '`${s.a} px`', 'path.length', 'path.join(n)', 'box.current', 'box["current"]', 'n in s', '{ ...s }', '{ n, [n]: s.a }', '(s as any).a', 'n!', 'n ? s.a : i', 'String(s.a)', 'sig()', '() => handlers[n]()', '() => { again: for (;;) { break again } }', '({ n }) => n', 'class { n = 1; m() {} }', 'this.a', 'props.a', '<b title={s.a}>{n}</b>', '<Row n={n} pick={() => i} a={s.a} />', '<ui.Tag n={n}>{s.a}</ui.Tag>', '<Row {...s.a} n={n} />', '<Row head={<b>{s.a}</b>}>{n && <i>{s.b}</i>}</Row>', 'n ? <b>{s.a}</b> : <Row n={n} />', 'sig() && <Row n={s.a} m={n} />', 'xs.map((x) => <li key={x.id}>{n}. {x.t}</li>)']

describe.each(backends)('plain values of an element that is built at its mount (%s)', (_name, transform) => {
  it.each(AT_JSX)('taken where the JSX stands: %s', (_what, jsx, values) => {
    const call = `const el = ((${values.split(', ').length > 1 ? '__v0, ' : '__v0) => _tpl('}`
    expect(transform(app(jsx), false)).toContain(call)
    expect(transform(app(jsx), false)).toContain(`}))(${values}); n++`)
    expect(transform(app(jsx), true)).toMatch(/const el = _ssr\(\["<p/)
  })

  it.each(COMPONENTS)('a component: its element is made where the JSX stands: %s', (_what, jsx, values, waits) => {
    expect(transform(app(jsx), false)).toContain(`${waits ? '}, 1))' : '}))'}(${values}); n++`)
    expect(transform(app(jsx), true)).toMatch(/const el = _ssrDeferred\(\(\) => _ssr\(\["<p[^]*\)\); n\+\+/)
    expect(transform(app(jsx), true)).not.toContain('__v0')
  })

  it.each(BUILT_HERE)('taken in front of the first call, with an element that is built where it stands: %s', (_what, jsx, values, inOrder) => {
    const code = transform(app(jsx), false)
    expect(code).toContain(`const el = ((__v0) => _tpl(`)
    expect(code).toContain(`}))(${values}); n++`)
    expect(code.slice(0, code.indexOf('}))('))).toContain(inOrder)
    expect(transform(app(jsx), true)).toMatch(/const el = _ssr\(\["<p/)
  })

  it.each(WHERE)('%s', (_what, code, isTaken) => {
    for (const ssr of [false, true]) {
      const out = transform(code, ssr)
      expect(out).toContain(ssr && !out.includes('_ssr(') ? '<p key' : ssr ? '_ssr(' : '_tpl("<p></p>"')
      // The server renders an element that is built where it stands at once.
      expect(out.includes('__v0'), out).toBe(isTaken && !ssr)
      if (isTaken) expect(out).not.toContain('_ssrDeferred(')
    }
  })

  it('a tag without children is no template on the client, and the server reads its values when it is shown', () => {
    expect(transform('<Card><img alt={s.a} /></Card>', false)).toBe('<Card><img alt={s.a} /></Card>')
    // `Card` can hide it until there is an `s.a`.
    expect(transform('<Card><img alt={s.a} /></Card>', true)).toContain('<Card>{_ssrDeferred(() => _ssr(["<img"')
  })

  it('an only child without values has nothing to wait for on the server', () => {
    expect(transform('<Card><p>x</p></Card>', true)).toContain('<Card>{_ssr(["<p>x</p>"])}</Card>')
    expect(transform('<Card><p>{s.a}</p></Card>', true)).toContain('<Card>{_ssrDeferred(() => _ssr(["<p>", "</p>"], _escSole(s.a)))}</Card>')
  })

  it.each(COUNTERS)('a counter: %s', (_what, row, values) => {
    const code = transform(rows(row), false)
    expect(code).toContain(`))(${values})`)
    expect(code.split('__v0) =>').length + code.split('__v0, __v1) =>').length, code).toBe(3)
  })

  it.each(NO_COUNTERS)('no counter: %s', (_what, row) => {
    expect(transform(rows(row), false)).toMatch(/_tpl\("<li>/)
    expect(transform(rows(row), false)).not.toContain('__v')
  })

  it('no counter: a variable that the module exports, or one that changes once', () => {
    for (const code of [EXPORTED, ONCE]) {
      expect(transform(code, false)).toContain('_tpl(')
      expect(transform(code, false)).not.toContain('__v')
    }
  })

  it.each(VALUES)('the same text from both backends: %s', (value) => {
    const row = { above: 'let n = 0, i = 0, q; const path = []', change: 'n++; i += r.q; path.push(r.id)', jsx: `<li key={r.id} title={${value}}>{n} {${value}}</li>` }
    for (const source of [
      app(`<p title={${value}}>{n} {s.b}</p>`), app(`<p>{${value}} {n}</p>`), app(`<Card><p title={i}><i>{${value}}</i>{s.a}</p></Card>`), rows(row),
    ]) {
      for (const ssr of [false, true]) expect(transform(source, ssr)).toBe(javascript(source, ssr))
    }
  })
})
