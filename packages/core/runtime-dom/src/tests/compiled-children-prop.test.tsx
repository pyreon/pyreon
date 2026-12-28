/**
 * `children` written as a prop of an element is its content, wherever the
 * element is built: `<b children="Save" />` is `<b>Save</b>`. An element that
 * became a template got a `children` attribute instead and stayed empty, on the
 * server and, inside another template, in the browser.
 *
 * Real source goes through each compiler backend and the real JSX runtime. The
 * other harnesses here compile JSX to `h()`, which takes content from its
 * arguments only.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as jsxRuntime from '@pyreon/core/jsx-runtime'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'

type Target = 'client' | 'server' | 'templates'
type Compile = (source: string, target: Target) => string

const backends: [string, Compile][] = [
  [
    'JavaScript',
    (source, target) =>
      transformJSX_JS(source, 'kids.tsx', {
        ssr: target !== 'client',
        ssrTemplate: target === 'templates',
      }).code,
  ],
]

try {
  const native = createRequire(import.meta.url)(
    '../../../compiler/native/pyreon-compiler.node',
  ) as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  backends.push([
    'Rust',
    (source, target) =>
      native.transformJsx(
        source,
        'kids.tsx',
        target !== 'client',
        null,
        null,
        null,
        target === 'templates',
      ).code,
  ])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const MODULES: Record<string, unknown> = {
  '@pyreon/core': core,
  '@pyreon/core/jsx-runtime': jsxRuntime,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': dom,
  '@pyreon/runtime-server': server,
}

type App = { App: () => core.VNodeChild; n: reactivity.Signal<number> }

function load(compile: Compile, target: Target, element: string): App {
  const source = `import { signal } from '@pyreon/reactivity'\nexport const n = signal(1)\nconst call = (o) => o\nexport const App = () => ${element}`
  const { code } = transformSync(compile(source, target), {
    loader: 'tsx',
    jsx: 'automatic',
    jsxImportSource: '@pyreon/core',
    format: 'cjs',
  })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(
    (id: string) => {
      if (!(id in MODULES)) throw new Error(`[harness] unexpected import from ${id}`)

      return MODULES[id]
    },
    module,
    module.exports,
  )

  return module.exports as App
}

/** The element, its HTML, and its HTML after the signal changed. */
const FORMS: [element: string, html: string, next?: string][] = [
  ['<b children="Save" />', '<b>Save</b>'],
  [
    '<b children="Save" id="i" title={"t" + n()} />',
    '<b id="i" title="t1">Save</b>',
    '<b id="i" title="t2">Save</b>',
  ],
  ['<b children={"s" + n()} />', '<b>s1</b>', '<b>s2</b>'],
  ['<b children={() => "s" + n()} />', '<b>s1</b>', '<b>s2</b>'],
  ['<b children={<i>k</i>} />', '<b><i>k</i></b>'],
  ['<b children={["a", <i>k</i>]} />', '<b>a<i>k</i></b>'],
  ['<b children={0} />', '<b>0</b>'],
  ['<b children={null} />', '<b></b>'],
  ['<b children />', '<b></b>'],
  // Content between the tags is written last, so it wins.
  ['<b children="Save">x</b>', '<b>x</b>'],
  ['<b children={"s" + n()}>x</b>', '<b>x</b>'],
  // Inside another template.
  [
    '<p><b children="Save" /><i>{"s" + n()}</i></p>',
    '<p><b>Save</b><i>s1</i></p>',
    '<p><b>Save</b><i>s2</i></p>',
  ],
  [
    '<p><b children={"s" + n()} /><i>x</i></p>',
    '<p><b>s1</b><i>x</i></p>',
    '<p><b>s2</b><i>x</i></p>',
  ],
  [
    '<ul>{[1, 2].map((k) => <li key={k} children={"r" + k} />)}</ul>',
    '<ul><li>r1</li><li>r2</li></ul>',
  ],
  ['<my-card children="Save" />', '<my-card>Save</my-card>'],
  ['<my-card children={"s" + n()}>x</my-card>', '<my-card>x</my-card>'],
  ['<svg><g children={<title>t</title>} /></svg>', '<svg><g><title>t</title></g></svg>'],
  // From a spread.
  ['<b {...{ children: "Save", id: "i" }} />', '<b id="i">Save</b>'],
  ['<b {...{ children: "Save", id: "i" }}>x</b>', '<b id="i">x</b>'],
  [
    '<b {...call({ children: "Save", title: "t" + n() })} />',
    '<b title="t1">Save</b>',
    '<b title="t2">Save</b>',
  ],
]

const html = (el: Element) => el.innerHTML.replace(/<!--.*?-->/g, '')
const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function page(content = ''): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML = content
  document.body.append(el)

  return el
}

describe.each(backends)('children as a prop of an element, %s backend', (_name, compile) => {
  it.each(FORMS)('%s', async (element, first, next = first) => {
    const client = load(compile, 'client', element)
    const root = page()
    cleanups.push(dom.mount(core.h(client.App, null), root))
    expect(html(root)).toBe(first)
    client.n.set(2)
    expect(html(root)).toBe(next)

    for (const target of ['server', 'templates'] as const) {
      const sent = await server.renderToString(core.h(load(compile, target, element).App, null))
      expect(sent.replace(/<!--.*?-->/g, ''), target).toBe(first)

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const app = load(compile, 'client', element)
      const hydrated = page(sent)
      const own = hydrated.firstElementChild
      cleanups.push(dom.hydrateRoot(hydrated, core.h(app.App, null)))
      expect(html(hydrated), `hydrated, ${target}`).toBe(first)
      expect(hydrated.firstElementChild).toBe(own)
      app.n.set(2)
      expect(html(hydrated), `hydrated, ${target}`).toBe(next)
      expect(warn.mock.calls).toEqual([])
      warn.mockRestore()
    }
  })
})
