/**
 * A row that calls something and depends on the rows before it: a running total
 * (`{format(sum.q)}`), a heading for the first row of a group (`{seen.has(r.group)}`).
 *
 * An element that is a value is built where it is mounted, and by then the last row has
 * counted. So one is built where its JSX stands when code runs in between
 * (`built-here.ts` in the compiler), and the page is the one of 0.59.
 *
 * Through each compiler backend, mounted and as string templates of the server.
 */
import * as core from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

const PARTS = `
const rows = [{ g: 'a', t: '1', q: 1 }, { g: 'a', t: '2', q: 4 }, { g: 'b', t: '3', q: 4 }]
const format = (x) => '#' + x
const money = { format }
const Card = (p) => <section>{p.children}</section>
const Box = (p) => <section>{p.icon}</section>
const Kid = () => <i>k</i>
const Hide = (p) => <section>{() => p.when() ? p.icon : null}</section>
`

/** Name, body of `App`, the text of each `<li>` or its `title`. */
type Case = [name: string, body: string, page: string]

const list = (before: string, row: string): string => `${before}; return <ul>{rows.map((r) => ${row})}</ul>`
const total = (row: string): string => list('let sum = 0', `{ sum += r.q; ${row} }`)
const pushed = (before: string, loop: string): string => `const out = []; ${before}; ${loop} return <ul>{out}</ul>`

const RIGHT: Case[] = [
  // What the row does.
  ['a total in an object', list('const sum = { q: 0 }', '{ sum.q += r.q; return <li>{format(sum.q)}</li> }'), '#1 #5 #9'],
  ['a heading for each group', list('const seen = new Set()', "{ const el = <li>{seen.has(r.g) ? '' : r.g}{r.t}</li>; seen.add(r.g); return el }"), 'a1 2 b3'],
  ['the size of a Set', list('const seen = new Set()', '{ seen.add(r.g); return <li>{format(seen.size)}</li> }'), '#1 #1 #2'],
  ['a Map that counts', list('const n = new Map()', '{ n.set(r.g, (n.get(r.g) ?? 0) + 1); return <li>{n.get(r.g)}</li> }'), '1 2 1'],
  ['a list that grows', list('const all = []', "{ all.push(r.t); return <li>{all.map((x) => x).join('')}</li> }"), '1 12 123'],
  ['a list that starts anew', list('let all = [], g', "{ if (r.g !== g) { all = []; g = r.g } all.push(r.t); return <li>{all.join('')}</li> }"), '1 12 3'],
  ['a variable', total('return <li>{format(sum)}</li>'), '#1 #5 #9'],
  ['a variable, in a pattern', list('let n = 0', '{ [n] = [n + 1]; return <li>{format(n)}</li> }'), '#1 #2 #3'],
  ['a comma', list('let n = 0', '(n++, <li>{format(n)}</li>)'), '#1 #2 #3'],
  ['a const that counts', list('let n = 0', '{ const at = ++n; return <li>{format(n)}</li> }'), '#1 #2 #3'],
  ['a const with the length of the list', list('const all = []', '{ const at = all.push(r); return <li>{format(all.length)}</li> }'), '#1 #2 #3'],
  ['a const with a function that counts', list('let n = 0; const add = (x) => { n++; return x }', '{ const x = add(r); return <li>{format(n)}</li> }'), '#1 #2 #3'],
  ['a function that calls another one', list('let n = 0; const put = () => { n++ }; const add = (x) => { const y = put(); return x }', '{ const x = add(r); return <li>{format(n)}</li> }'), '#1 #2 #3'],
  ['a condition with a function that counts', list('let n = 0; const add = () => ++n', '{ if (!add()) return null; return <li>{format(n)}</li> }'), '#1 #2 #3'],

  // How it reads it.
  ['Math.round()', total('return <li>{Math.round(sum)}</li>'), '1 5 9'],
  ['a method', total('return <li>{money.format(sum)}</li>'), '#1 #5 #9'],
  ['an array', total("return <li>{[r.t, sum].join(':')}</li>"), '1:1 2:5 3:9'],
  ['a helper that reads it', list('let sum = 0; const show = () => format(sum)', '{ sum += r.q; return <li>{show()}</li> }'), '#1 #5 #9'],
  ['a function in the JSX', total('return <li>{() => format(sum)}</li>'), '#1 #5 #9'],
  ['a function without a call', total('return <li>{() => sum}</li>'), '1 5 9'],
  ['an attribute', total('return <li title={format(sum)}>x</li>'), '#1 #5 #9'],
  ['a spread', total('return <li {...{ title: format(sum) }}>x</li>'), '#1 #5 #9'],
  ['an inner element', total('return <li><b>{format(sum)}</b></li>'), '#1 #5 #9'],
  ['a condition in it', total('return <li>{r.q ? <b>{format(sum)}</b> : null}</li>'), '#1 #5 #9'],

  // Where the row stands.
  ['a list above the return', 'let sum = 0; const out = rows.map((r) => { sum += r.q; return <li>{format(sum)}</li> }); return <ul>{out}</ul>', '#1 #5 #9'],
  ['a prop', total('return <Box icon={<li>{format(sum)}</li>} />'), '#1 #5 #9'],
  ['one of two rows', total("return r.q > 1 ? <li>{format(sum)}</li> : <li>first {format(sum)}</li>"), 'first #1 #5 #9'],
  ['a function that makes the row', list('let sum = 0; const row = () => <li>{format(sum)}</li>', '{ sum += r.q; return row() }'), '#1 #5 #9'],
  ['a function that counts and makes the row', list('let sum = 0; const row = (r) => { sum += r.q; return <li>{format(sum)}</li> }', 'row(r)'), '#1 #5 #9'],
  ['the same, given to .map()', 'let sum = 0; const row = (r) => { sum += r.q; return <li>{format(sum)}</li> }; return <ul>{rows.map(row)}</ul>', '#1 #5 #9'],
  ['reduce()', 'let sum = 0; return <ul>{rows.reduce((out, r) => { sum += r.q; out.push(<li>{format(sum)}</li>); return out }, [])}</ul>', '#1 #5 #9'],
  ['a loop', pushed('let sum = 0', 'for (const r of rows) { sum += r.q; out.push(<li>{format(sum)}</li>) }'), '#1 #5 #9'],
  ['a loop that counts below', pushed('let i = 0', 'while (i < 3) { out.push(<li>{format(i)}</li>); i++ }'), '#0 #1 #2'],
  ['a loop over a variable from above', pushed('let n', 'for (n of [1, 2, 3]) out.push(<li>{format(n)}</li>);'), '#1 #2 #3'],
  ['a loop with a var', pushed('', 'for (var i = 0; i < 3; i++) out.push(<li>{format(i)}</li>);'), '#0 #1 #2'],
  ['a var in a loop', pushed('', 'for (const r of rows) { var t = r.t; out.push(<li>{format(t)}</li>) }'), '#1 #2 #3'],

  // An accessor: mounted as soon as it has run.
  ['changed above, in an accessor', 'let n = 1; return <ul>{() => { n++; return <li>{format(n)}</li> }}</ul>', '#2'],
  ['changed below, in an accessor', 'let n = 1; return <ul>{() => { const el = <li>{format(n)}</li>; n++; return el }}</ul>', '#1'],
  ['changed below, in what the component returns', 'let n = 1; return () => { const el = <li>{format(n)}</li>; n++; return el }', '#1'],

  // Not a row: changed between the element and its place.
  ['an assignment below', 'let n = 1; const el = <li>{format(n)}</li>; n = 2; return <ul>{el}</ul>', '#1'],
  ['a change below', 'const s = { n: 1 }; const el = <li>{format(s.n)}</li>; s.n++; return <ul>{el}</ul>', '#1'],
  ['a method below', "const seen = new Set(['a']); const el = <li>{format(seen.size)}</li>; seen.add('b'); return <ul>{el}</ul>", '#1'],
  ['a function of the component below', 'let n = 1; const bump = () => { n++ }; const el = <li>{format(n)}</li>; bump(); return <ul>{el}</ul>', '#1'],
  ['a loop below', 'let n = 1; const el = <li>{format(n)}</li>; for (const r of rows) n += r.q; return <ul>{el}</ul>', '#1'],
]

/** These wait for their mount in any case, as in 0.59. The compiler warns (`variable-read-late`). */
const LAST: [...Case, server: string][] = [
  ['a row with a key', total('return <li key={r.t}>{format(sum)}</li>'), '#9 #9 #9', '#9 #9 #9'],
  ['a fragment', total('return <><li>{format(sum)}</li></>'), '#9 #9 #9', '#1 #5 #9'],
  ['a fragment with a component', total('return <><li>{format(sum)}</li><Kid /></>'), '#9 #9 #9', '#1 #5 #9'],
  ['the content of a component', total('return <Card><li>{format(sum)}</li></Card>'), '#9 #9 #9', '#9 #9 #9'],
  ['the content of a component, in a fragment', total('return <Card><><li>{format(sum)}</li></></Card>'), '#9 #9 #9', '#1 #5 #9'],
  ['a tag without content', total('return <li title={format(sum)} />'), '#9 #9 #9', '#1 #5 #9'],
]

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const texts = (host: Element): string => [...host.querySelectorAll('li')].map((li) => li.getAttribute('title') ?? li.textContent).join(' ')
const app = (body: string): string => `${PARTS}const App = () => { ${body} }`

function mounted(compile: Compile, body: string, scope = {}): HTMLElement {
  const host = document.createElement('div')
  open.push(dom.mount(core.h(evalApp(compile(app(body), 'client'), scope) as never, {}), host))

  return host
}

async function rendered(compile: Compile, body: string, scope = {}): Promise<HTMLElement> {
  const host = document.createElement('div')
  host.innerHTML = await server.renderToString(core.h(evalApp(compile(app(body), 'templates'), scope) as never, {}))

  return host
}

describe.each(backends)('%s: a row that counts, and calls something', (_name, compile) => {
  it.each(RIGHT)('shows its own value: %s', async (_what, body, page) => {
    expect(texts(mounted(compile, body))).toBe(page)
    expect(texts(await rendered(compile, body))).toBe(page)
  })

  it.each(LAST)('shows the last value: %s', async (_what, body, page, onServer) => {
    expect(texts(mounted(compile, body))).toBe(page)
    expect(texts(await rendered(compile, body))).toBe(onServer)
  })

  // `add` and `last` are of another module, so the compiler cannot look into them.
  it.each([
    ['its result in a const', '{ const x = add(r); return <li>{last()}</li> }'],
    ['in a condition', '{ if (!add(r)) return null; return <li>{last()}</li> }'],
    ['a method', '{ const x = store.add(r); return <li>{last()}</li> }'],
    ['given what the row reads', '{ const x = store.count(sum, r); return <li>{format(sum.q)}</li> }', '#1 #5 #9'],
  ])('sees what a function changes that the compiler cannot look into: %s', async (_what, row, page = '1 5 9') => {
    const scope = (): object => {
      let n = 0
      const add = (r: { q: number }): number => (n += r.q)

      return { add, last: () => n, store: { add, count: (sum: { q: number }, r: { q: number }) => (sum.q += r.q) } }
    }
    const body = list('const sum = { q: 0 }', row)
    expect(texts(mounted(compile, body, scope()))).toBe(page)
    expect(texts(await rendered(compile, body, scope()))).toBe(page)
  })

  it('sees what a function changes below an element, when it is given what the element reads', async () => {
    const scope = { add: (s: { n: number }) => ++s.n }
    const body = 'const s = { n: 1 }; const el = <li>{format(s.n)}</li>; add(s); return <ul>{el}</ul>'
    expect(texts(mounted(compile, body, scope))).toBe('#1')
    expect(texts(await rendered(compile, body, scope))).toBe('#1')
  })

  // `onClick` changes the variable too, so the compiler does not hand each row its value.
  // Known limit, as in 0.59 (`onServer`): the server reads the only child of a component, and
  // an element that holds one, when it renders them.
  it.each([
    ['an element in braces', '<Card><li title={n}>{<i>{r.t}</i>}</li></Card>', '1 2 3', '3 3 3'],
    ['with a key', '<li key={r.t} title={n}>{<i>{r.t}</i>}</li>'],
    ['without a child', '<Card><li title={n} /></Card>', '1 2 3', '3 3 3'],
    ['next to a component', '<li title={n}><Kid /><b>{r.t}</b></li>', '1 2 3', '3 3 3'],
    ['a template in it, which waits for its mount', '<div><Kid /><li title={n}><b>{r.t}</b></li></div>', '3 3 3'],
  ])('shows its own value on the client, for a tag that is no template: %s', async (_what, row, page = '1 2 3', onServer = page) => {
    const body = `let n = 0; const add = () => { n++ }; const out = rows.map((r) => { n++; return ${row} }); return <ul onClick={add}>{out}</ul>`
    expect(texts(mounted(compile, body))).toBe(page)
    expect(texts(await rendered(compile, body))).toBe(onServer)
  })

  it.each([
    ['alone', '<Show when={() => on()}><p>{format(user.name)}</p></Show>'],
    ['in a fragment', '<Show when={() => on()}><><p>{format(user.name)}</p></></Show>', 'throws'],
    ['in two fragments', '<Show when={() => on()}><><><p>{format(user.name)}</p></><i>b</i></></Show>', 'throws'],
    ['in braces', '<Show when={() => on()}>{<><p>{format(user.name)}</p></>}</Show>'],
    ['next to a component', '<Show when={() => on()}><div><Kid /><p>{format(user.name)}</p></div></Show>'],
    ['next to a component, without a call', "<Show when={() => on()}><div><Kid /><p>#{user.name}</p></div></Show>"],
    ['next to a component, in braces', "<Show when={() => on()}>{<div><Kid /><p>#{user.name}</p></div>}</Show>"],
    ['in a fragment in a prop', '<Hide when={() => on()} icon={<><p>{format(user.name)}</p></>} />', 'throws'],
    ['in an element in a fragment in a prop', '<Hide when={() => on()} icon={<><div>{rows ? <p>{format(user.name)}</p> : null}</div></>} />'],
  ])('does not build hidden content before there is something to read: %s', async (_what, jsx, onServer = '') => {
    const on = signal(false)
    let fill = (): void => {}
    const scope = { on, ready: (f: () => void) => void (fill = f) }
    const body = `let user = null, rows = 0; ready(() => { user = { name: 'Ada' } }); const view = ${jsx}; rows++; return <main>{view}</main>`
    // Known limit, as in 0.59: the server reads the children of a fragment where the JSX stands.
    if (onServer === 'throws') await expect(rendered(compile, body, scope)).rejects.toThrow(TypeError)
    else expect((await rendered(compile, body, scope)).textContent).toBe('')
    const host = mounted(compile, body, scope)
    expect(host.textContent).toBe('')
    fill()
    on.set(true)
    expect(host.querySelector('p')?.textContent).toBe('#Ada')
  })

  // The client gives this one to `h()`, which reads the name at once, as in 0.59.
  it('does not read hidden content on the server: a text next to a component', async () => {
    const body = 'let user = null; const later = () => { user = {} }; return <Show when={() => false}><p onClick={later}><Kid />{user.name}</p></Show>'
    expect((await rendered(compile, body)).textContent).toBe('')
  })

  it('still follows a signal', () => {
    const unit = signal('kg')
    const host = mounted(compile, total('return <li><b>{format(sum)}</b>{unit()}</li>'), { unit })
    expect(texts(host)).toBe('#1kg #5kg #9kg')
    unit.set('t')
    expect(texts(host)).toBe('#1t #5t #9t')
  })

  // One binding: the signal runs all of the text again, and the call with it.
  it('shows the last value once a signal in the same text changes', () => {
    const unit = signal('kg')
    const host = mounted(compile, total('return <li>{format(sum)} {unit()}</li>'), { unit })
    expect(texts(host)).toBe('#1 kg #5 kg #9 kg')
    unit.set('t')
    expect(texts(host)).toBe('#9 t #9 t #9 t')
  })

  // Nobody knows what `use()` changes, so it runs in the order that the file has.
  it.each([
    ['a call in front of its place', `const el = <li>{use('element')}</li>; return <ul>{use('page')}{el}</ul>`],
    ['a function in front of its place', `const el = <li>{use('element')}</li>; return <ul>{() => use('page')}{el}</ul>`],
    ['its own call in a function', `const el = <li>{() => use('element')}</li>; return <ul>{use('page')}{el}</ul>`],
    ['only hooks of the framework below it', `const el = <li>{use('element')}</li>; onMount(() => {}); return <ul>{() => use('page')}{el}</ul>`],
  ])('builds an element with an unknown call where it stands: %s', async (_what, body) => {
    for (const show of [mounted, rendered]) {
      const runs: string[] = []
      await show(compile, body, { use: (what: string) => (runs.push(what), what) })
      expect(runs).toEqual(['element', 'page'])
    }
  })

  // The server sends the right rows. An element that adopts the server's HTML is built at
  // the mount, whatever it is, and its text becomes the last value. It was so in 0.59.
  it('is not right yet after hydrating', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const body = total('return <li>{format(sum)}</li>')
    const host = await rendered(compile, body)
    expect(texts(host)).toBe('#1 #5 #9')
    open.push(dom.hydrateRoot(host, core.h(evalApp(compile(app(body), 'client'), {}) as never, {})))
    expect(texts(host)).toBe('#9 #9 #9')
  })
})
