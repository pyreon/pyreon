/**
 * Mounted proof for #5006: an async component whose JSX holds `await` in a
 * component prop, a DOM attribute and DOM children renders the AWAITED values,
 * on the client (under `<Suspense>`) and on the server, through both compiler
 * backends.
 *
 * Before the fix the compiler wrapped those expressions like any reactive one
 * (`_rp(() => await load())`, `_tpl` bind callbacks, `() => …` accessors), and
 * a non-async arrow cannot hold an `await`: the build failed to parse. An
 * awaited expression is a value evaluated once in the component body; signal
 * reads OUTSIDE it stay reactive, which the count update checks.
 *
 * Real source goes through `transformJSX_JS` and the Rust addon (when built);
 * vitest's own JSX transform never emits `_rp` or `_tpl`.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import * as template from '../template'

type Mode = { ssr: boolean; ssrTemplate: boolean }
type Backend = (source: string, mode: Mode) => string

const backends: [string, Backend][] = [
  ['JavaScript', (source, m) => transformJSX_JS(source, 'await.tsx', m).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (
      ...args: [
        source: string,
        filename: string,
        ssr: boolean,
        known: null,
        lens: boolean,
        collapse: undefined,
        ssrTemplate: boolean,
      ]
    ) => { code: string }
  }
  backends.push([
    'Rust',
    (source, m) => native.transformJsx(source, 'await.tsx', m.ssr, null, false, undefined, m.ssrTemplate).code,
  ])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const MODULES: Record<string, Record<string, unknown>> = {
  '@pyreon/core': core,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': { ...template, ...dom },
  '@pyreon/runtime-server': server,
}

const SOURCE = `
import { Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export const count = signal(1)
const load = async (v) => {
  await Promise.resolve()
  return v
}

function List(props) {
  return <ul>{() => props.items.map((i) => <li>{i}</li>)}</ul>
}

const Async = async () => (
  <section title={await load('T')}>
    <List items={await load(['a', 'b'])} />
    <p>{await load('text')}</p>
    <span>{count()}</span>
    <em>n {count()} of {await load(9)}</em>
  </section>
)

export function App() {
  return <Suspense fallback={<i>loading</i>}><Async /></Suspense>
}
`

/** Compile, resolve the emitted imports from the real packages, return App + count. */
function load(compile: Backend, mode: Mode, source = SOURCE) {
  const out = compile(source, mode)
  const bindings: Record<string, unknown> = { h: core.h, Fragment: core.Fragment }
  for (const m of out.matchAll(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?$/gm)) {
    const mod = MODULES[m[2]!]
    if (!mod) throw new Error(`[harness] unexpected import from ${m[2]}`)
    for (const raw of m[1]!.split(',')) {
      const [imported, local] = raw.trim().split(/\s+as\s+/)
      if (!imported) continue
      if (!(imported in mod)) throw new Error(`[harness] ${m[2]} has no export ${imported}`)
      bindings[(local ?? imported).trim()] = mod[imported]
    }
  }
  const code = transformSync(out.replace(/^import\s.*$/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const names = Object.keys(bindings)
  const made = new Function(...names, `${code}\nreturn { App, count, log: typeof log === 'undefined' ? [] : log }`)(...Object.values(bindings)) as {
    App: () => unknown
    count: reactivity.Signal<number>
    log: string[]
  }

  return { ...made, out }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  document.body.innerHTML = ''
})

/**
 * A hook in a spread, in an element that an `await` holds up. `useField` reads a
 * context and registers a mount hook, so it has to run where it stands: before
 * the `await`, while the component is being set up.
 */
const inSpread = (element: string) => `
import { createContext, ErrorBoundary, onMount, provide, Suspense, useContext } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export const count = signal(1)
export const log = []
const Label = createContext('none')
const wait = async (v, name) => {
  log.push(name)
  await Promise.resolve()
  return v
}
const fail = async () => {
  await Promise.resolve()
  throw new Error('no data')
}
const useField = () => {
  log.push('field')
  onMount(() => { log.push('mounted') })
  return { title: useContext(Label), get lang() { return 'l' + count() } }
}
const Child = (props) => <i>{props.text}</i>
const Form = async () => ${element}
const Labelled = (props) => {
  provide(Label, 'given')
  return props.children
}

export function App() {
  return <Labelled><ErrorBoundary fallback={(e) => <em>{e.message}</em>}><Suspense fallback={<u>loading</u>}><Form /></Suspense></ErrorBoundary></Labelled>
}
`

type Result = { html: string; later: string; log: string[] }

const plain = (html: string) => html.replace(/<!--[^>]*-->/g, '')

describe.each(backends)('a call in a spread of an element with an await (%s backend, #5405)', (_name, compile) => {
  /** The element after a mount, after a hydration of the server's HTML, and what the server wrote. */
  async function run(element: string) {
    const results: Result[] = []
    let written = ''
    for (const ssrTemplate of [false, true]) {
      const { App } = load(compile, { ssr: true, ssrTemplate }, inSpread(element))
      const html = await server.renderToString(core.h(App as never, null))
      if (written) expect(plain(html)).toBe(plain(written))
      written = html
    }
    for (const start of ['mount', 'hydrate']) {
      const { App, count, log } = load(compile, { ssr: false, ssrTemplate: false }, inSpread(element))
      const host = document.createElement('div')
      document.body.appendChild(host)
      const vnode = core.h(App as never, null)
      if (start === 'hydrate') host.innerHTML = written
      cleanups.push(start === 'hydrate' ? dom.hydrateRoot(host, vnode) : dom.mount(vnode, host))
      await settle()
      const html = plain(host.innerHTML)
      count.set(2)
      results.push({ html, later: plain(host.innerHTML), log })
    }
    const [mounted, hydrated] = results as [Result, Result]
    expect([hydrated.html, hydrated.later]).toEqual([mounted.html, mounted.later])

    return { ...mounted, hydrateLog: hydrated.log, server: plain(written) }
  }

  it.each([
    ['a child', `<b {...useField()}><i>{await wait('t', 'await')}</i></b>`, '<i>t</i>'],
    ['a prop of a component in it', `<b {...useField()}><Child text={await wait('t', 'await')} /></b>`, '<i>t</i>'],
    ['an attribute', `<b {...useField()} id={await wait('a', 'await')}>t</b>`, 't'],
    ['a spread behind it', `<b {...useField()} {...(await wait({ id: 'a' }, 'await'))}>t</b>`, 't'],
    ['a name written twice', `<b {...useField()} id={await wait('gone', 'await')} id="a">t</b>`, 't'],
  ])('the hook keeps its context and its mount: %s', async (_place, element, inside) => {
    const result = await run(element)
    const id = element.includes('id') ? ' id="a"' : ''
    const attrs = (lang: string) => ['title="given"', `lang="${lang}"`, ...(id ? ['id="a"'] : [])].sort()
    const read = (html: string) => {
      const [, names, rest] = /^<b ([^>]*)>(.*)<\/b>$/.exec(html) ?? []
      expect(rest, html).toBe(inside)

      return names!.match(/[\w-]+="[^"]*"/g)!.sort()
    }
    expect(read(result.html)).toEqual(attrs('l1'))
    expect(read(result.server)).toEqual(attrs('l1'))
    // The getter of the object stays live.
    expect(read(result.later)).toEqual(attrs('l2'))
    // Once, and before the `await`. The mount hook is read after a hydration.
    expect(result.log.slice(0, 2)).toEqual(['field', 'await'])
    expect(result.log.filter((entry) => entry === 'field')).toHaveLength(1)
    expect(result.hydrateLog).toEqual(['field', 'await', 'mounted'])
  })

  it.each([
    ['first', '<b {...useField()} id={await fail()} id="a">t</b>'],
    ['first, before the call', '<b id={await fail()} {...useField()} id="a">t</b>'],
    ['last', '<b {...useField()} id="a" id={await fail()}>t</b>'],
  ])('an await that fails in a name written twice is reported: %s', async (_place, element) => {
    const result = await run(element)
    expect(result.html).toBe('<em>no data</em>')
    expect(result.server).toBe('<em>no data</em>')
  })
})

describe.each(backends)('an awaited expression renders its value (%s backend, #5006)', (_name, compile) => {
  it('compiles without wrapping any await', () => {
    for (const mode of [
      { ssr: false, ssrTemplate: false },
      { ssr: true, ssrTemplate: false },
      { ssr: true, ssrTemplate: true },
    ]) {
      const { out } = load(compile, mode)
      expect(out).not.toMatch(/=>\s*\(?\s*await\b/)
    }
  })

  it('mounts on the client under <Suspense>, and signal reads beside the awaits stay live', async () => {
    const { App, count } = load(compile, { ssr: false, ssrTemplate: false })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const unmount = dom.mount(core.h(App as never, null), host)
    cleanups.push(unmount)
    await settle()

    const section = host.querySelector('section')
    expect(section?.getAttribute('title')).toBe('T')
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['a', 'b'])
    expect(host.querySelector('p')?.textContent).toBe('text')
    expect(host.querySelector('span')?.textContent).toBe('1')
    expect(host.querySelector('em')?.textContent).toBe('n 1 of 9')
    expect(host.querySelector('i')).toBeNull()

    count.set(2)
    expect(host.querySelector('span')?.textContent).toBe('2')
    expect(host.querySelector('em')?.textContent).toBe('n 2 of 9')
  })

  it.each([
    ['h() emit', { ssr: true, ssrTemplate: false }],
    ['_ssr emit', { ssr: true, ssrTemplate: true }],
  ] as const)('renders on the server (%s)', async (_label, mode) => {
    const { App } = load(compile, mode)
    const html = (await server.renderToString(core.h(App as never, null))).replace(/<!--[^>]*-->/g, '')
    expect(html).toContain('<section title="T">')
    expect(html).toContain('<ul><li>a</li><li>b</li></ul>')
    expect(html).toContain('<p>text</p>')
    expect(html).toContain('<span>1</span>')
    expect(html).toContain('<em>n 1 of 9</em>')
    expect(html).not.toContain('loading')
  })
})
