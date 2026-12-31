/**
 * Which elements are built where their JSX stands (`built-here.ts`), as each backend
 * emits it for the client and the server. What the page shows is tested in runtime-dom,
 * `rows-that-count.test.ts`.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type Transform = (source: string, ssr: boolean) => string

const backends: [string, Transform][] = [
  ['JavaScript', (source, ssr) => transformJSX_JS(source, 'a.tsx', { ssr, ssrTemplate: ssr, templatizeComponentChildren: true }).code],
]

try {
  const native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  backends.push(['Rust', (source, ssr) => native.transformJsx(source, 'a.tsx', ssr, null, null, null, ssr, true).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const HEAD = `import { format, track, useThing, memo, list, Card, Kid, T } from './x'\nimport { onMount, Show, useContext } from '@pyreon/core'\nimport { computed, signal } from '@pyreon/reactivity'\n`
const ROW = '<li>{format(n)}</li>'
/** One without a call, that shows what `n` is when it runs. */
const READS = '<li>{() => n}</li>'

/** What the last element of the code does first: read its title, or place its last child. */
const orderIn = (code: string): string[] => {
  const last = code.slice(code.lastIndexOf('_tpl("<ul'))
  const title = last.search(/_setAttr\w*\(__root, "title"/)
  const content = last.search(/(?:_setChild|_setChildAt|_mountSlot|_mountChild|_bindText|bindPolymorphicText)\(/)
  expect(Math.min(title, content)).toBeGreaterThan(0)

  return title < content ? ['title', 'content'] : ['content', 'title']
}

const NOT_SURE = {
  'an imported signal': "import { count } from './x'\nfunction App() { const el = <li>{count()}</li>; return <ul>{el}</ul> }",
  'made by `signal` under another name': "import { signal as state } from '@pyreon/reactivity'\nfunction App() { const s = state(0); const el = <li>{s()}</li>; return <ul>{el}</ul> }",
  'made by a method of the whole module': "import * as P from '@pyreon/reactivity'\nfunction App() { const s = P.signal(0); const el = <li>{s()}</li>; return <ul>{el}</ul> }",
  'made by `signal` of a package that hands it on': "import { signal } from '@pyreon/store'\nfunction App() { const s = signal(0); const el = <li>{s()}</li>; return <ul>{el}</ul> }",
  'made by a `signal` that the file does not import': 'function App() { const s = signal(0); const el = <li>{s()}</li>; return <ul>{el}</ul> }',
  'next to an object that is spread': "import { signal } from '@pyreon/reactivity'\nfunction App(props) { const s = signal(0); const el = <li {...props}>{s()}</li>; return <ul>{el}</ul> }",
  'a function called signal': "import { signal } from './x'\nfunction App() { const s = signal(0); const el = <li>{s()}</li>; return <ul>{el}</ul> }",
}

/** In a component: what it does, and one `<li>`. */
const HERE: [name: string, body: string][] = [
  ['no call in it', `let n = 0; list.map((x) => { n++; return <li>{x}</li> })`],
  ['a signal, and a plain value in another place', 'const s = signal(0); const el = <li title={list.name}>{s()}</li>; return <ul>{el}</ul>'],
  // A list can be changed after the JSX, and a `const` does not keep it from that.
  ['a list', 'const all = [1]; const el = <li>{all}</li>; all.length = 0; return <ul>{el}</ul>'],
  ['a list that nobody changes', 'const el = <li>{list}</li>; return <ul>{el}</ul>'],
  ['a list next to a signal', 'const s = signal(0); const el = <li title={s()}>{list}</li>; return <ul>{el}</ul>'],
  ['a class of a variable', 'const s = signal(0); const el = <li class={list}>{s()}</li>; return <ul>{el}</ul>'],
  ['a property, next to a signal', 'const s = signal(0); const el = <li>{s()} {list.name}</li>; return <ul>{el}</ul>'],
  ['a const with a call', 'const s = signal(0), label = format(1); const el = <li>{s()} {label}</li>; return <ul>{el}</ul>'],
  ['a text that is assigned again', "let unit = 'kg'; const el = <li>{unit}</li>; unit = 'g'; return <ul>{el}</ul>"],
  ['a signal in a built-in', 'const s = signal(0); const el = <li>{String(s())}</li>; return <ul>{el}</ul>'],
  ['a signal that is called with something', 'const s = signal(0); const el = <li>{s(1)}</li>; return <ul>{el}</ul>'],
  ['an object that is spread in a style', 'const s = signal(0); const el = <li style={{ ...list }}>{s()}</li>; return <ul>{el}</ul>'],
  ['a ref with a function', 'let box; const el = <li ref={(it) => (box = it)}>x</li>; return <ul>{el}</ul>'],
  ['a handler of a property', 'const s = signal(0); const el = <li onClick={list.go}>{s()}</li>; return <ul>{el}</ul>'],
  ['a list in a condition', "const s = signal(0); const el = <li>{s() ? list : 'x'}</li>; return <ul>{el}</ul>"],
  ['a list behind a signal', 'const s = signal(0); const el = <li>{s() && list}</li>; return <ul>{el}</ul>'],
  ['a list in a list', 'const s = signal(0); const el = <li>{[s(), list]}</li>; return <ul>{el}</ul>'],
  ['a variable with a sign', 'const s = signal(0); const el = <li title={-list}>{s()}</li>; return <ul>{el}</ul>'],
  ['a name in an object that is not known', 'const s = signal(0); const el = <li style={{ [list]: 1 }}>{s()}</li>; return <ul>{el}</ul>'],
  ['a text that is declared twice', "var unit = 'kg'; if (list) { var unit = format(1) } const el = <li>{unit}</li>; return <ul>{el}</ul>"],
  ['a const that shows a list', 'const b = [<b>{list}</b>]; const el = <li>{b}</li>; return <ul>{el}</ul>'],
  ['a statement that calls an import, in a row', `list.map((n) => { track(n); return ${ROW} })`],
  ['a method of a signal, in a row', `const s = signal(0); list.map((n) => { s.set(n); return ${ROW} })`],
  ['a const with a function of another module', `list.map((n) => { const x = track(n); return ${ROW} })`],
  ['a condition with one', `list.map((n) => { if (!track(n)) return null; return ${ROW} })`],
  ['a const with a method of another module', `list.map((n) => { const x = Card.track(n); return ${ROW} })`],
  ['a function of the file that calls one', `const label = (n) => track(n); list.map((n) => { const x = label(n); return ${ROW} })`],
  ['a function of another module below it that is given what it reads', 'const s = { n: 1 }; const el = <li>{format(s.n)}</li>; const x = track(s); return <ul>{el}</ul>'],
  ['below it in what the component returns', `let n = 0; return () => { const el = ${ROW}; n++; return el }`],
  ['one half of a condition', `const seen = []; list.map((n) => { n && seen.push(n); return <li>{format(seen)}</li> })`],
  ['an await', `async () => { for (const n of list) { await track(n); rows.push(${ROW}) } }`],
  ['delete', `const o = {}; list.map((n) => { delete o.a; return <li>{format(o)}</li> })`],
  ['below the row, in a round', `let label = ''; list.map((n) => { const el = <li>{format(label)}</li>; label = n; return el })`],
  ['a variable of the round that changes below', `list.map((n) => { let l = n; const el = <li>{format(l)}</li>; l = 1; return el })`],
  ['a template literal with a tag', 'let n = 0; list.map(() => { n++; return <li>{format`${n}`}</li> })'],
  ['new', 'let n = 0; list.map(() => { n++; return <li>{new Date(n)}</li> })'],
  ['a function in it', 'let n = 0; list.map(() => { n++; return <li>{() => n}</li> })'],
  // Nobody knows what these do, or when.
  ['a hook below it', `const n = 1; const el = ${ROW}; useThing(n); return <ul>{el}</ul>`],
  ['a function of the file, whatever it does', `const twice = (n) => n * 2; list.map((n) => { const x = twice(n); return ${ROW} })`],
  ['a class of another module', `list.map((n) => { new Card(n); return ${ROW} })`],
  ['a template literal with a tag above it', `list.map((n) => { track\`${'${n}'}\`; return ${ROW} })`],
  ['a function under another name given to map()', `list.map((n) => { const x = n.map(track); return ${ROW} })`],
  ['a helper', `const row = (n) => { const el = ${ROW}; return el }; return <ul>{list.map(row)}</ul>`],
  ['a function of a table', `const cells = { a: (n) => { const el = ${ROW}; return el } }; return <ul>{list.map((n) => cells[n](n))}</ul>`],
  ['a function in an object given to a component', `const of = { row: (n) => { const el = ${ROW}; return el } }; return <Card of={of} />`],
  ['a function in a component that may call it at any time', `return <Card>{(n) => { const el = ${ROW}; return el }}</Card>`],
  ['finally', `const s = { n: 1 }; try { const el = <li>{format(s.n)}</li>; return <ul>{el}</ul> } finally { s.n++ }`],
  ['another variable that is the same object', `const s = { n: 1 }, t = s; const el = <li>{format(s.n)}</li>; t.n++; return <ul>{el}</ul>`],
  ['the call that stores it', `const put = (el) => rows.push(el); list.map((n) => put(${ROW}))`],
  ['a function of the component that is called below', `let n = 0; const count = () => { n++ }; const el = ${ROW}; count(); return <ul>{el}</ul>`],
  // It has a call of its own. That is enough, whatever is around it.
  ['only consts', `list.map((n) => { const x = n + 1, y = n.a.b; return <li>{format(x, y)}</li> })`],
  ['an own call in a handler and one outside', `const el = <li onClick={() => format(1)}>{format(2)}</li>; return <ul>{el}</ul>`],
  ['a method of an import', `const el = <li>{Card.label()}</li>; return <ul>{el}</ul>`],
  ['a function of the file', `const label = () => 'a'; const el = <li title={label()}>x</li>; return <ul>{el}</ul>`],
  ['a call in a function in it', `const el = <li>{() => format(1)}</li>; return <ul>{el}</ul>`],
  ['the context', `const el = <li>{useContext(T)}</li>; return <ul>{el}</ul>`],
  ['a prop that is called', `return null }; const Row = (props) => { const el = <li>{props.label()}</li>; return <ul>{el}</ul> }; { `],
  ['an assignment', `let n = 0; const el = <li>{n++}</li>; return <ul>{el}</ul>`],
  ['a prop of a component of the framework', `return <Show when={list} fallback={${ROW}}>a</Show>`],
  ['hooks of the framework below it', `const n = 1; const el = ${ROW}; onMount(() => {}); return <ul>{el}</ul>`],
  // It has none, and shows a value that can change: next to a signal, or in a function.
  ['a value next to a signal, that changes below', `let n = 0; const s = signal(0); const el = <li>{n * s()}</li>; n = 2; return <ul>{el}</ul>`],
  ['one in a string with a signal, in a round', `let n = 0; const s = signal(0); list.map(() => { n++; return <li>{\`${'${n} ${s()}'}\`}</li> })`],
  ['a value of another module in a function, and a call below', `const el = <li>{() => Card.total}</li>; track(1); return <ul>{el}</ul>`],
  ['a call in an element below it', `const el = <li>{() => Card.total}</li>, b = <b>{track(1)}</b>; return <ul>{el}{b}</ul>`],
  ['a component that is given to a call', `return null }; const Row = (p) => { const el = <li>{() => p.n}</li>; return el }; list.map(Row); { `],
  // A function in it can show anything, however little stands around it.
  ['only consts, in a function', `list.map((n) => { const x = n + 1; return <li>{() => x}</li> })`],
  ['consts with built-in calls', `list.map((n) => { const x = n.name.trim(), y = Math.max(n, 1), z = String(n), w = n.l.map((q) => q.a); return <li>{() => [x, y, z, w.length]}</li> })`],
  ['a const with a signal', `const s = signal(0), c = computed(() => 1); list.map((n) => { const x = s(), y = c(); return <li>{() => x + y}</li> })`],
  ['a call in an accessor', `const row = () => { const x = track(1); return <li>{() => x}</li> }; return row`],
  ['a call in what the component returns', `return () => { const x = track(1); return <li>{() => x}</li> }`],
  ['a value next to a signal, that nothing changes', `const n = list.total; const s = signal(0); const el = <li>{n * s()}</li>; return <ul>{el}</ul>`],
  ['only variables of the round, above', `list.map((n) => { let l = ''; if (n) l = 'x'; const all = []; all.push(l); return <li>{() => l + all}</li> })`],
  ['the statement that stores it', `const out = []; for (const n of list) out.push(${READS})`],
  ['a function, and hooks of the framework below it', `const n = 1; const el = ${READS}; onMount(() => {}); return <ul>{el}</ul>`],
  ['a list that only collects', `const seen = []; list.map((n) => { n && seen.push(n); return ${READS} })`],
  ['a variable that only the component writes', `let last = ''; list.map((n) => { const el = ${READS}; last = n; return el })`],
  ['a function given to a component that mounts it', `return <Show when={list}>{() => { const el = ${READS}; return el }}</Show>`],
  ['a component in memo()', `return null }; const Row = memo((p) => { const el = <li>{() => p.n}</li>; return el }); { `],
  ['an assignment above it', `let n = 1; n = 2; const el = ${READS}; return <ul>{el}</ul>`],
  ['an assignment in a function', `let n = 1; const el = ${READS}; const go = () => { n = 2 }; return <ul onClick={go}>{el}</ul>`],
  ['what the component returns before it', `let n = 1; if (list) return <Card icon={${READS}} />; n = 2; return null`],
  // What looks like a signal and is none, or can be another one by then.
  ['a computed', 'const c = computed(() => list.total); const el = <li>{c()}</li>; return <ul>{el}</ul>'],
  ['a computed next to a signal', 'const s = signal(0), c = computed(() => list.total); const el = <li title={s()}>{c()}</li>; return <ul>{el}</ul>'],
  ['a signal that is assigned again', 'let s = signal(0); const go = () => { s = signal(1) }; const el = <li onClick={go}>{s()}</li>; return <ul>{el}</ul>'],
  ['a signal that is taken out of a list', 'let s = signal(0); [s] = list; const el = <li>{s()}</li>; return <ul>{el}</ul>'],
  ['a function called signal', 'const make = (signal) => { const s = signal(0); const el = <li>{s()}</li>; return el }; return <ul>{make(track)}</ul>'],
  ['a signal in a const', 'const s = signal(0), t = s; const el = <li>{t()}</li>; return <ul>{el}</ul>'],
  ['a signal of a prop', 'return null }; const Row = (props) => { const el = <li>{props.s()}</li>; return <ul>{el}</ul> }; { '],
  // One that is, and more than a read of it.
  ['a property of what is in a signal', 'const s = signal({ a: 1 }); const el = <li>{s().a}</li>; return <ul>{el}</ul>'],
  ['peek()', 'const s = signal(0); const el = <li>{s.peek()}</li>; return <ul>{el}</ul>'],
  ['a signal that is written there', 'const s = signal(0); const el = <li>{s.set(1)}</li>; return <ul>{el}</ul>'],
  ['a handler that a call makes', 'const s = signal(0); const el = <li onClick={track(1)}>{s()}</li>; return <ul>{el}</ul>'],
  ['a method that changes a list', 'const rest = [1, 2], s = signal(0); const el = <li title={s()}>{rest.pop()}</li>; return <ul>{el}</ul>'],
  ['a signal in a function', 'const s = signal(0); const el = <li>{() => s()}</li>; return <ul>{el}</ul>'],
]

/** Only signals of the file, or a place where every element waits, as in 0.59. */
const LATE: [name: string, body: string][] = [
  ['a signal, and a ref', 'const s = signal(0), box = { current: null }; const el = <li ref={box}>{s()}</li>; return <ul>{el}</ul>'],
  ['a text in a const', "const s = signal(0), unit = 'kg'; const el = <li>{s()} {unit}</li>; return <ul>{el}</ul>"],
  ['operators', "const s = signal(0); const el = <li class={s() > 1 ? 'a' : 'b'} style={{ color: s() && 'red' }}>{`${s()} kg`}{!s()}</li>; return <ul>{el}</ul>"],
  ['nothing', 'const s = signal(0); const el = <li title={undefined} style={{ color: undefined }}>{s()}{null}</li>; return <ul>{el}</ul>'],
  ['an element in a const', 'const s = signal(0); const b = <b>{s()}</b>; const el = <li>{b}</li>; return <ul>{el}</ul>'],
  ['a component with a property', 'const el = <li><Kid name={list.name} item={list} onClick={() => format(1)}/></li>; return <ul>{el}</ul>'],
  ['only a signal', `const s = signal(0); list.map((n) => { track(n); return <li>{s()}</li> })`],
  ['two signals', 'const s = signal(0), t = signal(1); const el = <li title={s()}>{t()} of {s()}</li>; return <ul>{el}</ul>'],
  ['a signal in an attribute, and a call below', `const s = signal(0); const el = <li title={s()}>x</li>; track(1); return <ul>{el}</ul>`],
  ['a signal in an element in it', 'const s = signal(0); const el = <li><b>{s()}</b></li>; return <ul>{el}</ul>'],
  ['a signal, and a handler', 'const s = signal(0); const el = <li onClick={() => track(s())}>{s()}</li>; return <ul>{el}</ul>'],
  ['a signal, and a handler with a name', 'const s = signal(0); const go = () => track(1); const el = <li onClick={go}>{s()}</li>; return <ul>{el}</ul>'],
  ['only a handler', `let n = 0; list.map(() => { n++; return <li onClick={() => format(n)}>x</li> })`],
  ['a key', `let n = 0; list.map((x) => { n++; return <li key={x}>{format(n)}</li> })`],
  ['the content of a component', `let n = 0; list.map(() => { n++; return <Card>${ROW}</Card> })`],
  ['a fragment in the content of a component', `let n = 0; list.map(() => { n++; return <Card><>${ROW}</></Card> })`],
  ['next to a component, in the content of a component', `let n = 0; list.map(() => { n++; return <Card><div><Kid/>${ROW}</div></Card> })`],
  ['a prop, with a component in it', 'return <Card icon={<li><b>{format(1)}</b><Kid/></li>}/>'],
  ['a child of a fragment', `let n = 0; list.map(() => { n++; return <>${ROW}</> })`],
]

describe.each(backends)('an element that calls something (%s)', (_, transform) => {
  const emitted = (body: string, ssr: boolean): string =>
    transform(`${HEAD}function App(props) { const rows = []; ${body} }`, ssr)

  it.each(HERE)('is built where it stands: %s', (_what, body) => {
    expect(emitted(body, false)).toMatch(/_tpl\("<li[^]*?\}\)/)
    expect(emitted(body, false)).not.toMatch(/\}, 1[,)]/)
    expect(emitted(body, true)).toContain('_ssr(["<li')
    expect(emitted(body, true)).not.toContain('_ssrDeferred(')
  })

  it.each(LATE)('waits for its mount: %s', (_what, body) => {
    expect(emitted(body, false)).toMatch(/\}, 1[,)]/)
  })

  it('waits for its mount: only text', () => {
    expect(emitted('const el = <li title="a">b</li>; return <ul>{el}</ul>', false)).toContain('() => null, 1)')
  })

  it('waits only when a component in it does not show a list, or one in a prop', () => {
    const late = (kid: string): boolean => /<li[^]*?\}, 1[,)]/.test(emitted(`const el = <li>${kid}</li>; return <ul>{el}</ul>`, false))
    expect(['<Kid>text</Kid>', '<Kid all={list}/>', '<Kid><b>text</b></Kid>'].map(late)).toEqual([true, true, true])
    expect(['<Kid>{list}</Kid>', '<Kid all={format(1)}/>', '<Kid all={props.all}/>', '<Kid>{() => 1}</Kid>', '<>{list}</>'].map(late)).toEqual([false, false, false, false, false])
  })

  it('is built where it stands: what is not surely a signal of the file', () => {
    for (const [name, source] of Object.entries(NOT_SURE)) {
      expect(transform(source, false), name).toContain('_tpl("<li')
      expect(transform(source, false), name).not.toMatch(/\}, 1[,)]/)
    }
  })

  // Rust once built these at once: only JavaScript knew that the spread keeps the `<p>` from being a template.
  it.each([
    ['a call', '{...{ title: format(1) }}'],
    ['a property', '{...props.rest}'],
    ['an object', '{...list}'],
    ['a fixed text', '{...{ title: "a" }}'],
  ])('waits behind an element with a spread, in a fragment that is a root: %s', (_what, spread) => {
    const parts = `<><p ${spread}>t</p><b>x</b><a>y</a><i title={useThing()}>z</i></>`
    for (const body of [`return ${parts}`, `return <Show><For each={list} by={(k) => k}>{(k) => ${parts}}</For></Show>`]) {
      const code = emitted(body, false)
      expect(code).toContain('_tpl("<b>x</b>", () => null, 1)')
      expect(code).toContain('_tplNs("<a>y</a>", () => null, 65)')
      expect(code).toMatch(/_tpl\("<i>z<\/i>"[^]*?\}, 1\)/)
    }
  })

  it('is built at once behind a template, in a fragment that is a root', () => {
    expect(emitted('return <><p title={format(1)}>t</p><b>x</b><a>y</a></>', false)).toMatch(/_tpl\("<b>x<\/b>", \(\) => null, 8\)[^]*_tplNs\("<a>y<\/a>", \(\) => null, 72\)/)
  })

  it.each([
    ['in a row', `let n = 0; list.map(() => { n++; return <>${ROW}</> })`, '{_ssr(["<li>", "</li>"], _escSole(_ssrRows(format(n))))}'],
    ['behind a component', `return <><Kid/>${ROW}</>`, '{_ssr(["<li>", "</li>"], _escSole(_ssrRows(format(n))))}'],
    // Known limit, as in 0.59: `Card` can hide it until there is something to read, and it is read here.
    ['in the content of a component', `return <Card><>${ROW}</></Card>`, '{_ssr(["<li>", "</li>"], _escSole(_ssrRows(format(n))))}'],
    // A function runs here too.
    ['with a function', 'const el = <><li>{() => format(1)}</li></>; return <Card>{el}</Card>', '{_ssr(["<li>", "</li>"], _escSole(() => format(1)))}'],
    ['with a function and a call', 'const el = <><li title={() => format(1)}>{format(2)}</li></>; return <Card>{el}</Card>', '{_ssr(["<li", ">", "</li>"], _ssrAttrGen("title", () => format(1)), _escSole(_ssrRows(format(2))))}'],
    ['with a plain value, in the content of a component', 'return <Card><><li>{list.name}</li></></Card>', '{_ssr(["<li>", "</li>"], _escSole(list.name))}'],
    ['without anything to read, in the content of a component', 'return <Card><><li>x</li></></Card>', '{_ssr(["<li>x</li>"])}'],
  ])('is rendered on the server where it stands, in a fragment: %s', (_what, body, html) => {
    expect(emitted(body, true)).toContain(html)
    expect(emitted(body, true)).not.toContain('_ssrDeferred(')
  })

  it('leaves the values of the JSX in it as arguments, for hydration', () => {
    const body = 'const s = { a: 1 }; const el = <li title={s.a}>{format(s)}</li>; s.a = 2; rows.push(el)'
    expect(emitted(body, false)).toMatch(/\(\(__v0\) => _tpl\([^]*\}\)\)\(s\.a\)/)
    expect(emitted(body, true)).toContain('_ssr(["<li", ">", "</li>"], _ssrAttrGen("title", s.a)')
  })

  // When a page is hydrated, `all` are built where they are placed, and their calls run then.
  it.each([
    ['a call', '<ul title={format(list)}>{all}</ul>'],
    ['a built-in call', "<ul title={ids.join('-')}>{all}</ul>"],
    ['a list that is turned', '<ul title={format(list)}>{all.reverse()}</ul>'],
    ['a condition', '<ul title={format(list)}>{list ? all : null}</ul>'],
    ['next to another element', '<ul title={format(list)}><b>x</b>{all}</ul>'],
    ['made by a function of the component', '<ul title={format(list)}><b>x</b>{list.map(one)}</ul>'],
  ])('is placed before the attribute around it is read: %s', (_what, jsx) => {
    const code = emitted(`const ids = [1]; const one = (n) => ${ROW}; const all = list.map((n) => ${ROW}); return ${jsx}`, false)
    expect(orderIn(code)).toEqual(['content', 'title'])
  })

  it.each([
    ['only signals above it', "const s = signal(0); const all = list.map((n) => <li>{s()}</li>); return <ul title={format(list)}><b>x</b>{all}</ul>"],
    ['no element above it has a call', "const all = list.map((n) => <li>{n}</li>); return <ul title={format(list)}><b>x</b>{all}</ul>"],
    ['it places no value', `const all = list.map((n) => ${ROW}); return <ul title={format(list)}><Kid/></ul>`],
    ['the element with a call is in another component', `return null }; const Row = () => { const el = ${ROW}; return <p>{el}</p> }; const Page = () => { const all = list; return <ul title={format(list)}><b>x</b>{all}</ul> }; { `],
  ])('leaves an attribute in the order of the page: %s', (_what, body) => {
    const code = emitted(body, false)
    expect(orderIn(code)).toEqual(['title', 'content'])
  })
})
