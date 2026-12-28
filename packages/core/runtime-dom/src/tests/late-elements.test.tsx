/**
 * A compiled element that is a value (a `const`, a prop, a child of a component,
 * an entry of an array) is built when it is mounted, once per mount (#5433). Built
 * where the JSX stood, one that was never shown kept its bindings for ever, and one
 * that was hidden and shown again no longer followed its signals. An element that is kept
 * waits like that only when everything live in it is a signal of the file (`built-here.ts`
 * in the compiler); any other is built where it stands.
 *
 * Its plain values are read when they always were. A direct child of a component or a
 * fragment and an element with a key read them when they are built, every other one
 * where the JSX stands, as with `h()`. New is that a counter keeps the value of its
 * row (#5500): in a keyed `.map()` it showed 3, 3, 3.
 *
 * The server renders the only child of a component, and an element that holds a component,
 * where they are placed, and any other one where the JSX stands, as in 0.59. Where that is
 * another value (`ON_SERVER`), hydrating corrects it.
 *
 * Real source through each compiler backend: mounted, and hydrated from the plain
 * server render and from string templates, which have to be the same page.
 */
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { createStore, type Signal, signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { backends, type Compile, evalApp, type Scope, type Target } from './_compiled-app'

type Mode = 'mount' | 'hydrate' | 'hydrate from templates'

const PARTS = `import { createContext, For, Match, provide, Show, Switch, useContext } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
const Card = (p) => <div>{p.icon}{p.children}</div>
const Never = (p) => <div>{() => (p.when ? p.icon : null)}</div>
const Pick = (p) => <div>{() => (p.when() ? p.icon : null)}</div>
const Box = (p) => <Theme v="dark">{p.icon}</Theme>
const T = createContext('light')
const Theme = (p) => { provide(T, p.v); return <>{p.children}</> }
const Read = () => <i>{useContext(T)}</i>
const read = () => useContext(T)
`

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const clean = (el: Element): string => el.innerHTML.replace(/<!--[^>]*-->/g, '')

/** Only signals that a file makes itself let an element wait for its mount, so the page makes `on` and `x`. */
const SIGNALS = `const on = signal(given.on?.peek()), x = signal(given.x?.peek())
Object.assign(given, { on, x })
`

/**
 * `scope` makes fresh signals per side: the server render must not share them. The page
 * makes its own `on` and `x` with the same values, and puts them there.
 * `onServer`: string templates give the page of the plain server render (`true`), this
 * page, or another one (`false`).
 */
async function start(compile: Compile, body: string, scope: () => Scope, mode: Mode, onServer: boolean | string = true) {
  const src = `${PARTS}${SIGNALS}const App = ${body}`
  const app = (target: Target, given: Scope): (() => unknown) => {
    const others = Object.entries(given).filter(([name]) => name !== 'on' && name !== 'x')

    return evalApp(compile(src, target), { ...Object.fromEntries(others), given })
  }
  const host = document.createElement('div')
  document.body.appendChild(host)
  const mine = scope()
  const App = app('client', mine)
  if (mode === 'mount') {
    const stop = dom.mount(core.h(App as never, {}), host)
    open.push(stop)

    return { host, stop, scope: mine }
  }
  const render = (target: Target): Promise<string> =>
    server.renderToString(core.h(app(target, scope()) as never, {}))
  const html = await render(mode === 'hydrate' ? 'server' : 'templates')
  if (typeof onServer === 'string') {
    const sent = document.createElement('div')
    sent.innerHTML = html
    expect(clean(sent)).toBe(onServer)
  }
  // The keys of a `<For>` stand before each row or in its last marker.
  const page = (text: string): string => text.replace(/<!--(?:k:|\/pyreon-for)[^>]*-->/g, '')
  if (mode !== 'hydrate' && onServer === true) expect(page(html)).toBe(page(await render('server')))
  host.innerHTML = html
  const stop = dom.hydrateRoot(host, core.h(App as never, {}))
  open.push(stop)

  return { host, stop, scope: mine }
}

const none = (): Scope => ({})

/** A row that shows 2, 5 and 9: the total up to it. `sum`, `seen` and the store `s` are there. */
const TOTALS: [string, string][] = [
  ['an assignment', '<li key={r.id} title={s.unit}>{(sum += r.q)}</li>'],
  ['an assignment, without a key', '<li title={s.unit}>{(sum += r.q)}</li>'],
  ['an assignment in the attribute before it', '<li key={r.id} title={((sum += r.q), s.unit)}>{sum}</li>'],
  ['a variable of the callback', '{ sum += r.q; return <li key={r.id} title={s.unit}>{sum}</li> }'],
  ['a method that changes an array', '<li key={r.id} title={(seen.push(r.q), s.unit)}>{seen.reduce((a, b) => a + b, 0)}</li>'],
]

/** Taken where the JSX stands: name, body of `App`, expected page. The variable changes after the JSX. */
const VALUES: [string, string, string][] = [
  ['a const', '() => { let n = 5; const el = <p title={n}>{n}</p>; n = 6; return el }', '<p title="5">5</p>'],
  ['a write through a type layer', '() => { let n = 5; const el = <p>{n}</p>; n!++; const b = <b>{n}</b>; (n as number) = 9; return <div>{el}{b}</div> }', '<div><p>5</p><b>6</b></div>'],
  ['a var that is declared twice', '() => { var n = 5; const el = <p>{n}</p>; var n = 6; return el }', '<p>5</p>'],
  ['a property of an object', '() => { const o = { n: 5 }; const el = <p>{o.n}</p>; o.n = 6; return el }', '<p>5</p>'],
  ['a style and a class', '() => { let c = "a"; const el = <p class={c} style={{ color: c === "a" ? "red" : "blue" }}>x</p>; c = "b"; return el }', '<p class="a" style="color: red;">x</p>'],
  ['a text with a word in it', '() => { let n = 5; const el = <p>row {n}</p>; n = 6; return el }', '<p>row 5</p>'],
  ['a loop with one variable', '() => { const out = []; let n = 5; while (n < 8) { out.push(<li>{n}</li>); n++ } return <ul>{out}</ul> }', '<ul><li>5</li><li>6</li><li>7</li></ul>'],
  ['a loop that destructures into one variable', '() => { const out = []; let l; for ({ l } of [{ l: "x" }, { l: "y" }]) out.push(<li>{l}</li>); return <ul>{out}</ul> }', '<ul><li>x</li><li>y</li></ul>'],
  ['a counter in .map()', '() => { let n = 0; return <ul>{[1, 2, 3].map(() => { n++; return <li>{n}</li> })}</ul> }', '<ul><li>1</li><li>2</li><li>3</li></ul>'],
  ['a counter in a keyed .map()', '() => { let n = 0; return <ul>{[1, 2, 3].map((k) => { n++; return <li key={k}>{n}</li> })}</ul> }', '<ul><li>1</li><li>2</li><li>3</li></ul>'],
  ['breadcrumbs in .map()', '() => { let path = ""; const links = ["a", "b", "c"].map((part) => { path += "/" + part; return <a href={path}>{part}</a> }); return <nav>{links}</nav> }', '<nav><a href="/a">a</a><a href="/a/b">b</a><a href="/a/b/c">c</a></nav>'],
  ['breadcrumbs in a keyed .map()', '() => { let path = ""; return <nav>{["a", "b", "c"].map((part) => { path += "/" + part; return <a key={part} href={path}>{part}</a> })}</nav> }', '<nav><a href="/a">a</a><a href="/a/b">b</a><a href="/a/b/c">c</a></nav>'],
  ['breadcrumbs in an accessor', '() => <nav>{() => { let path = ""; return ["a", "b", "c"].map((part) => { path += "/" + part; return <a key={part} href={path}>{part}</a> }) }}</nav>', '<nav><a href="/a">a</a><a href="/a/b">b</a><a href="/a/b/c">c</a></nav>'],
  ['breadcrumbs in a <For>', '() => { let path = ""; return <nav><For each={["a", "b", "c"]} by={(part) => part}>{(part) => { path += "/" + part; return <a href={path}>{part}</a> }}</For></nav> }', '<nav><a href="/a">a</a><a href="/a/b">b</a><a href="/a/b/c">c</a></nav>'],
  ['a counter in a for..of loop', '() => { const out = []; let n = 0; for (const part of ["a", "b"]) { n++; out.push(<a href={"#" + n}>{n}</a>) } return <nav>{out}</nav> }', '<nav><a href="#1">1</a><a href="#2">2</a></nav>'],
  ['a path that grows in an array', '() => { const path = []; const links = ["a", "b"].map((part) => { path.push(part); return <a href={path.join("/")}>{path.join("/")}</a> }); return <nav>{links}</nav> }', '<nav><a href="a">a</a><a href="a/b">a/b</a></nav>'],
  ['a path that grows in a string', '() => { let path = ""; const links = ["a", "b"].map((part) => { path += "/" + part; return <a href={path.slice(1)}>{path.toUpperCase()}</a> }); return <nav>{links}</nav> }', '<nav><a href="a">/A</a><a href="a/b">/A/B</a></nav>'],
  ['two links from one variable', '() => { let next = "#1"; const a = <a href={next}>1</a>; next = "#2"; const b = <a href={next}>2</a>; return <p>{a}{b}</p> }', '<p><a href="#1">1</a><a href="#2">2</a></p>'],
  ['a prop', '() => { let n = 5; const el = <Card icon={<p>{n}</p>} />; n = 6; return el }', '<div><p>5</p></div>'],
  ['a fallback', '() => { let n = 5; const el = <Show when={false} fallback={<p>{n}</p>}><i>x</i></Show>; n = 6; return el }', '<p>5</p>'],
  ['a component inside an element', '() => { let n = 5; const V = (p) => <i>{p.v}</i>; const el = <div><V v={n} /></div>; n = 6; return el }', '<div><i>5</i></div>'],
  ['a component between plain values', '() => { let n = 5; const V = (p) => <i>{p.v}</i>; const el = <div title={n}>{n}<V v={n} /></div>; n = 6; return el }', '<div title="5">5<i>5</i></div>'],
  ['a condition around a component', '() => { const o = { on: true }; const V = () => <i>on</i>; const el = <div>{o.on && <V />}</div>; o.on = false; return el }', '<div><i>on</i></div>'],
  ['the list of a <For>', '() => { const o = { list: [1, 2] }; const el = <ul><For each={o.list} by={(k) => k}>{(k) => <li>{k}</li>}</For></ul>; o.list = []; return el }', '<ul><li>1</li><li>2</li></ul>'],
  ['a component next to a live condition', '() => { let n = 5; const on = signal(true); const V = (p) => <i>{p.v}</i>; const el = <div><b>{on() ? <s>on</s> : <u>off</u>}</b><V v={n} /></div>; n = 6; return el }', '<div><b><s>on</s></b><i>5</i></div>'],
]

/**
 * Read when the element is built: name, body of `App`, the page. The variable changes
 * after the JSX, and the element is mounted later. The plain server render makes them
 * with `h()`, so there they are the ones of the JSX, and hydrating corrects them.
 */
const BUILT: [string, string, string][] = [
  ['the only child of a component', '() => { let n = 5; const el = <Card><p>{n}</p></Card>; n = 6; return el }', '<div><p>6</p></div>'],
  ['two children of a component', '() => { let n = 5; const el = <Card><p>{n}</p><b title={n}>x</b></Card>; n = 6; return el }', '<div><p>6</p><b title="6">x</b></div>'],
  ['content of <Show>', '() => { let n = 5; const el = <Show when={true}><p>{n}</p></Show>; n = 6; return el }', '<p>6</p>'],
  ['in a fragment', '() => { let n = 5; const el = <Card><><p>{n}</p><i>b</i></></Card>; n = 6; return el }', '<div><p>6</p><i>b</i></div>'],
  ['a property', '() => { const o = { n: 5 }; const el = <Card><p>{o.n}</p></Card>; o.n = 6; return el }', '<div><p>6</p></div>'],
  // String templates render a row in the loop that makes it, so they have the 5 as well.
  ['a row with a key', '() => { let n = 5; const rows = [1].map((k) => <li key={k}>{n}</li>); n = 6; return <ul>{rows}</ul> }', '<ul><li>6</li></ul>'],
  // A name of the element's own is not that variable.
  ['a name that is shadowed inside', '() => { let n = 5; const el = <Card><p>{[1].map((n) => <i>{n}</i>)}{n}</p></Card>; n = 6; return el }', '<div><p><i>1</i>6</p></div>'],
]

const ROWS = 'const rows = [{ id: 1, q: 2 }, { id: 2, q: 3 }, { id: 3, q: 4 }]; '

/**
 * Ordinary uses of a variable or an object: name, body of `App`, the page before and
 * after `later()` and `open.set(true)`. `same`: `h()` shows the same. Where it does
 * not, the page is the one of 0.59.1.
 */
const USES: [name: string, body: string, first: string, then: string, same?: 'h()'][] = [
  ['a handler counts, content of <Show>', 'let c = 0; later = () => { c++; c++ }; return <main><Show when={() => open()}><p>{c}</p></Show></main>', '', '<p>2</p>'],
  ['a handler counts in an object', 'const o = { c: 0 }; later = () => { o.c++ }; return <main><Show when={() => open()}><p>{o.c}</p></Show></main>', '', '<p>1</p>'],
  ['a handler fills an array', 'const a = []; later = () => { a.push("x") }; return <main><Show when={() => open()}><p>{a.length} {a.join()}</p></Show></main>', '', '<p>1 x</p>'],
  ['a handler sets what was not there', 'let user; later = () => { user = { name: "Ada" } }; return <main><Show when={() => open()}><p title={user ? "in" : "out"}>{user.name}</p></Show></main>', '', '<p title="in">Ada</p>'],
  ['a handler counts, a <Match>', 'let c = 0; later = () => { c++ }; return <main><Switch><Match when={() => open()}><p>{c}</p></Match></Switch></main>', '', '<p>1</p>'],
  ['a handler counts, a fallback', 'let c = 0; later = () => { c++ }; return <main><Show when={() => !open()} fallback={<p>{c}</p>}><i>x</i></Show></main>', '<i>x</i>', '<p>0</p>', 'h()'],
  ['a handler counts, a const', 'let c = 0; later = () => { c++ }; const el = <p>{c}</p>; return <main>{() => open() && el}</main>', '', '<p>0</p>', 'h()'],
  ['a loop and a handler count', `${ROWS}let t = 0; for (const r of rows) t += r.q; later = () => { t += 100 }; return <main><Show when={() => open()}><p>{t}</p></Show></main>`, '', '<p>109</p>'],
  ['assigned after the JSX', 'let m; const view = <main><Show when={() => open()}><p>{m}</p></Show></main>; m = "text"; return view', '', '<p>text</p>'],
  ['a row without a key', `${ROWS}let n = 0; return <main>{rows.map(() => { n++; return <p>{n}</p> })}</main>`, '<p>1</p><p>2</p><p>3</p>', '', 'h()'],
  ['a row with a key', `${ROWS}let n = 0; return <main>{rows.map((r) => { n++; return <p key={r.id}>{n}</p> })}</main>`, '<p>1</p><p>2</p><p>3</p>', '', 'h()'],
  ['a row in a component', `${ROWS}let n = 0; return <main>{rows.map(() => { n++; return <Card><p>{n}</p></Card> })}</main>`, '<div><p>1</p></div><div><p>2</p></div><div><p>3</p></div>', '', 'h()'],
  ['a row that sums in an object', `${ROWS}const sum = { q: 0 }; return <main>{rows.map((r) => { sum.q += r.q; return <p key={r.id}>{sum.q}</p> })}</main>`, '<p>2</p><p>5</p><p>9</p>', '', 'h()'],
  ['a row that fills an array', `${ROWS}const ids = []; return <main>{rows.map((r) => { ids.push(r.id); return <p key={r.id}>{ids.join("/")}</p> })}</main>`, '<p>1</p><p>1/2</p><p>1/2/3</p>', '', 'h()'],
  ['a loop with keys', `${ROWS}let n = 0; const list = []; for (const r of rows) { n++; list.push(<p key={r.id}>{n}</p>) } return <main>{list}</main>`, '<p>1</p><p>2</p><p>3</p>', '', 'h()'],
  ['a row that is shown later', `${ROWS}let n = 0; return <main>{rows.map(() => { n++; return <Show when={() => open()}><p>{n}</p></Show> })}</main>`, '', '<p>1</p><p>2</p><p>3</p>', 'h()'],
  ['a counter and a store in a row that is shown later', `${ROWS}let n = 0; later = () => { s.t = "new" }; return <main>{rows.map(() => { n++; return <Show when={() => open()}><p title={n}>{n}{s.t}{\`\${n}\${s.t}\`}</p></Show> })}</main>`, '', [1, 2, 3].map((n) => `<p title="${n}">${n}new${n}new</p>`).join('')],
  ['a counter in a row that a component gets', `${ROWS}let n = 0; return <main>{rows.map((r) => { n++; return <p key={r.id}><Text of={n} /></p> })}</main>`, '<p>1</p><p>2</p><p>3</p>', '', 'h()'],
  ['a row without a key that sums, next to a store', 's.rows = [{ q: 2, price: 10 }, { q: 3, price: 10 }]; const sum = { q: 0 }; const list = s.rows.map((r) => { sum.q += r.q; return <p>{sum.q * r.price}</p> }); s.rows[1].price = 1; return <main>{list}</main>', '<p>20</p><p>50</p>', '', 'h()'],
  // What the compiler cannot follow shows the last value in a row with a key.
  ['a function counts for the row', `${ROWS}let n = 0; const next = () => { n++ }; return <main>{rows.map((r) => { next(); return <p key={r.id}>{n}</p> })}</main>`, '<p>3</p><p>3</p><p>3</p>', ''],
  ['a function counts for a row without a key', `${ROWS}let n = 0; const next = () => { n++ }; return <main>{rows.map(() => { next(); return <p>{n}</p> })}</main>`, '<p>1</p><p>2</p><p>3</p>', '', 'h()'],
  ['a handler counts too', `${ROWS}let n = 0; later = () => { n = 50 }; return <main>{rows.map(() => { n++; return <Show when={() => open()}><p>{n}</p></Show> })}</main>`, '', '<p>50</p><p>50</p><p>50</p>'],
  ['a sum times a store in one {}, in a component', `s.rows = [{ q: 2, price: 10 }, { q: 3, price: 10 }]; const sum = { q: 0 }; return <main>{s.rows.map((r) => { sum.q += r.q; return <Card><p>{sum.q * r.price}</p></Card> })}</main>`, '<div><p>50</p></div><div><p>50</p></div>', ''],
  ['counted in the JSX', `${ROWS}let n = 0; return <main>{rows.map((r) => <p key={r.id}>{++n}</p>)}</main>`, '<p>1</p><p>2</p><p>3</p>', '', 'h()'],
  ['counted in the JSX, in a component', `${ROWS}let n = 0; return <main>{rows.map(() => <Card><p>{++n}</p></Card>)}</main>`, '<div><p>1</p></div><div><p>2</p></div><div><p>3</p></div>', '', 'h()'],
]

/** Where an element can stand. `EL` reads a signal, which is written before the mount and after it. */
const POSITIONS: [string, string][] = [
  ['a const', 'const view = EL; write(); return <main>{view}</main>'],
  ['an array', 'const list = [EL, <i>b</i>]; write(); return <main>{list}</main>'],
  ['a condition', 'const view = yes && EL; write(); return <main>{view}</main>'],
  ['a prop', 'const view = <Card icon={EL} />; write(); return <main>{view}</main>'],
  ['a fallback', 'const view = <Show when={false} fallback={EL}><i>b</i></Show>; write(); return <main>{view}</main>'],
  ['a child of a component', 'const view = <Card>EL</Card>; write(); return <main>{view}</main>'],
  ['one of two children', 'const view = <Card>EL<i>b</i></Card>; write(); return <main>{view}</main>'],
  ['a fragment', 'const view = <>EL<i>b</i></>; write(); return <main>{view}</main>'],
  ['in braces', 'const view = <Card>{EL}</Card>; write(); return <main>{view}</main>'],
  ['a row without a key', 'const list = [1].map(() => EL); write(); return <main>{list}</main>'],
  ['a row with a key', 'const list = [1].map((k) => KEYED); write(); return <main>{list}</main>'],
  ['a row of a <For>', 'const view = <For each={[1]} by={(k) => k}>{() => EL}</For>; write(); return <main>{view}</main>'],
]

/** A hook in JSX runs where its element is built. That is in the setup for whatever a component returns. */
const HOOKED: [name: string, body: string, page: string][] = [
  ['the returned element', '() => <a href={useHref()}>x</a>', '<a href="#own">x</a>'],
  ['a const that is returned', '() => { const el = <a href={useHref()}>x</a>; return el }', '<a href="#own">x</a>'],
  ['a const that is returned, with a provider', '() => { provide(Place, "mine"); const el = <a href={useHref()}>x</a>; return el }', '<a href="#mine">x</a>'],
  ['a const, by a condition', '() => { const el = <a href={useHref()}>x</a>; return el ? el : null }', '<a href="#own">x</a>'],
  ['a const in an element', '() => { const el = <a href={useHref()}>x</a>; return <p>{el}</p> }', '<p><a href="#own">x</a></p>'],
  ['a row of .map()', '() => <p>{[1].map(() => <a href={useHref()}>x</a>)}</p>', '<p><a href="#own">x</a></p>'],
]

describe.each(backends)('%s: a hook in the JSX', (_name, compile) => {
  it.each(HOOKED)('runs in the setup of its component: %s', async (_what, body, page) => {
    const Place = core.createContext('own')
    const log: string[] = []
    const useHref = (): string => {
      core.onMount(() => {
        log.push('mount')

        return () => log.push('unmount')
      })

      return `#${core.useContext(Place)}`
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const mode of ['mount', 'hydrate'] as const) {
      const { host, stop } = await start(compile, body, () => ({ Place, useHref }), mode)
      // The server reads an attribute after the setup and warns; it runs no onMount().
      if (mode === 'mount') expect(warn).not.toHaveBeenCalled()
      expect(clean(host), mode).toBe(page)
      expect(log, mode).toEqual(['mount'])
      stop()
      expect(log.splice(0), mode).toEqual(['mount', 'unmount'])
    }
  })

  it('runs in the setup of its component: elements in a fragment', async () => {
    const log: string[] = []
    const useHref = (): string => (core.onMount(() => void log.push('mount')), '#a')
    const { host } = await start(compile, '() => <><a href={useHref()}>x</a><><a href={useHref()}>y</a></></>', () => ({ useHref }), 'mount')
    expect(clean(host)).toBe('<a href="#a">x</a><a href="#a">y</a>')
    expect(log).toEqual(['mount', 'mount'])
  })
})

/**
 * What a spread runs is not known, so the element is made when 0.59 made it: where the JSX
 * stands, unless the spread comes last and the element has children. A
 * hook there belongs to the component that writes it, not to `<Theme>`, which provides
 * another value to its children.
 */
const HOOK_IN_CONTENT: [what: string, jsx: string, page: string][] = [
  ['an attribute behind it', '<Theme v="inner"><a {...useField()} id="a">x</a></Theme>', '<a href="#outer" id="a">x</a>'],
  ['between attributes', '<Theme v="inner"><a id="a" {...useField()} title="t">x</a></Theme>', '<a id="a" href="#outer" title="t">x</a>'],
  ['no children', '<Theme v="inner"><a {...form.useField()} /></Theme>', '<a href="#outer"></a>'],
  ['another name', '<Theme v="inner"><a {...form["useField"]()} /></Theme>', '<a href="#outer"></a>'],
  ['one of two children', '<Theme v="inner"><i>b</i><a {...useField()} /></Theme>', '<i>b</i><a href="#outer"></a>'],
  ['in an element', '<Theme v="inner"><p><a {...useField()} /></p></Theme>', '<p><a href="#outer"></a></p>'],
  ['in an element with a spread', '<Theme v="inner"><p {...rest}><a {...useField()} /></p></Theme>', '<p id="r"><a href="#outer"></a></p>'],
  ['on a component in an element with a spread', '<Theme v="inner"><p {...rest} lang="de"><Link {...useField()} /></p></Theme>', '<p id="r" lang="de"><a href="#outer">x</a></p>'],
  ['in a fragment', '<Theme v="inner"><><i>b</i><a {...useField()} /></></Theme>', '<i>b</i><a href="#outer"></a>'],
]

describe.each(backends)('%s: a hook in a spread in the content of a component', (_name, compile) => {
  function make() {
    const T = core.createContext('light')
    const log: string[] = []
    const useField = () => {
      log.push('call')
      core.onMount(() => {
        log.push('mount')

        return () => log.push('unmount')
      })

      return { href: `#${core.useContext(T)}` }
    }
    const Theme = (p: { v: string; children?: core.VNodeChild }) => {
      core.provide(T, p.v)

      return core.h(core.Fragment, null, p.children)
    }

    const Link = (p: { href?: string }) => core.h('a', { href: p.href }, 'x')

    return { T, log, useField, Theme, Link, form: { useField }, rest: { id: 'r' }, on: signal(true) }
  }
  const openPage = async (jsx: string, mode: 'mount' | 'hydrate' | 'hydrate from templates') => {
    const source = `const Writer = () => <main>${jsx}</main>\nconst App = () => <Theme v="outer"><Writer /></Theme>`
    const [mine, theirs] = [make(), make()]
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const host = document.createElement('div')
    document.body.appendChild(host)
    const App = evalApp(compile(source, 'client'), mine)
    if (mode !== 'mount') {
      const target = mode === 'hydrate' ? 'server' : 'templates'
      host.innerHTML = await server.renderToString(core.h(evalApp(compile(source, target), theirs) as never, {}))
      // A template of the server reads its attributes after the setup and warns; it runs no onMount().
      warn.mockClear()
    }
    const page = clean(host)
    const stop = mode === 'mount' ? dom.mount(core.h(App as never, {}), host) : dom.hydrateRoot(host, core.h(App as never, {}))
    open.push(stop)

    return { host, stop, scope: mine, page, warn }
  }

  describe.each(['mount', 'hydrate', 'hydrate from templates'] as const)('%s', (mode) => {
    it.each(HOOK_IN_CONTENT)('belongs to the component that writes it: %s', async (_what, jsx, page) => {
      const { host, stop, scope, page: html, warn } = await openPage(jsx, mode)
      if (mode !== 'mount') expect(html, 'the server').toBe(`<main>${page}</main>`)
      expect(clean(host)).toBe(`<main>${page}</main>`)
      expect(scope.log).toEqual(['call', 'mount'])
      open.length = 0
      stop()
      expect(scope.log).toEqual(['call', 'mount', 'unmount'])
      expect(warn).not.toHaveBeenCalled()
    })

    it('stays when the element is hidden and shown again', async () => {
      const { host, stop, scope } = await openPage('<Show when={() => on()}><a {...useField()} id="a">x</a></Show>', mode)
      scope.on.set(false)
      expect(clean(host)).toBe('<main></main>')
      scope.on.set(true)
      expect(clean(host)).toBe('<main><a href="#outer" id="a">x</a></main>')
      expect(scope.log).toEqual(['call', 'mount'])
      open.length = 0
      stop()
      expect(scope.log).toEqual(['call', 'mount', 'unmount'])
    })
  })
})

/** The JSX as written, without the compiler: `h()` calls. */
describe('links and counters with h()', () => {
  const cases = VALUES.filter(([name]) => /breadcrumbs|counter|two links|a path that grows/.test(name))

  it.each(cases)('%s', async (_, body, page) => {
    for (const mode of ['mount', 'hydrate'] as const) {
      expect(clean((await start((source) => source, body, none, mode)).host), mode).toBe(page)
    }
  })
})

/**
 * A plain value next to a live one in the same text, which is one binding. The
 * live part is `?`; the plain one is still the first one after an update.
 */
const MIXED: [name: string, body: string, page: string, onServer?: string][] = [
  ['a const', '() => { let n = 5; const el = <p>{n} {x()}</p>; n = 6; return <div>{el}</div> }', '<div><p>5 ?</p></div>'],
  ['the live part first', '() => { let n = 5; const el = <p>{x()} of {n}</p>; n = 6; return <div>{el}</div> }', '<div><p>? of 5</p></div>'],
  ['two of them', '() => { let n = 5, m = "a"; const el = <p>{n}{m} {x()} {n}</p>; n = 6; m = "b"; return <div>{el}</div> }', '<div><p>5a ? 5</p></div>'],
  ['a condition', '() => { let n = 0; const el = <p>{n ? ", " : "- "}{x()}</p>; n = 1; return <div>{el}</div> }', '<div><p>- ?</p></div>'],
  ['a property', '() => { const o = { n: 5 }; const el = <p>{o.n} {x()}</p>; o.n = 6; return <div>{el}</div> }', '<div><p>5 ?</p></div>'],
  ['an accessor beside it', '() => { let n = 5; const el = <p>{n} {() => x()}</p>; n = 6; return <div>{el}</div> }', '<div><p>5 ?</p></div>'],
  ['an attribute beside it', '() => { let n = 5; const el = <p title={n}>{n} {x()}</p>; n = 6; return <div>{el}</div> }', '<div><p title="5">5 ?</p></div>'],
  ['a counter in .map()', '() => { let n = 0; return <ul>{[1, 2].map(() => { n++; return <li>{n}. {x()}</li> })}</ul> }', '<ul><li>1. ?</li><li>2. ?</li></ul>'],
  ['a counter in a keyed .map()', '() => { let n = 0; return <ul>{[1, 2].map((k) => { n++; return <li key={k}>{n}. {x()}</li> })}</ul> }', '<ul><li>1. ?</li><li>2. ?</li></ul>', '<ul><li>2. a</li><li>2. a</li></ul>'],
  ['a loop with one variable', '() => { const out = []; let n = 0; while (n < 2) { out.push(<li>{n}: {x()}</li>); n++ } return <ul>{out}</ul> }', '<ul><li>0: ?</li><li>1: ?</li></ul>'],
  ['a prop', '() => { let n = 5; const el = <Card icon={<p>{n} {x()}</p>} />; n = 6; return el }', '<div><p>5 ?</p></div>'],
  ['an inner element', '() => { let n = 5; const el = <div><i>{n}</i><p>{n} {x()}</p></div>; n = 6; return el }', '<div><i>5</i><p>5 ?</p></div>'],
  ['an element without a template', '() => { let n = 5; const el = <p {...{ id: "a" }} a:b="c">{n} {x()}</p>; n = 6; return <div>{el}</div> }', '<div><p id="a" a:b="c">5 ?</p></div>', '<div><p id="a" a:b="c">6 a</p></div>'],
]

/**
 * Content that is hidden until there is a `user`, so `user.name` cannot be read
 * before: name, jsx, the page once it is shown.
 */
const GUARDED: [string, string, string][] = [
  ['an only child of <Show>', '<Show when={() => on()}><p>{user.name}</p></Show>', '<p>Ada</p>'],
  ['next to a live part', '<Show when={() => on()}><p>{user.name} {x()}</p></Show>', '<p>Ada a</p>'],
  ['an attribute', '<Show when={() => on()}><p title={user.name}>b</p></Show>', '<p title="Ada">b</p>'],
  ['a property of a property', '<Show when={() => on()}><p>{user.name.length}</p></Show>', '<p>3</p>'],
  ['a getter that throws', '<Show when={() => on()}><p>{lazy.name}</p></Show>', '<p>Ada</p>'],
  ['one of several values', '<Show when={() => on()}><p title={first}>{user.name}</p></Show>', '<p title="late">Ada</p>'],
  ['a <Match>', '<Switch><Match when={() => on()}><p>{user.name}</p></Match></Switch>', '<p>Ada</p>'],
  ['an element without a template', '<Show when={() => on()}><p a:b="c">{user.name} {x()}</p></Show>', '<p a:b="c">Ada a</p>'],
  ['optional chaining', '<Show when={() => on()}><p>{user?.name}</p></Show>', '<p>Ada</p>'],
]

/**
 * The same in the browser. The server reads a key, a spread and one of several children
 * where the JSX stands, as in 0.59, so these pages need the `user` there.
 */
const GUARDED_IN_BROWSER: [string, string, string][] = [
  ['two children of <Show>', '<Show when={() => on()}><p>{user.name}</p><i>b</i></Show>', '<p>Ada</p><i>b</i>'],
  ['the key too', '<Show when={() => on()}><p key={user.name} title={user.name}>b</p></Show>', '<p title="Ada">b</p>'],
  ['the key in a text', '<Show when={() => on()}><p key={`k${user.name}`}>{user.name}</p></Show>', '<p>Ada</p>'],
  ['a call in the last spread', '<Show when={() => on()}><p {...{ lang: user.name.trim() }}>b</p></Show>', '<p lang="Ada">b</p>'],
  ['a call with it in the last spread', '<Show when={() => on()}><p id="a" {...attrsOf(user)}>b</p></Show>', '<p id="a" title="Ada">b</p>'],
  ['a call in a spread in an element', '<Show when={() => on()}><div><p {...attrsOf(user)}>b</p></div></Show>', '<div><p title="Ada">b</p></div>'],
]

/**
 * The same with no `user` at all: how `Page` uses an element that reads `user.name`. Where the
 * JSX stands it is read even for one that is never shown, as with `h()`.
 */
const MISSING: [string, string][] = [
  ['a const in another component', 'const el = <p>{user.name}</p>; return <Card>{el}</Card>'],
  ['a const next to another child', 'const el = <p>{user.name}</p>; return <Card>{el}<i>b</i></Card>'],
  ['a const in an element', 'const el = <p>{user.name}</p>; return <main>{el}</main>'],
  ['a const that is returned', 'const el = <p>{user.name}</p>; return el'],
  // A call runs at the mount: inside the component that shows the element.
  ['a call, a const in another component', 'const el = <p>{user.name.trim()}</p>; return <Card>{el}</Card>'],
  ['a call, a const next to another child', 'const el = <p>{user.name.trim()}</p>; return <Card>{el}<i>b</i></Card>'],
  ['a prop', 'return <Card icon={<p>{user.name}</p>} />'],
  ['an only child', 'return <Card><p>{user.name}</p></Card>'],
  ['one of two children', 'return <Card><p>{user.name}</p><i>b</i></Card>'],
  ['a fallback', 'return <Show when={false} fallback={<p>{user.name}</p>}>b</Show>'],
  ['a fallback that is not shown', 'return <Show when={true} fallback={<p>{user.name}</p>}>b</Show>'],
  ['a prop that is not shown', 'return <Never icon={<p>{user.name}</p>} />'],
  ['a row of .map()', 'return <ul>{[1].map(() => <li>{user.name}</li>)}</ul>'],
  ['a keyed row', 'const rows = [1].map((k) => <li key={k}>{user.name}</li>); return <ul>{rows}</ul>'],
]

/**
 * Content that is shown when a store `s` has been loaded: name, jsx, the page then.
 * `n` is a variable, 5 where the JSX stands and 6 below it. `{T}` is the title and `{N}`
 * is `n`: on the h() path the props of a component are taken with the JSX.
 */
const LOADED: [string, string, string][] = [
  ['an only child of <Show>', '<Show when={() => !s.loading}><p>{s.title}</p></Show>', '<p>T</p>'],
  ['two children of <Show>', '<Show when={() => !s.loading}><p>{s.title}</p><i>b</i></Show>', '<p>T</p><i>b</i>'],
  ['an attribute', '<Show when={() => !s.loading}><p title={s.title}>b</p></Show>', '<p title="T">b</p>'],
  ['a class and a style', '<Show when={() => !s.loading}><p class={s.title} style={{ order: s.count }}>b</p></Show>', '<p class="T" style="order: 3;">b</p>'],
  ['a fragment', '<Show when={() => !s.loading}><><p>{s.title}</p><i>{s.count}</i></></Show>', '<p>T</p><i>3</i>'],
  // Not a direct child: the value is the one of the JSX. `{() => s.title}` follows it.
  ['in braces', '<Show when={() => !s.loading}>{<p>{s.title}</p>}</Show>', '<p></p>'],
  ['a <Match>', '<Switch><Match when={() => !s.loading}><p>{s.title}</p></Match></Switch>', '<p>T</p>'],
  ['a fallback', '<Show when={() => s.loading} fallback={<p>{s.title}</p>}><></></Show>', '<p></p>'],
  ['a prop of a component', '<Pick when={() => !s.loading} icon={<p>{s.title}</p>} />', '<div><p></p></div>'],
  ['a const', '<Show when={() => !s.loading}>{el}</Show>', '<em></em>'],
  ['optional chaining', '<Show when={() => s.user}><p>{s.user?.name}</p></Show>', '<p>Ada</p>'],
  ['a property that the store did not have', '<Show when={() => !s.loading}><p>{`${s.note}!`}</p></Show>', '<p>new!</p>'],
  ['in a template string', '<Show when={() => !s.loading}><p>{`${s.title}!`}</p></Show>', '<p>T!</p>'],
  ['an operator', '<Show when={() => !s.loading}><p>{s.count + 1}</p></Show>', '<p>4</p>'],
  ['`in` and a spread', '<Show when={() => !s.loading}><p title={"title" in s} {...{ ...s.user }}>b</p></Show>', '<p title="" name="Ada">b</p>'],
  ['a spread behind a handler', '<Show when={() => !s.loading}><p onClick={() => {}} {...s.user}>{s.title}</p></Show>', '<p name="Ada">T</p>'],
  ['a spread with a call', '<Show when={() => !s.loading}><p title={s.title} {...{ ...s.user, lang: x() }}>{s.count}</p></Show>', '<p title="T" name="Ada" lang="a">3</p>'],
  ['a spread on the second child', '<Show when={() => !s.loading}><i>b</i><p title={s.title} {...{ lang: x() }}>b</p></Show>', '<i>b</i><p title="T" lang="a">b</p>'],
  ['a spread in a fragment', '<Show when={() => !s.loading}><><p title={s.title} {...{ lang: x() }}>b</p></></Show>', '<p title="T" lang="a">b</p>'],
  ['a spread in an element', '<Show when={() => !s.loading}><div><p title={s.title} {...s.user}>b</p></div></Show>', '<div><p title="T" name="Ada">b</p></div>'],
  ['two spreads in each other', '<Show when={() => !s.loading}><div {...{ lang: x() }}><p title={s.title} {...{ ...s.user }}>b</p></div></Show>', '<div lang="a"><p title="T" name="Ada">b</p></div>'],
  ['a component inside the element', '<Show when={() => !s.loading}><p><Text of={s.title} /></p></Show>', '<p>{T}</p>'],
  ['an element without a template', '<Show when={() => !s.loading}><p a:b="c">{s.title} {x()}</p></Show>', '<p a:b="c">T a</p>'],
  ['next to a signal', '<Show when={() => !s.loading}><p>{s.title} {x()}</p></Show>', '<p>T a</p>'],
  ['next to a variable', '<Show when={() => !s.loading}><p title={n}>{n} {s.title}</p></Show>', '<p title="6">6 T</p>'],
  ['next to a call of a built-in method', '<Show when={() => !s.loading}><p title={path.join("/")}>{s.title}</p></Show>', '<p title="a/b">T</p>'],
  ['a variable as the index', '<Show when={() => !s.loading}><p>{s.rows[n - 5].t}</p></Show>', '<p>two</p>'],
  ['a component that gets a variable and a property', '<Show when={() => !s.loading}><p><Text of={n} /><Text of={s.title} /></p></Show>', '<p>{N}{T}</p>'],
  ['the `.current` of a ref', '<Show when={() => !s.loading}><p title={n}>{box.current?.id}</p></Show>', '<p title="6">b</p>'],
  ['the `.current` of a ref, next to a signal', '<Show when={() => !s.loading}><p>{box.current?.id} {x()}</p></Show>', '<p>b a</p>'],
]

/** What is typed into the `<input>` is kept when `s.n` is written: the element reads it when it is built, and nothing around it follows. */
const KEPT: [string, string][] = [
  ['a component in a condition', '{on() ? <Kept><p>{s.n}</p><input /></Kept> : null}'],
  ['the only child of a component in a condition', '{on() ? <Kept><p title={s.n}>x<input /></p></Kept> : null}'],
  ['a fragment in it', '{on() ? <Kept><><p>{s.n}</p><input /></></Kept> : null}'],
  ['<Show>', '<Show when={() => on()}><Kept><p>{s.n}</p><input /></Kept></Show>'],
  ['a row of a <For>', '<For each={list} by={(k) => k}>{() => <Kept><p>{s.n}</p><input /></Kept>}</For>'],
  ['a keyed row', '{() => (on(), list.map((k) => <p key={k}>{s.n}<input /></p>))}'],
]

/** Each reads a context whose default is "light", inside a provider that says "dark". */
const PLACED: [string, string, string][] = [
  ['a component in a const', '() => { const icon = <Read />; const el = <p>{icon}</p>; return <Theme v="dark">{el}</Theme> }', '<p><i>dark</i></p>'],
  ['a component in a prop', '() => <Box icon={<p><Read /></p>} />', '<p><i>dark</i></p>'],
  ['an only child', '() => <Theme v="dark"><p>{read()}</p></Theme>', '<p>dark</p>'],
  ['one of two children', '() => <Theme v="dark"><p>{read()}</p><b>x</b></Theme>', '<p>dark</p><b>x</b>'],
  ['a component const in one of two children', '() => { const icon = <Read />; return <Theme v="dark"><h1>{icon} Title</h1><b>x</b></Theme> }', '<h1><i>dark</i> Title</h1><b>x</b>'],
  ['a .map() in one of two children', '() => <Theme v="dark"><ul>{[1].map(() => <li>{read()}</li>)}</ul><b>x</b></Theme>', '<ul><li>dark</li></ul><b>x</b>'],
  ['a <For> in one of two children', '() => <Theme v="dark"><ul><For each={[1]} by={(k) => k}>{() => <li>{read()}</li>}</For></ul><b>x</b></Theme>', '<ul><li>dark</li></ul><b>x</b>'],
  ['words around it in one of two children', '() => <Theme v="dark"><p>is {read()}</p><b>x</b></Theme>', '<p>is dark</p><b>x</b>'],
]

/**
 * An element that calls something is built where it stands, so it reads the context of the
 * component that has the JSX, as in 0.59 and with `h()`. `?` is what it reads.
 */
const OWN: [string, string, string][] = [
  ['a hook in a const', '() => { const el = <p>{useContext(T)}</p>; return <Theme v="dark">{el}</Theme> }', '<p>?</p>'],
  ['a call in a const', '() => { const el = <p>{read()}</p>; return <Theme v="dark">{el}</Theme> }', '<p>?</p>'],
  ['an attribute in a const', '() => { const el = <p title={read()}>x</p>; return <Theme v="dark">{el}</Theme> }', '<p title="?">x</p>'],
  ['a function in a const', '() => { const el = <p>{() => read()}</p>; return <Theme v="dark">{el}</Theme> }', '<p>?</p>'],
  ['a const in a const', '() => { const b = <b>{read()}</b>; const el = <p>{b}</p>; return <Theme v="dark">{el}</Theme> }', '<p><b>?</b></p>'],
  ['rows in a const', '() => { const el = [1].map(() => <p>{read()}</p>); return <Theme v="dark">{el}</Theme> }', '<p>?</p>'],
  ['a prop', '() => <Box icon={<p>{read()}</p>} />', '<p>?</p>'],
]

/**
 * Known limit, as in 0.59: string templates show another value here, and hydrating corrects
 * it with a warning. An element that holds a component is read when it is rendered, so it
 * shows the variable after its change. One of several children is read where the JSX
 * stands, so it does not see a provider around it.
 */
const ON_SERVER: Record<string, string> = {
  'a component inside an element': '<div><i>6</i></div>',
  'a component between plain values': '<div title="6">6<i>6</i></div>',
  'a condition around a component': '<div></div>',
  'a component next to a live condition': '<div><b><s>on</s></b><i>6</i></div>',
  'a component in a const': '<p><i>light</i></p>',
  'one of two children': '<p>light</p><b>x</b>',
  'a component const in one of two children': '<h1><i>light</i> Title</h1><b>x</b>',
  'a .map() in one of two children': '<ul><li>light</li></ul><b>x</b>',
  'a <For> in one of two children': '<ul><li>light</li></ul><b>x</b>',
  'words around it in one of two children': '<p>is light</p><b>x</b>',
}

/** `EL` reads the signal `x`. Is anything still bound to it after the page is gone? */
const LEFT: [name: string, jsx: string, isShown?: 'shown'][] = [
  ['a fallback of <Show> that is never shown', '<Show when={true} fallback={EL}><b>y</b></Show>'],
  ['a fallback of <Switch> that is never shown', '<Switch fallback={EL}><Match when={true}><b>y</b></Match></Switch>'],
  ['a prop the component does not use', '<Never icon={EL} />'],
  ['a prop that is shown', '<Card icon={EL} />', 'shown'],
  ['a const that is not returned', '{(() => { const unused = EL; return <b>y</b> })()}'],
]

const AGAIN: [string, string][] = [
  ['a fallback of <Show>', '<Show when={() => !on()} fallback={<s>{x()}</s>}><b>y</b></Show>'],
  ['a fallback of <Switch>', '<Switch fallback={<s>{x()}</s>}><Match when={() => !on()}><b>y</b></Match></Switch>'],
  ['a const in a ternary', '{on() ? el : null}'],
  ['a const in <Show>', '<Show when={() => on()}>{el}</Show>'],
  ['a prop in a condition of the component', '<Pick when={() => on()} icon={<s>{x()}</s>} />'],
  ['a const in an array', '{() => (on() ? [el, <i>i</i>] : [])}'],
]

/** Live expressions stay live, whatever happens to plain ones. */
const LIVE: [string, string, string][] = [
  ['a prop in a const', '(props) => { const el = <p>{props.x}</p>; return <div>{el}</div> }', '<div><p>?</p></div>'],
  ['a prop in a child', '(props) => <Card><p>{props.x}</p></Card>', '<div><p>?</p></div>'],
  ['a const from a prop, in a const', '(props) => { const t = props.x + "!"; const el = <p>{t}</p>; return <div>{el}</div> }', '<div><p>?!</p></div>'],
  ['a const from a prop, in a keyed row', '(props) => { const t = props.x + "!"; return <ul>{[1].map((k) => <li key={k}>{t}</li>)}</ul> }', '<ul><li>?!</li></ul>'],
]

/**
 * Setups, calls and unique ids, in document order and inside the right provider.
 * `h()` with an accessor for each call is what the others have to match.
 */
const ORDER_PARTS = `
const Ctx = createContext('none')
const P = (p) => { log.push('P'); provide(Ctx, 'P'); return p.children }
const Q = (p) => { log.push('Q'); provide(Ctx, 'Q'); return p.children }
const A = () => { log.push('A in ' + useContext(Ctx) + ' ' + createUniqueId()); return <i>a</i> }
const B = () => { log.push('B in ' + useContext(Ctx) + ' ' + createUniqueId()); return <b>b</b> }
const Box = (p) => { log.push('Box'); return <section><B />{p.slot}</section> }
const at = (what) => { log.push(what); return what }
`

const ORDER: [string, string, string][] = [
  ['an element, then a component', '<P><div class="k"><A /></div><B /></P>', 'P, A in P #1, B in P #2'],
  ['a component, then an element', '<P><B /><div class="k"><A /></div></P>', 'P, B in P #1, A in P #2'],
  ['a fragment', '<P><><div class="k"><A /></div><B /></></P>', 'P, A in P #1, B in P #2'],
  ['an array', '<P>{[<div class="k"><A /></div>, <B />]}</P>', 'P, A in P #1, B in P #2'],
  ['a prop', '<Box slot={<div class="k"><A /></div>} />', 'Box, B in none #1, A in none #2'],
  ['a provider inside the element', '<P><div class="k"><Q><p><A /></p><B /></Q></div><B /></P>', 'P, Q, A in Q #1, B in Q #2, B in P #3'],
  ['a call before it', '<P><p>{at("call")}</p><div class="k"><A /></div><B /></P>', 'P, call, A in P #1, B in P #2'],
  ['a call after it', '<P><div class="k"><A /></div><p>{at("call")}</p><B /></P>', 'P, A in P #1, call, B in P #2'],
  ['a call in its attribute', '<P><div title={at("attribute")}><A /></div><B /></P>', 'P, attribute, A in P #1, B in P #2'],
  ['an attribute of the root', '<div title={at("attribute")}><p title={at("inner")}><A /></p></div>', 'attribute, inner, A in none #1'],
]

const use = (body: string): string => `() => { const Text = (p) => <>{p.of}</>; let later = () => {}; ${body.replace(/return (?=[^;]*$)/, 'act.run = () => later(); return ')} }`
const uses = (): Scope => ({ open: signal(false), s: createStore({ t: 'old', rows: [] }), act: {} })

function later(scope: Scope): void {
  ;(scope.act as { run: () => void }).run()
  ;(scope.open as reactivity.Signal<boolean>).set(true)
}

/** The table says where a page is the one of `h()`, and where it is not. */
describe('uses of a variable with h()', () => {
  it.each(USES)('%s', async (_what, body, first, then, same) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { host, scope } = await start((source) => source, use(body), uses, 'mount')
    if (scope.act && 'run' in (scope.act as object)) later(scope)
    expect(clean(host) === `<main>${then || first}</main>`).toBe(same === 'h()')
  })
})

describe.each(backends)('%s: a value that cannot be read where the JSX stands', (_name, compile) => {
  const source = (jsx: string): string =>
    `${PARTS}const App = () => { let user = null; let first = "early"; const lazy = { get name() { return user.name } };
    fill(() => { user = { name: "Ada" }; first = "late" }); return <main>${jsx}</main> }`
  const make = () => {
    let run = (): void => {}
    const scope = { on: signal(false), x: signal('a'), fill: (f: () => void) => void (run = f), attrsOf: (u: { name: string }) => ({ title: u.name }) }

    return { scope, show: () => (run(), scope.on.set(true)) }
  }

  it.each([...GUARDED, ...GUARDED_IN_BROWSER])('is read when the content is mounted: %s', (_what, jsx, page) => {
    const { scope, show } = make()
    const host = document.createElement('div')
    open.push(dom.mount(core.h(evalApp(compile(source(jsx), 'client'), scope) as never, {}), host))
    expect(clean(host)).not.toContain('Ada')
    show()
    expect(clean(host)).toBe(`<main>${page}</main>`)
  })

  it.each(GUARDED)('is read when the content is mounted, over string templates: %s', async (_what, jsx, page) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { scope, show } = make()
    const host = document.createElement('div')
    host.innerHTML = await server.renderToString(core.h(evalApp(compile(source(jsx), 'templates'), make().scope) as never, {}))
    open.push(dom.hydrateRoot(host, core.h(evalApp(compile(source(jsx), 'client'), scope) as never, {})))
    expect(clean(host)).not.toContain('Ada')
    show()
    expect(clean(host)).toBe(`<main>${page}</main>`)
    expect(warn).not.toHaveBeenCalled()
  })

  const page = (body: string): string =>
    `${PARTS}const Page = () => { const user = null; ${body} }\nconst App = () => <section><ErrorBoundary fallback={() => <b>caught</b>}><Page /></ErrorBoundary></section>`

  it.each(MISSING)('is an error for the nearest boundary when it is missing at the mount too: %s', async (_what, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const App = core.h(evalApp(compile(page(body), 'client'), {}) as never, {})
    const host = document.createElement('div')
    open.push(dom.mount(App, host))
    expect(clean(host)).toBe('<section><b>caught</b></section>')
    const html = await server.renderToString(core.h(evalApp(compile(page(body), 'templates'), {}) as never, {}))
    const hydrated = document.createElement('div')
    hydrated.innerHTML = html
    expect(clean(hydrated)).toBe('<section><b>caught</b></section>')
    open.push(dom.hydrateRoot(hydrated, App))
    expect(clean(hydrated)).toBe('<section><b>caught</b></section>')
  })

  it.each(MISSING)('is an error for the nearest boundary when only the server had it: %s', async (_what, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onServer = page(body).replace('const user = null', 'const user = { name: "Ada" }')
    const host = document.createElement('div')
    host.innerHTML = await server.renderToString(core.h(evalApp(compile(onServer, 'templates'), {}) as never, {}))
    expect(clean(host)).not.toContain('caught')
    open.push(dom.hydrateRoot(host, core.h(evalApp(compile(page(body), 'client'), {}) as never, {})))
    expect(clean(host)).toBe('<section><b>caught</b></section>')
  })

  it.each([
    ['in the element of its component', '<main>{el}</main>'],
    ['in another component', '<Card>{el}</Card>'],
    ['in another component, next to a second child', '<Card>{el}<i>b</i></Card>'],
  ])('what it had bound before the error ends with it: %s', (_what, jsx) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const x = signal('a')
    // Not a bare `{x()}`: `subscriberCount` does not count the updater of that one.
    const body = `const el = <p title={x() + '!'}><i>{x() + '!'}</i>{user.name.trim()}</p>; return ${jsx}`
    const host = document.createElement('div')
    open.push(dom.mount(core.h(evalApp(compile(page(body), 'client'), { x }) as never, {}), host))
    expect(clean(host)).toBe('<section><b>caught</b></section>')
    expect(x.debug().subscriberCount).toBe(0)
  })

  it('an element that is built stays with its component when what follows it throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const x = signal('a')
    const body = "const el = <p title={x() + '!'}>{x() + '!'}</p>; return <main>{el}<i>{user.name}</i></main>"
    const host = document.createElement('div')
    open.push(dom.mount(core.h(evalApp(compile(page(body), 'client'), { x }) as never, {}), host))
    expect(clean(host)).toBe('<section><b>caught</b></section>')
    expect(x.debug().subscriberCount).toBe(0)
  })

  it.each(['mount', 'hydrateRoot'] as const)('names the component that has the JSX when there is no boundary: %s', (start) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const body = '() => { const user = null; const el = <p>{user.name}</p>; return <Card>{el}</Card> }'
    const App = core.h(evalApp(compile(`${PARTS}const Page = ${body}\nconst App = () => <Page />`, 'client'), {}) as never, {})
    const host = document.createElement('div')
    open.push(start === 'mount' ? dom.mount(App, host) : dom.hydrateRoot(host, App))
    expect(error.mock.calls.map(([message]) => message).join()).toMatch(/^\[Pyreon\] (<Page> threw during setup|Error hydrating component <Page>):/)
  })
})

it.each(backends.flatMap(([name, compile]) => OWN.map(([what, body, page]) => [name, what, compile, body, page] as const)))(
  '%s: string templates read the context of the component that has the JSX too: %s',
  async (_name, _what, compile, body, page) => {
    const App = evalApp(compile(`${PARTS}const App = ${body}`, 'templates'), {})
    const host = document.createElement('div')
    host.innerHTML = await server.renderToString(core.h(App as never, {}))
    expect(clean(host)).toBe(page.replace('?', 'light'))
  },
)

describe.each(backends)('%s: components run in document order', (_name, compile) => {
  const paths: [string, (source: string) => string][] = [
    ['h()', (source) => source.replaceAll('{at(', '{() => at(')],
    ['the client', (source) => compile(source, 'client')],
    ['the plain server render', (source) => compile(source, 'server')],
    ['string templates', (source) => compile(source, 'templates')],
  ]

  describe.each(paths)('%s', (path, emit) => {
    it.each(ORDER)('%s', async (_what, jsx, order) => {
      const log: string[] = []
      const App = core.h(evalApp(emit(`${ORDER_PARTS}const App = () => ${jsx}`), { log }) as never, {})
      if (path === 'h()' || path === 'the client') open.push(dom.mount(App, document.createElement('div')))
      else await server.renderToString(App)
      const ids = [...new Set(log.flatMap((entry) => entry.match(/\S*-\d+$/)?.[0] ?? []))]
      // String templates read a value in the content of a component where the JSX stands, as in 0.59.
      const inOrder = path === 'string templates' && order.includes('call') ? ['call', ...order.split(', ').filter((entry) => entry !== 'call')].join(', ') : order
      expect(log.map((entry) => entry.replace(/\S*-\d+$/, (id) => `#${ids.indexOf(id) + 1}`)).join(', ')).toBe(inOrder)
    })
  })
})

describe.each(backends)('%s: a compiled element is built when it is mounted', (_name, compile) => {
  describe.each<Mode>(['mount', 'hydrate', 'hydrate from templates'])('%s', (mode) => {
    it.each(VALUES)('takes plain values where the JSX stands: %s', async (what, body, page) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const onServer = mode === 'hydrate from templates' ? ON_SERVER[what] : undefined
      const { host } = await start(compile, body, none, mode, onServer)
      expect(clean(host)).toBe(page)
      expect(warn.mock.calls.length > 0).toBe(onServer !== undefined)
    })

    // As in 0.59. On the h() path the section is no template, so its content waits for the mount.
    it.skipIf(_name.includes('h()'))('takes the value of the JSX in the content of a component in a kept element', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const body = '() => { let n = 5; const el = <section><Card><p>{n}</p></Card></section>; n = 6; return el }'
      const { host } = await start(compile, body, none, mode, false)
      expect(clean(host)).toBe('<section><div><p>5</p></div></section>')
    })

    it.each(BUILT)('reads plain values when it is built: %s', async (_what, body, page) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { host } = await start(compile, body, none, mode, false)
      expect(clean(host)).toBe(page)
      // The server had the value of the JSX: hydrating corrects it and says so.
      const isCorrected = mode === 'hydrate' || (mode !== 'mount' && ['a row with a key', 'in a fragment', 'two children of a component'].includes(_what))
      expect(warn.mock.calls.length > 0).toBe(isCorrected)
    })

    it.each(USES)('shows what is there at that moment: %s', async (what, body, first, then) => {
      // The plain server render makes `user.name` with the JSX, as h() does, and fails.
      if (mode === 'hydrate' && what === 'a handler sets what was not there') return
      const { host, scope } = await start(compile, use(body), uses, mode, false)
      expect(clean(host)).toBe(`<main>${first}</main>`)
      later(scope)
      expect(clean(host)).toBe(`<main>${then || first}</main>`)
    })

    it.each(POSITIONS)('follows a signal that is written before the mount and after it: %s', async (_what, body) => {
      const make = (): Scope => ({ x: signal('a'), yes: true })
      const source = body.replace('write()', "x.set('b')").replace('EL', '<p title={x()}>{x()} {`${x()}!`}</p>').replace('KEYED', '<p key={k} title={x()}>{x()} {`${x()}!`}</p>')
      const { host, scope } = await start(compile, `() => { ${source} }`, make, mode, false)
      expect(host.querySelector('p')!.outerHTML.replace(/<!--[^>]*-->/g, '')).toBe('<p title="b">b b!</p>')
      ;(scope.x as reactivity.Signal<string>).set('c')
      expect(host.querySelector('p')!.outerHTML.replace(/<!--[^>]*-->/g, '')).toBe('<p title="c">c c!</p>')
    })

    it.each(MIXED)('takes a plain value next to a live one where the JSX stands: %s', async (what, body, page, atRender) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const onServer = mode === 'hydrate from templates' ? (atRender ?? page.replaceAll('?', 'a')) : false
      const { host, scope } = await start(compile, body, () => ({ x: signal('a') }), mode, onServer)
      expect(clean(host)).toBe(page.replaceAll('?', 'a'))
      ;(scope.x as reactivity.Signal<string>).set('b')
      expect(clean(host)).toBe(page.replaceAll('?', 'b'))
      // The plain server render reads the whole text when it renders the element, as in 0.59.
      // A list with keys is corrected without a warning.
      const isReported = what !== 'a counter in a keyed .map()' && (mode === 'hydrate' || (mode !== 'mount' && atRender !== undefined))
      expect(warn.mock.calls.length > 0).toBe(isReported)
    })

    it('reads one expression that mixes both when it is mounted, in an element that waits', async () => {
      const body = '() => { let n = 5; const el = <Card><p>{`${n} ${x()}`}</p></Card>; n = 6; return el }'
      const { host } = await start(compile, body, () => ({ x: signal('a') }), mode)
      expect(clean(host)).toBe('<div><p>6 a</p></div>')
    })

    // A `const` with a call is built where it stands (`rows-that-count.test.ts`), but not when it adopts HTML.
    it('reads it where the JSX stands in a const, when it is not hydrated', async () => {
      const body = '() => { let n = 5; const el = <p>{`${n} ${x()}`}</p>; n = 6; return <div>{el}</div> }'
      const { host } = await start(compile, body, () => ({ x: signal('a') }), mode, false)
      expect(clean(host)).toBe(mode === 'mount' ? '<div><p>5 a</p></div>' : '<div><p>6 a</p></div>')
    })

    it.each(PLACED)('reads the context of the place it is mounted in: %s', async (what, body, page) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const onServer = mode === 'hydrate from templates' ? ON_SERVER[what] : undefined
      const { host } = await start(compile, body, none, mode, onServer)
      expect(clean(host)).toBe(page)
      expect(warn.mock.calls.length > 0).toBe(onServer !== undefined)
    })

    // Known limit, as in 0.59: an element that adopts the server's HTML is built where it is placed.
    it.each(OWN)('reads the context of its own component, unless it is hydrated: %s', async (_what, body, page) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { host } = await start(compile, body, none, mode, false)
      expect(clean(host)).toBe(page.replace('?', mode === 'mount' ? 'light' : 'dark'))
    })

    it.each(LEFT)('leaves no binding behind: %s', async (_what, jsx) => {
      // Not a bare `{x()}`: `subscriberCount` does not count the updater of that one.
      const page = `() => <main>${jsx.replace('EL', "<s title={x() + '!'}>{x() + '!'}</s>")}</main>`
      const { stop, scope } = await start(compile, page, () => ({ x: signal('a') }), mode)
      open.length = 0
      stop()
      expect((scope.x as reactivity.Signal<string>).debug().subscriberCount).toBe(0)
    })

    // Known limit, as in 0.59: nobody knows what `seen()` does, so the element is built where it stands.
    it.each(LEFT)('leaves the binding of an element with a call behind, unless it is shown: %s', async (_what, jsx, isShown) => {
      const make = (): Scope => ({ x: signal('a'), seen: vi.fn() })
      const { stop, scope } = await start(compile, `() => <main>${jsx.replace('EL', '<s>{() => seen(x())}</s>')}</main>`, make, mode)
      open.length = 0
      stop()
      const seen = scope.seen as ReturnType<typeof vi.fn>
      const before = seen.mock.calls.length
      ;(scope.x as reactivity.Signal<string>).set('b')
      expect(seen.mock.calls.length).toBe(isShown || mode !== 'mount' ? before : before + 1)
    })

    it.each(AGAIN)('follows its signals after it was hidden and shown again: %s', async (_what, jsx) => {
      const make = (): Scope => ({ x: signal('a'), on: signal(true) })
      const { host, scope } = await start(compile, `() => { const el = <s>{x()}</s>; return <main>${jsx}</main> }`, make, mode)
      const x = scope.x as reactivity.Signal<string>
      const on = scope.on as reactivity.Signal<boolean>
      const text = (): string | null | undefined => host.querySelector('s')?.textContent
      expect(text()).toBe('a')
      x.set('b')
      expect(text()).toBe('b')
      on.set(false)
      expect(text()).toBeUndefined()
      x.set('c')
      on.set(true)
      expect(text()).toBe('c')
      x.set('d')
      expect(text()).toBe('d')
    })

    it.each(LIVE)('keeps a live value live: %s', async (_what, body, page) => {
      const make = (): Scope => ({ s: signal('a') })
      const { host, scope } = await start(compile, `() => <Page x={s()} />\nconst Page = ${body}`, make, mode)
      expect(clean(host)).toBe(page.replace('?', 'a'))
      ;(scope.s as reactivity.Signal<string>).set('b')
      expect(clean(host)).toBe(page.replace('?', 'b'))
    })

    it.each(LOADED)('reads what a store has when it is mounted: %s', async (_what, jsx, page) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const make = (): Scope => {
        const s = createStore({ loading: true, title: '', count: 0, user: null as { name: string } | null, rows: [{ t: 'one' }, { t: 'two' }] })

        return { s, x: signal('a') }
      }
      const body = `() => { let n = 5; const path = ['a']; const box = createRef(); const Text = (p) => <>{p.of}</>
        const el = <em>{s.title}</em>; const view = <main><b ref={box} id="b">b</b>${jsx}</main>; n = 6; path.push('b'); return view }`
      const { host, scope } = await start(compile, body, make, mode)
      expect(clean(host)).toBe(/^<Switch|^<Show when={\(\) => s.loading|^<Pick/.test(jsx) ? clean(host) : '<main><b id="b">b</b></main>')
      const s = scope.s as { loading: boolean; title: string; count: number; user: { name: string } | null; note: string }
      s.note = 'new'
      s.title = 'T'
      s.count = 3
      s.user = { name: 'Ada' }
      s.loading = false
      expect(clean(host)).toBe(`<main><b id="b">b</b>${page.replace('{T}', _name.includes('h()') ? '' : 'T').replace('{N}', _name.includes('h()') ? '5' : '6')}</main>`)
      expect(warn).not.toHaveBeenCalled()
    })

    // A counter in the attributes and in the spread: the page of the server, and every number once.
    it.each([
      ['a child', '<Card><p id={`a${++n}`} {...field(++n)}>b</p></Card>', true],
      ['of <Show>', '<Show when={() => on()}><p id={`a${++n}`} {...field(++n)}>b</p></Show>', true],
      ['no child of a component', '<div><p id={`a${++n}`} {...field(++n)}>b</p></div>', false],
    ])('counts as the server does next to a spread: %s', async (_what, jsx) => {
      const make = (): Scope => ({ on: signal(true), field: (n: number) => ({ lang: `n${n}` }) })
      const body = `() => { let n = 0; return <main>${jsx}</main> }`
      const page = await server.renderToString(core.h(evalApp(compile(`${PARTS}const App = ${body}`, 'server'), make()) as never, {}))
      const { host } = await start(compile, body, make, mode)
      expect(clean(host)).toBe(page.replace(/<!--[^>]*-->/g, ''))
    })

    it('reads each value once when it is shown again', async () => {
      const make = (): Scope => {
        const reads: string[] = []
        const scope: Scope = { on: signal(true), x: signal(1), reads }
        // Of the scope, because the page puts its own `x` there.
        const noted = (what: string) => (reads.push(what), `${what}${(scope.x as Signal<number>)()}`)

        return Object.assign(scope, { box: { get t() { return noted('t') }, get i() { return noted('i') } }, noted })
      }
      const jsx = '<Show when={() => on()}><p title={box.t} id={box.i} {...{ lang: noted("s") }}>b</p></Show>'
      const { host, scope } = await start(compile, `() => <main>${jsx}</main>`, make, mode)
      const on = scope.on as reactivity.Signal<boolean>
      const reads = scope.reads as string[]
      expect(reads.toSorted()).toEqual(['i', 's', 't'])
      on.set(false)
      reads.length = 0
      ;(scope.x as reactivity.Signal<number>).set(2)
      expect(reads).toEqual([])
      on.set(true)
      expect(reads.toSorted()).toEqual(['i', 's', 't'])
      expect(clean(host)).toBe('<main><p title="t2" id="i2" lang="s2">b</p></main>')
    })

    it('gives each row its number next to a spread', async () => {
      const body = '() => { let n = 0; return <main>{[1, 2].map((r) => { n++; return <Card><p title={n} {...{ lang: x() + r }}>{n}</p></Card> })}</main> }'
      const { host } = await start(compile, body, () => ({ x: signal('a') }), mode)
      expect(clean(host)).toBe('<main><div><p title="1" lang="a1">1</p></div><div><p title="2" lang="a2">2</p></div></main>')
    })

    // The plain server render makes the value with the JSX, as h() does, and fails.
    it.skipIf(mode === 'hydrate')('reads a property of a store that is not there yet when it is mounted', async () => {
      const make = (): Scope => ({ s: createStore({ user: null }) })
      const { host, scope } = await start(compile, '() => <main><Show when={() => s.user}><p>{s.user.name}</p></Show></main>', make, mode, false)
      expect(clean(host)).toBe('<main></main>')
      ;(scope.s as { user: unknown }).user = { name: 'Ada' }
      expect(clean(host)).toBe('<main><p>Ada</p></main>')
    })

    it.each(KEPT)('does not rebuild what is around it when a store changes: %s', async (_what, jsx) => {
      const setups = vi.fn()
      const make = (): Scope => ({ s: createStore({ n: 1 }), on: signal(true), setups })
      const body = `() => { const yes = true; const list = [1]; const Kept = (p) => { setups(); return <section>{p.icon}{p.children}</section> }; return <main>${jsx}</main> }`
      const { host, scope } = await start(compile, body, make, mode)
      const input = host.querySelector('input')!
      input.value = 'typed'
      const before = setups.mock.calls.length
      ;(scope.s as { n: number }).n = 2
      expect(host.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
      expect(setups.mock.calls.length).toBe(before)
    })

    // Taken where the JSX stands, so the accessor around it reads the store.
    it('is followed by the accessor that makes it: rows without a key, an element, a condition in a component, a prop', async () => {
      const make = (): Scope => ({ s: createStore({ rows: [{ t: 'a' }, { t: 'b' }], n: 1 }), yes: true, on: signal(true) })
      const body =
        '() => <main>{() => s.rows.map((r) => <li>{r.t}</li>)}{() => <p>{s.n}</p>}{on() ? <Card>{yes && <i>{s.n}</i>}</Card> : null}{on() ? <Card icon={<b>{s.n}</b>} /> : null}</main>'
      const { host, scope } = await start(compile, body, make, mode)
      expect(clean(host)).toBe('<main><li>a</li><li>b</li><p>1</p><div><i>1</i></div><div><b>1</b></div></main>')
      const s = scope.s as { rows: { t: string }[]; n: number }
      s.rows[0]!.t = 'c'
      s.n = 2
      expect(clean(host)).toBe('<main><li>c</li><li>b</li><p>2</p><div><i>2</i></div><div><b>2</b></div></main>')
    })

    it('counts its rows and reads the store in one text', async () => {
      const make = (): Scope => ({ s: createStore({ rows: [{ id: 1, t: 'a' }, { id: 2, t: 'b' }] }) })
      const body = '() => { let n = 0; return <ul>{s.rows.map((r) => { n++; return <li key={r.id} title={n}>{n}. {r.t}</li> })}</ul> }'
      expect(clean((await start(compile, body, make, mode)).host)).toBe('<ul><li title="1">1. a</li><li title="2">2. b</li></ul>')
      const cards = '() => { let n = 0; return <ul>{s.rows.map((r) => { n++; return <Card><li title={n}>{n}. {r.t}</li></Card> })}</ul> }'
      // As in 0.59 the server reads the only child of a component when it renders it: 2 and 2.
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const onServer = mode === 'hydrate from templates' ? '<ul><div><li title="2">2. a</li></div><div><li title="2">2. b</li></div></ul>' : undefined
      expect(clean((await start(compile, cards, make, mode, onServer)).host)).toBe('<ul><div><li title="1">1. a</li></div><div><li title="2">2. b</li></div></ul>')
    })

    it.each(TOTALS)('counts in the JSX, next to a store: %s', async (_what, row) => {
      const make = (): Scope => ({ s: createStore({ rows: [{ id: 1, q: 2 }, { id: 2, q: 3 }, { id: 3, q: 4 }], unit: 'kg' }) })
      const body = `() => { let sum = 0; const seen = []; return <ul>{s.rows.map((r) => ${row})}</ul> }`
      const rows = ['2', '5', '9'].map((sum) => `<li title="kg">${sum}</li>`).join('')
      expect(clean((await start(compile, body, make, mode)).host)).toBe(`<ul>${rows}</ul>`)
    })


    it('is two elements when it is used in two places, both alive', async () => {
      const make = (): Scope => ({ x: signal('a') })
      const { host, scope } = await start(compile, '() => { const el = <s>{x()}</s>; return <main><i>{el}</i><b>{el}</b></main> }', make, mode)
      expect(clean(host)).toBe('<main><i><s>a</s></i><b><s>a</s></b></main>')
      ;(scope.x as reactivity.Signal<string>).set('b')
      expect(clean(host)).toBe('<main><i><s>b</s></i><b><s>b</s></b></main>')
    })

    it('reads a plain value again when it is built again, and keeps one that was taken', async () => {
      const make = (): Scope => ({ on: signal(true), act: {} })
      const body =
        '() => { let n = 5; act.run = () => { n++ }; const el = <b>{n}</b>; return <main><Show when={() => on()}><p>{n}</p></Show>{() => (on() ? el : null)}</main> }'
      const { host, scope } = await start(compile, body, make, mode)
      const on = scope.on as reactivity.Signal<boolean>
      expect(clean(host)).toBe('<main><p>5</p><b>5</b></main>')
      ;(scope.act as { run: () => void }).run()
      expect(clean(host)).toBe('<main><p>5</p><b>5</b></main>')
      on.set(false)
      on.set(true)
      expect(clean(host)).toBe('<main><p>6</p><b>5</b></main>')
    })

    it('keeps the running total of a row that is hidden and shown again', async () => {
      const row = '<li>{format(sum)}</li>'
      const body = `() => { let sum = 0; const rows = items.map((r) => { sum += r.q; return ${row} }); return <Show when={() => on()}><ul>{rows}</ul></Show> }`
      const scope = (): Scope => ({ on: signal(true), items: [{ q: 5 }, { q: 6 }], format: (n: number) => `${n}` })
      const { host, scope: mine } = await start(compile, body, scope, mode, false)
      const page = '<ul><li>5</li><li>11</li></ul>'
      // Hydrated, the rows are made of what the server sent, and read again.
      if (mode === 'mount') expect(clean(host)).toBe(page)
      ;(mine.on as Signal<unknown>).set(false)
      expect(clean(host)).toBe('')
      ;(mine.on as Signal<unknown>).set(true)
      if (mode === 'mount') expect(clean(host)).toBe(page)
    })

    it('a function follows its signals and reads the context around it, also with a call in it', async () => {
      const body = `() => { const text = () => <i>{format(x())}{read()}</i>; return <Theme v="dark"><Show when={() => on()} fallback={() => <p>{format(x())}</p>}>{text}</Show></Theme> }`
      const scope = (): Scope => ({ on: signal(true), x: signal('a'), format: (v: string) => `[${v}]` })
      const { host, scope: mine } = await start(compile, body, scope, mode)
      const seen = [clean(host)]
      for (const [on, x] of [[false, 'b'], [true, 'c'], [true, 'd'], [false, 'e'], [false, 'f']] as const) {
        ;(mine.x as Signal<unknown>).set(x)
        ;(mine.on as Signal<unknown>).set(on)
        seen.push(clean(host))
      }
      expect(seen).toEqual(['<i>[a]dark</i>', '<p>[b]</p>', '<i>[c]dark</i>', '<i>[d]dark</i>', '<p>[e]</p>', '<p>[f]</p>'])
    })

    it('calls its ref at the mount, and with null when it is hidden', async () => {
      const calls: string[] = []
      const make = (): Scope => ({ on: signal(true), calls, r: (el: Element | null) => void calls.push(el ? el.tagName : 'null') })
      const { scope } = await start(compile, '() => { const el = <p ref={r}>x</p>; calls.push("made"); return <main>{on() ? el : null}</main> }', make, mode)
      expect(calls.splice(0).filter((c, i, all) => all.lastIndexOf(c) === i)).toEqual(['made', 'P'])
      ;(scope.on as reactivity.Signal<boolean>).set(false)
      expect(calls).toEqual(['null'])
    })
  })
})
