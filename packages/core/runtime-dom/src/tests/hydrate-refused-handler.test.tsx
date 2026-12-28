/**
 * An event-handler attribute name (`onclick`) keeps its element, and every
 * template around it, on the h() path in the client emit. The server emits
 * follow: they put no range around a fixed child there, because the h()
 * hydration walk of a fixed child does not expect one.
 *
 * Both sides compile the same JSX: each server emit, hydrated by the client
 * emit. `title` is the control, an ordinary attribute in a client template.
 */
import { transformJSX, transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as coreInternal from '@pyreon/core/internal'
import * as jsxRuntime from '@pyreon/core/jsx-runtime'
import * as reactivity from '@pyreon/reactivity'
import * as reactivityInternal from '@pyreon/reactivity/internal'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import * as dom from '../index'

const MODULES: Record<string, unknown> = {
  '@pyreon/core': core,
  '@pyreon/core/internal': coreInternal,
  '@pyreon/core/jsx-runtime': jsxRuntime,
  '@pyreon/reactivity': reactivity,
  '@pyreon/reactivity/internal': reactivityInternal,
  '@pyreon/runtime-dom': dom,
  '@pyreon/runtime-server': server,
}

type Transform = (code: string, file: string, options?: object) => { code: string }

/** The component a build makes of this source: the emit, its remaining JSX, its imports. */
function build(jsx: string, transform: Transform, options: object, scope: object): core.ComponentFn {
  const emitted = transform(`export const App = () => ${jsx}`, 'app.tsx', options).code
  const { code } = transformSync(emitted, {
    loader: 'tsx',
    format: 'cjs',
    jsx: 'automatic',
    jsxImportSource: '@pyreon/core',
  })
  const module = { exports: {} as { App: core.ComponentFn } }
  const load = (name: string): unknown => {
    if (!(name in MODULES)) throw new Error(`the emit imports ${name}, which this test does not provide`)

    return MODULES[name]
  }
  // oxlint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', ...Object.keys(scope), code)(
    module,
    module.exports,
    load,
    ...Object.values(scope),
  )

  return module.exports.App
}

/** `NAME` is the attribute; `data.*` are fixed values, `s()` a signal. */
const SHAPES: Record<string, string> = {
  'text beside an element': '<main><b NAME="x">{data.a}<i>{data.b}</i>{data.a}</b>{data.b}</main>',
  'the element beside text': '<main>{data.a}<b NAME="x">n</b>{data.b}</main>',
  'a value': '<main><b NAME={data.a}>{data.a}<i />{data.b}</b>{data.b}</main>',
  'a sibling tree': '<main><b NAME="x">n</b><p>{data.a}<i />{data.b}</p>{data.a}</main>',
  'a signal': '<main><b NAME="x">{data.a}<i />{s()}</b>{data.b}<u>{s()}</u></main>',
  'a conditional': '<main><b NAME="x">{data.a}{s() ? <i>{data.a}<u />{data.b}</i> : null}</b>{data.b}</main>',
  'a list': '<ul>{data.list.map((x) => <li NAME="x">{x}<i />{data.a}</li>)}<li>{data.b}</li></ul>',
}

const elements = (root: Element): Element[] => [...root.querySelectorAll('*')]
const visible = (root: Element): string => root.innerHTML.replace(/<!--.*?-->/g, '')

describe('text beside a refused handler name hydrates in place', () => {
  for (const [backend, transform] of [
    ['JS backend', transformJSX_JS],
    // The native binary when it is built, which it is in CI.
    ['default backend', transformJSX],
  ] as const) {
    for (const [emit, options] of [
      ['h() on the server', { ssr: true }],
      ['string template on the server', { ssr: true, ssrTemplate: true }],
    ] as const) {
      for (const name of ['title', 'onclick', 'ONCLICK']) {
        it(`${backend}, ${emit}: ${name}`, async () => {
          for (const [shape, source] of Object.entries(SHAPES)) {
            const jsx = source.replace('NAME', name)
            const s = reactivity.signal('one')
            const scope = { data: { a: 'A<1>', b: 'B', list: ['x', 'y'] }, s }
            const client = build(jsx, transform as Transform, {}, scope)
            const container = document.createElement('div')
            container.innerHTML = await server.renderToString(core.h(build(jsx, transform as Transform, options, scope), null))
            const fromServer = elements(container)
            const mismatches: unknown[] = []
            const stop = dom.onHydrationMismatch((context) => mismatches.push(context))
            const dispose = dom.hydrateRoot(container, core.h(client, null))
            stop()
            const fresh = document.createElement('div')
            const unmount = dom.mount(core.h(client, null), fresh)

            expect(mismatches, shape).toEqual([])
            expect(elements(container).every((el, i) => el === fromServer[i]), `${shape}, same elements`).toBe(true)
            expect(visible(container), shape).toBe(visible(fresh))
            s.set('two')
            expect(visible(container), `${shape}, after an update`).toBe(visible(fresh))
            expect(container.innerHTML.includes('onclick'), shape).toBe(false)
            dispose()
            unmount()
          }
        })
      }
    }
  }
})
