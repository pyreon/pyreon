/**
 * `variable-read-once` and `variable-read-late`: a variable that a component reads in
 * its JSX and that changes later. The page never shows the later value, or shows only
 * the last one, and nothing fails. So the compiler says it, with the same text from
 * both backends.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'
import { transformJSX_JS } from '../jsx'
import { transformPlain } from '../plain'

type Transform = (source: string) => { message: string; line: number; column: number; code: string }[]

const compileInJs = (source: string) => transformJSX_JS(source, 'a.tsx', { templatizeComponentChildren: true })

const backends: [name: string, warnings: Transform, code: (source: string) => string][] = [
  ['JavaScript', (source) => compileInJs(source).warnings, (source) => compileInJs(source).code],
]

try {
  const native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string; warnings: ReturnType<Transform> }
  }
  const compileInRust = (source: string) => native.transformJsx(source, 'a.tsx', false, null, null, null, false, true)
  backends.push(['Rust', (source) => compileInRust(source).warnings, (source) => compileInRust(source).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

/** What is in the component, and the variables that are reported. */
const CASES: [label: string, body: string, names: string][] = [
  // The later value does not reach the page.
  ['filled in after a request', `let m = ''; onMount(async () => { m = await load() }); return <p>{m}</p>`, 'm'],
  ['in an element that is a fallback', `let m = ''; onMount(async () => { m = await load(); r.set(true) }); return <Show when={r} fallback={<p>{m}</p>}><i/></Show>`, 'm'],
  ['in a child that is no element', `let m = ''; onMount(async () => { m = await load(); r.set(true) }); return <Show when={r}>{m}</Show>`, 'm'],
  ['in a fragment that the component returns', `let m = ''; on(() => { m = 'a' }); return <><p>{m}</p><i/></>`, 'm'],
  ['counted in a handler', `let n = 0; return <button onClick={() => { n++ }}>{n}</button>`, 'n'],
  ['in an attribute', `let c = 'a'; const f = () => { c = 'b' }; return <p class={c} onClick={f}>x</p>`, 'c'],
  ['in a template string', 'let c = "a"; on(() => { c = "b" }); return <p class={`x ${c}`}/>', 'c'],
  ['in an object', `let w = 1; on(() => { w = 2 }); return <p style={{ width: w }}/>`, 'w'],
  ['a property of it', `let u = {}; on(() => { u = next }); return <p>{u.name}</p>`, 'u'],
  ['in an element that is a prop', `let m = ''; on(() => { m = 'a' }); return <Card head={<b>{m}</b>}/>`, 'm'],
  ['below the JSX', `let n = 5; const el = <p>{n}</p>; n = 6; return el`, 'n'],
  ['below the JSX, in a callback that runs at once', `let n = 0; const el = <p>{n}</p>; xs.forEach((x) => { n += x }); return el`, 'n'],
  ['through a helper that is called later', `let m = ''; const fill = () => { m = 'a' }; onMount(fill); return <p>{m}</p>`, 'm'],
  ['in an async function that is called at once', `let m = ''; (async () => { m = await a })(); return <p>{m}</p>`, 'm'],
  ['by destructuring', `let m, o; on(() => { ({ o } = x); [m] = y }); return <p title={o}>{m}</p>`, 'o m'],
  ['by a loop', `let n = 0; on(() => { for (n of xs) f() }); return <p>{n}</p>`, 'n'],
  ['through type layers', `let m: string | undefined; on(() => { (m as string) = 'a' }); return <p>{m!}</p>`, 'm'],
  ['read twice, said once', `let m = ''; on(() => { m = 'a' }); return <p title={m}>{m}</p>`, 'm'],
  ['a component in a component', `let m = 1; on(() => { m = 2 }); const Inner = () => { let k = 1; on(() => { k = 2 }); return <b>{k}</b> }; return <p>{m}<Inner/></p>`, 'k m'],
  // It does, or it is meant.
  ['read when the content is built', `let m = ''; onMount(async () => { m = await load(); r.set(true) }); return <Show when={r}><p title={m}>{m}<b>{m}</b></p></Show>`, ''],
  ['read when a row with a key is built', `let m = ''; onMount(() => { m = 'a' }); return <ul>{xs.map((x) => <li key={x}>{m}</li>)}</ul>`, ''],
  ['read in a function', `let m = ''; onMount(() => { m = 'a' }); return <p>{() => m}</p>`, ''],
  ['read in a row', `let m = ''; onMount(() => { m = 'a' }); return <For each={xs} by={id}>{(x) => <li>{m}</li>}</For>`, ''],
  ['read by a call, a live expression', `let m = ''; onMount(() => { m = 'a' }); return <p>{f(m)}</p>`, ''],
  ['read in a handler', `let n = 0; return <button onClick={() => { n++; save(n) }}>x</button>`, ''],
  ['a key', `let n = 0; on(() => { n++ }); return <p key={n}/>`, ''],
  ['another name of the same text', `let m = {}; on(() => { m = {} }); return <p title={x.m} style={{ m: 1 }}/>`, ''],
  ['assigned above', `let n = 5; if (x) n = 6; return <p>{n}</p>`, ''],
  ['summed above', `let sum = 0; xs.forEach((x) => { sum += x }); return <p>{sum}</p>`, ''],
  ['assigned in a function that runs at once', `let m = ''; (() => { m = 'a' })(); return <p>{m}</p>`, ''],
  ['through a helper that is called above', `let m = ''; const fill = () => { m = 'a' }; fill(); return <p>{m}</p>`, ''],
  ['through a function that is called above', `let m = ''; fill(); function fill() { m = 'a' } return <p>{m}</p>`, ''],
  ['a counter in a loop', `const out = []; let i = 0; for (const x of xs) { out.push(<li>{i}</li>); i++ } return <ul>{out}</ul>`, ''],
  ['a counter in a .map()', `let i = 0; const out = xs.map((x) => { const el = <li>{i}</li>; i++; return el }); return <ul>{out}</ul>`, ''],
  ['a name that is declared twice', `let m = ''; const f = (m) => { m = 'a' }; return <p>{m}</p>`, ''],
  ['never assigned again', `let m = ''; return <p>{m}</p>`, ''],
  ['String(), no binding', `let m = ''; on(() => { m = 'a' }); return <p>{String(m)}</p>`, 'm'],
  ['a built-in method, no binding', `let m = ''; on(() => { m = 'a' }); return <p>{m.slice(1)}</p>`, 'm'],
]

/** An object or an array that the component makes, and changes after the JSX. */
const CHANGED: typeof CASES = [
  ['the length of an array', `const e = []; on(() => { e.push('x') }); return <p>{e.length}</p>`, 'e'],
  ['a method of an array', `const e = []; on(() => { e.push('x') }); return <p class={e.join(' ')}>x</p>`, 'e'],
  ['an entry of an array', `const e = ['']; on(() => { e[0] = 'x' }); return <p>{e[0]}</p>`, 'e'],
  ['a property of an object', `const f = { error: '' }; on(() => { f.error = 'x' }); return <p>{f.error}</p>`, 'f'],
  ['a count in an object', `const f = { n: 0 }; return <button onClick={() => { f.n++ }}>{f.n}</button>`, 'f'],
  ['a property that is deleted', `const f = { a: 1 }; on(() => { delete f.a }); return <p>{f?.a}</p>`, 'f'],
  ['a list in an object', `const f = { errors: [] }; on(() => { f.errors.push('x') }); return <p>{f.errors.length}</p>`, 'f'],
  ['a property nobody can name', `const f = {}; on((k) => { f[k] = 'x' }); return <p>{f.error}</p>`, 'f'],
  ['a property that a loop assigns', `const f = { a: 1 }; on(() => { for (f.a of xs) tick(f) }); return <p>{f.a}</p>`, 'f'],
  ['through type layers', `const f = {} as F; on(() => { (f as G).a = 'x' }); return <p>{f!.a}</p>`, 'f'],
  ['below the JSX', `const e = []; const el = <p>{e.length}</p>; e.push('x'); return el`, 'e'],
  // It reaches the page, or it is another one.
  ['changed above', `const e = []; e.push('x'); return <p>{e.length}</p>`, ''],
  ['through a helper that is called above', `const e = []; const fill = () => e.push('x'); fill(); return <p>{e.length}</p>`, ''],
  ['another property', `const f = { a: '', b: '' }; on(() => { f.a = 'x' }); return <p>{f.b}</p>`, ''],
  ['read in a function', `const e = []; on(() => { e.push('x') }); return <p>{() => e.length}</p>`, ''],
  ['the array itself', `const e = []; on(() => { e.push('x') }); return <List of={e}/>`, ''],
  ['a store', `const f = createStore({ a: '' }); on(() => { f.a = 'x' }); return <p>{f.a}</p>`, ''],
  ['a path that grows in a .map()', `const p = []; const l = xs.map((x) => { p.push(x); return <a href={p.join('/')}/> }); return <p>{l}</p>`, ''],
  ['the size of a Set', `const e = new Set(); on(() => { e.add('x') }); return <p>{e.size}</p>`, 'e'],
  ['a method of the same name', `const e = { size: 0, add() {} }; on(() => { e.add('x') }); return <p>{e.size}</p>`, ''],
  ['a name in a class', `const e = []; on(() => { e.push('x') }); return <p title={class { e = 1 }.name}/>`, ''],
]

const rows = (first: string, item: string) => `${first}const rows = xs.map((x) => { n++; return ${item} }); return <ul>{rows}</ul>`

const KEYED = '<li key={x}>{format(n)}</li>'

/** The same for a live expression, which first runs at the mount. */
const LATE: typeof CASES = [
  // The page shows the last value.
  ['a counter in a keyed .map()', rows('let n = 0; ', KEYED), 'n'],
  ['a counter in a loop, counted below', `let n = 0; const out = []; for (const x of xs) { out.push(${KEYED}); n++ } return <ul>{out}</ul>`, 'n'],
  ['next to a signal in a template string', rows('let n = 0; ', '<li key={x} title={`${n}-${tick()}`}>a</li>'), 'n'],
  ['the variable of a loop, declared above', `let n; const out = []; for (n of xs) out.push(<li key={n}>{format(n)}</li>); return <ul>{out}</ul>`, 'n'],
  ['.map() inside the JSX', `let n = 0; return <ul>{xs.map((x) => { n++; return ${KEYED} })}</ul>`, 'n'],
  ['assigned below the JSX', `let n = 5; const el = <p key="a">{format(n)}</p>; n = 6; return el`, 'n'],
  ['the content of a component', rows('let n = 0; ', '<Li><b>{format(n)}</b></Li>'), 'n'],
  ['a prop of a component', rows('let n = 0; ', '<Li n={format(n)}/>'), 'n'],
  ['a tag without content', rows('let n = 0; ', '<img alt={format(n)}/>'), 'n'],
  ['a built-in method, in a prop of a component', `let p = ''; const l = xs.map((x) => { p += x; return <Li t={p.slice(1)}/> }); return <ul>{l}</ul>`, 'p'],
  ['a property', `const n = { q: 0 }; return <ul>{xs.map((x) => { n.q++; return <li key={x}>{format(n.q)}</li> })}</ul>`, 'n'],
  ['an object that is given to a function', `const n = { q: 0 }; return <ul>{xs.map((x) => { n.q++; return ${KEYED} })}</ul>`, 'n'],
  ['a list', `const n = []; return <ul>{xs.map((x) => { n.push(x); return ${KEYED} })}</ul>`, 'n'],
  ['a Set', `const n = new Set(); return <ul>{xs.map((x) => { const el = <li key={x}>{n.has(x) ? '' : x}</li>; n.add(x); return el })}</ul>`, 'n'],
  ['a Map', `const n = new Map(); return <ul>{xs.map((x) => { n.set(x, 1); return <li key={x}>{n.get(x)}</li> })}</ul>`, 'n'],
  // It is built where the JSX stands.
  ['a counter in a .map()', rows('let n = 0; ', '<li>{format(n)}</li>'), ''],
  ['a list, without a key', `const n = []; return <ul>{xs.map((x) => { n.push(x); return <li>{format(n)}</li> })}</ul>`, ''],
  ['an element in it with a component', rows('let n = 0; ', '<li><b>{format(n)}</b><Li n={format(n)}/></li>'), ''],
  ['assigned below, without a key', `let n = 5; const el = <p>{format(n)}</p>; n = 6; return el`, ''],
  // It shows the value of the JSX, or it is meant.
  ['declared in each round', `const l = xs.map((x) => { let n = 0; n++; return ${KEYED} }); return <ul>{l}</ul>`, ''],
  ['a list of each round', `const l = xs.map((x) => { const n = []; n.push(x); return ${KEYED} }); return <ul>{l}</ul>`, ''],
  ['another property', `const n = { q: 0, t: '' }; return <ul>{xs.map((x) => { n.q++; return <li key={x}>{format(n.t)}</li> })}</ul>`, ''],
  ['a list that is full by then', `const n = []; for (const x of xs) n.push(x); return <p key="a">{format(n)}</p>`, ''],
  ['returned before it changes', `const n = []; if (!xs) return <p key="a">{format(n)}</p>; n.push(1); return <b key="b">{format(n)}</b>`, ''],
  ['the row of a <For>', `let n = 0; return <For each={xs} by={(x) => x}>{(x) => { n++; return <li>{format(n)}</li> }}</For>`, ''],
  ['the counter of a for loop', `const out = []; for (let i = 0; i < 3; i++) out.push(<li key={i}>{format(i)}</li>); return <ul>{out}</ul>`, ''],
  ['assigned above', `let n = 5; if (x) n = 6; return <p>{format(n)}</p>`, ''],
  ['summed above', `let n = 0; xs.forEach((x) => { n += x }); return <p>{format(n)}</p>`, ''],
  ['assigned in a handler', `let n = 0; return <button key="a" onClick={() => { n++; tick.set(1) }}>{tick() + n}</button>`, ''],
  ['a plain value', rows('let n = 0; ', '<li key={x}>{n}</li>'), ''],
  ['a built-in method', `let p = ''; const l = xs.map((x) => { p += x; return <li key={x}>{p.slice(1)}</li> }); return <ul>{l}</ul>`, ''],
  ['read in a function', rows('let n = 0; ', '<li key={x}>{() => format(n)}</li>'), ''],
]

describe.each(backends)('a variable that is assigned again (%s)', (_, warnings) => {
  const named = (source: string, code = 'variable-read-once') =>
    warnings(source)
      .filter((w) => w.code === code)
      .map((w) => w.message.split('`')[1])
      .join(' ')

  it.each(LATE)('read late: %s', (_, body, names) => {
    expect(named(`function App() { ${body} }`, 'variable-read-late')).toBe(names)
    expect(named(`function App() { ${body} }`)).toBe('')
  })

  it.each(CASES)('read once: %s', (_, body, names) => {
    expect(named(`function App() { ${body} }`)).toBe(names)
    expect(named(`const App = () => { ${body} }`)).toBe(names)
  })

  it.each(CHANGED)('read once, a change: %s', (_, body, names) => {
    expect(named(`function App() { ${body} }`)).toBe(names)
  })

  it('says what to do about a change', () => {
    const [first] = warnings(`function App() {
  const errors = []
  const send = () => { errors.push('x') }
  return <p onClick={send}>{errors.length}</p>
}`)
    expect(first?.message).toBe(
      '[Pyreon] `errors` is read once here, so the change in line 3 does not reach the page. Make it a signal or a store, or, if this content is mounted after the change, read it in a function: {() => …}.',
    )
    expect(diagnoseError(first!.message)?.cause).toContain('the change in line 3')
  })

  it('only in a component, and only for a variable of its own run', () => {
    // A function may well have assigned it before the component runs.
    expect(named(`const f = {}; const load = () => { f.a = 1 }; function App() { return <p>{f.a}</p> }`)).toBe('')
    expect(named(`function build() { let m = ''; on(() => { m = 'a' }); return <p>{m}</p> }`)).toBe('')
    expect(named(`let m = ''; on(() => { m = 'a' }); function App() { return <p>{m}</p> }`)).toBe('')
  })

  it('says where it is read, which line assigns it, and what to do', () => {
    const source = `function App() {
  let message = ''
  onMount(async () => {
    message = await load()
  })
  return <p>{message}</p>
}`
    expect(warnings(source)).toEqual([
      {
        code: 'variable-read-once',
        line: 6,
        column: 13,
        message:
          '[Pyreon] `message` is read once here, so the assignment in line 4 does not reach the page. Make it a signal, or, if this content is mounted after the assignment, read it in a function: {() => message}.',
      },
    ])
    const help = diagnoseError(warnings(source)[0]!.message)
    expect(help?.cause).toContain('`message` is an ordinary variable')
    expect(help?.cause).toContain('line 4')
    expect(help?.fixCode).toContain("message.set('loaded')")
  })

  it('says that a live expression comes late, and what to do', () => {
    const source = `function App() {
  let n = 0
  const rows = items.map((item) => {
    n++
    return <li key={item.id}>{format(n)}</li>
  })
  return <ul>{rows}</ul>
}`
    expect(warnings(source)).toEqual([
      {
        code: 'variable-read-late',
        line: 5,
        column: 37,
        message:
          '[Pyreon] `n` is read here when this content is mounted. The assignment in line 4 has run by then, so the page shows the last value. Copy it into a const above the JSX and read that one.',
      },
    ])
    const help = diagnoseError(warnings(source)[0]!.message)
    expect(help?.cause).toContain('`n`')
    expect(help?.cause).toContain('line 4')
    expect(help?.fixCode).toContain('const number = n')
  })

  it('says what to do when an object changes', () => {
    const [first] = warnings(`function App() {
  const sum = { total: 0 }
  return <ul>{items.map((item) => {
    sum.total += item.price
    return <li key={item.id}>{format(sum.total)}</li>
  })}</ul>
}`)
    expect(first?.message).toBe(
      '[Pyreon] `sum` is read here when this content is mounted. The change in line 4 has run by then, so the page shows the last value. Work the value out in a const above the JSX and show that one.',
    )
    expect(diagnoseError(first!.message)?.fixCode).toContain('const total = format(sum.total)')
  })

  it('has nothing to say about the state of Plain Mode, which is a signal', () => {
    const source = `'use plain'\nimport { state } from '@pyreon/core/plain'\nfunction App() { let n = state(0); return <button onClick={() => { n++ }}>{n}</button> }`
    expect(transformJSX_JS(transformPlain(source, 'a.tsx')!.code, 'a.tsx').warnings).toEqual([])
  })
})

describe.each(backends)('the search for these variables leaves the output alone (%s)', (_, _warnings, compile) => {
  // It asks whether a spread is live. Asked before the walk knows the props and the
  // signals, the answer is no, and it stayed no.
  const SPREADS: [label: string, body: string][] = [
    ['props that are read above', 'const extra = props.extra; return <div {...extra}>x</div>'],
    ['the value of a signal', 'const extra = signal({}); return <div {...extra}>x</div>'],
  ]

  it.each(SPREADS)('a spread of %s is live', (_label, body) => {
    const source = `import { signal } from '@pyreon/reactivity'\nexport function App(props) { ${body} }`
    expect(compile(source)).toContain('_liveSpread(')
  })
})
