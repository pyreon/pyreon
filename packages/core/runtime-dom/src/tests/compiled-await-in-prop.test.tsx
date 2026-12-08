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
function load(compile: Backend, mode: Mode) {
  const out = compile(SOURCE, mode)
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
  const made = new Function(...names, `${code}\nreturn { App, count }`)(...Object.values(bindings)) as {
    App: () => unknown
    count: reactivity.Signal<number>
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
