/**
 * What the compiler writes again keeps its meaning, run through both backends against `h()`:
 *
 * - an `async` callback of a row: the server wrote the row again without `async`, and the
 *   `await` in it made the module a syntax error;
 * - a comma expression as a child: `{(a, <b />)}` became two arguments, so the page got `a`,
 *   and `_mountSlot` got `<b />` as the parent;
 * - a name of an inner function ends with it: a parameter `x` was read as the signal `x`
 *   below an inner function with its own `x`.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'

type Target = 'client' | 'server' | 'templates'
type Compile = (source: string, target: Target) => string

const backends: [string, Compile][] = [
  ['JavaScript', (source, target) => transformJSX_JS(source, 'a.tsx', { ssr: target !== 'client', ssrTemplate: target === 'templates', templatizeComponentChildren: true }).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  backends.push(['Rust', (source, target) => native.transformJsx(source, 'a.tsx', target !== 'client', null, null, null, target === 'templates', true).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

/** Run a module of declarations and return its `App`. The JSX that is left becomes `h()`. */
function evalApp(code: string, scope: object): core.ComponentFn {
  const body = transformSync(code.replace(/^import .*$/gm, ''), { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' }).code
  const all = { ...reactivity, ...core, ...dom, ...server, ...scope }

  return new Function(...Object.keys(all), `${body}; return App`)(...Object.values(all)) as core.ComponentFn
}

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
  document.body.innerHTML = ''
})

function page(App: core.ComponentFn): HTMLElement {
  const host = document.createElement('div')
  open.push(dom.mount(core.h(App, {}), host))

  return host
}

const text = (html: string): string => html.replace(/<!--.*?-->/g, '')
const rendered = async (App: core.ComponentFn): Promise<string> => text(await server.renderToString(core.h(App, {})))

/** The source without the compiler. */
const plain: Compile = (source) => source

const ROWS: [name: string, row: string][] = [
  ['a parameter', 'async (r) => <li>{await load(r.id)}</li>'],
  ['a destructured parameter', 'async ({ id }) => <li>{await load(id)}</li>'],
  ['a default value', 'async ({ id, x = id } = {}) => <li title={x}>{await load(id)}</li>'],
  ['types', 'async <T extends { id: number },>(r: T): Promise<any> => <li>{await load(r.id)}</li>'],
  ['an await next to it', 'async (r) => <li><b>{r.id}</b><i>{await load(r.id)}</i></li>'],
  ['no await', 'async (r) => <li>{r.id}</li>'],
]

const PLACES: [name: string, place: (row: string) => string][] = [
  ['.map()', (row) => `<ul>{rows.map(${row})}</ul>`],
  ['<For>', (row) => `<ul><For each={rows} by={(r) => r.id}>{${row}}</For></ul>`],
]

/** Each child with a comma. `seen` counts what the first half does. */
const COMMAS: [name: string, child: string, html: string][] = [
  ['an element', '{(note(), <b>x</b>)}', '<p><b>x</b></p>'],
  ['next to text', 'a {(note(), <b>x</b>)} c', '<p>a <b>x</b> c</p>'],
  ['next to an element', '<i></i>{(note(), <b>x</b>)}', '<p><i></i><b>x</b></p>'],
  ['three parts', '{(note(), 1, <b>x</b>)}', '<p><b>x</b></p>'],
  ['a condition', '{(note(), yes ? <b>x</b> : null)}', '<p><b>x</b></p>'],
  ['a list', '{(note(), rows.map((r) => <b>{r.id}</b>))}', '<p><b>1</b><b>2</b></p>'],
  ['an array', '{(note(), [<b>x</b>, <i>y</i>])}', '<p><b>x</b><i>y</i></p>'],
  ['a text', '{(note(), "x")}', '<p>x</p>'],
]

describe.each(backends)('%s', (_name, compile) => {
  const targets: Target[] = ['server', 'templates']

  for (const [where, place] of PLACES) {
    it.each(ROWS)(`renders an async row on the server, ${where}: %s`, async (_what, row) => {
      const source = `const App = () => ${place(row)}`
      const scope = { rows: [{ id: 1 }, { id: 2 }], load: async (id: number) => `n${id}` }
      const reference = await rendered(evalApp(plain(source, 'server'), scope))
      expect(reference).toContain('</li><li')
      for (const target of targets) expect(await rendered(evalApp(compile(source, target), scope))).toBe(reference)
    })
  }

  it.each(COMMAS)('shows the last part of a comma expression: %s', async (_what, child, html) => {
    let seen = 0
    const scope = { note: () => ++seen, yes: true, rows: [{ id: 1 }, { id: 2 }] }
    const source = `const App = () => <p>${child}</p>`
    expect(text(page(evalApp(compile(source, 'client'), scope)).innerHTML)).toBe(html)
    expect(seen).toBe(1)
    for (const target of targets) expect(await rendered(evalApp(compile(source, target), scope))).toBe(html)
    expect(seen).toBe(3)
  })

  it('follows a signal in a comma expression', () => {
    const s = reactivity.signal(1)
    const host = page(evalApp(compile('const App = () => <p>{(note(), s() > 1 ? <b>{s()}</b> : <i>one</i>)}</p>', 'client'), { s, note: () => 0 }))
    expect(text(host.innerHTML)).toBe('<p><i>one</i></p>')
    s.set(2)
    expect(text(host.innerHTML)).toBe('<p><b>2</b></p>')
  })

  it.each([
    ['an arrow function', 'const inner = (x) => <i>{x}</i>'],
    ['a function', 'function inner(x) { return <i>{x}</i> }'],
    ['a method', 'const inner = { m(x) { return <i>{x}</i> } }'],
    ['a class', 'class Inner { m(x) { return <i>{x}</i> } }'],
  ])('reads a parameter as a parameter below an inner function with the same name: %s', async (_what, inner) => {
    const source = `const x = signal('signal'); const label = (x) => { ${inner}; return <b title={x}>{x}</b> }; const App = () => <p>{label('own')}</p>`
    const html = '<p><b title="own">own</b></p>'
    expect(text(page(evalApp(compile(source, 'client'), {})).innerHTML)).toBe(html)
    for (const target of targets) expect(await rendered(evalApp(compile(source, target), {}))).toBe(html)
  })
})
