/**
 * What a component reads in its setup belongs to the component, and what a ref reads belongs to nobody.
 *
 * An element that holds a component is built at once when the compiler cannot tell what the component shows. Inside
 * `rows().map(…)`, that is inside the run of the accessor. The accessor then followed every signal that the component
 * read in its setup: it ran again on each change and built the row anew, and the component lost its state.
 *
 * Real source through each compiler backend with the options of a build, mounted and hydrated, and as `h()` reads it.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { type Signal, signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

type Backend = (source: string, ssr: boolean) => string

const backends: [string, Backend][] = [
  [
    'JavaScript',
    (source, ssr) =>
      transformJSX_JS(source, 'reads.tsx', { ssr, templatizeComponentChildren: true }).code,
  ],
  // Only the compiler makes an accessor of a list that is written without one.
  ['h()', (source) => source.replace('{s.rows()', '{() => s.rows()')],
]

try {
  const native = createRequire(import.meta.url)(
    '../../../compiler/native/pyreon-compiler.node',
  ) as {
    // source, file name, ssr, known signals, lens, collapse, SSR template, templatizeComponentChildren
    transformJsx: (...options: unknown[]) => { code: string }
  }
  backends.push([
    'Rust',
    (source, ssr) =>
      native.transformJsx(source, 'reads.tsx', ssr, null, false, null, false, true).code,
  ])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = { bindPolymorphicText }

for (const ns of [reactivity, core, server, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k) && !(k in RUNTIME)) RUNTIME[k] = v
}

function evalApp(out: string, scope: object): () => unknown {
  const body = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const all = { ...RUNTIME, ...scope }

  return new Function(...Object.keys(all), `${body}\nreturn App`)(
    ...Object.values(all),
  ) as () => unknown
}

const makeState = () => ({ a: signal(0), b: signal(0), rows: signal(['x']), log: [] as string[] })

type State = ReturnType<typeof makeState>

const readers = (s: State) => [s.a, s.b].map((x) => (x as Signal<unknown>).debug().subscriberCount)

let end = () => {}

async function start(compile: Backend, src: string, mode: 'mount' | 'hydrate') {
  const host = document.body.appendChild(document.createElement('div'))
  const s = makeState()
  const App = evalApp(compile(src, false), { s })
  if (mode === 'hydrate') {
    host.innerHTML = await server.renderToString(
      core.h(evalApp(compile(src, true), { s: makeState() }) as never, null) as never,
    )
    end = dom.hydrateRoot(host, core.h(App as never, null))
  } else end = dom.mount(core.h(App as never, null), host)

  return { s, host, text: () => host.textContent, logged: () => s.log.splice(0).join(' ') }
}

afterEach(() => {
  end()
  end = () => {}
  document.body.innerHTML = ''
})

/** Reads its own signal once in the setup, as `Overlay` does. */
const COUNTER = `const Counter = (p) => {
  s.log.push('setup')
  const n = signal(0)
  const first = n()
  return <button onClick={() => n.set(n() + 1)}>{first}/{() => n()}</button>
}
`

const ROWS: [string, string][] = [
  ['no child', `<div><Counter/></div>`],
  ['a child that is a function', `<div><Counter>{(c) => <b>{c.text}</b>}</Counter></div>`],
  [
    'a child that is a function and shows the row',
    `<div><Counter>{(c) => <b>{c.text}{id}</b>}</Counter></div>`,
  ],
  ['the component is the row', `<Counter>{(c) => <b>{c.text}</b>}</Counter>`],
  ['deeper in the row', `<div><i>x</i><p><Counter>{(c) => 1}</Counter></p></div>`],
]

for (const [backend, compile] of backends) {
  for (const mode of ['mount', 'hydrate'] as const) {
    describe(`${backend}, ${mode}`, () => {
      for (const [label, row] of ROWS) {
        it(`a component of a row keeps its state: ${label}`, async () => {
          const { s, host, logged } = await start(
            compile,
            `${COUNTER}const App = () => <main>{s.rows().map((id) => ${row})}</main>`,
            mode,
          )
          const button = host.querySelector('button')!
          button.click()
          button.click()
          expect(host.querySelector('button')).toBe(button)
          expect(button.textContent).toBe('0/2')
          expect(logged()).toBe('setup')
          // The list itself is still followed.
          s.rows.set(['x', 'y'])
          expect(host.querySelectorAll('button')).toHaveLength(2)
        })
      }

      it('a component in an element of an accessor', async () => {
        const { host, logged } = await start(
          compile,
          `${COUNTER}const App = () => <main>{() => <div><Counter>{(c) => 1}</Counter></div>}</main>`,
          mode,
        )
        host.querySelector('button')!.click()
        expect(host.querySelector('button')!.textContent).toBe('0/1')
        expect(logged()).toBe('setup')
      })

      it('a prop that the setup reads', async () => {
        const { s, text, logged } = await start(
          compile,
          `const Child = (p) => { let first = p.v; return <b>{first}/{() => p.v}</b> }
           const App = () => <main>{() => { s.log.push('run' + s.b()); return <div><Child v={s.a() + 1}>{(c) => 1}</Child></div> }}</main>`,
          mode,
        )
        expect(logged()).toBe('run0')
        s.a.set(1)
        expect(logged()).toBe(backend === 'h()' ? 'run0' : '')
        expect(text()).toBe(backend === 'h()' ? '2/2' : '1/2')
        s.b.set(1)
        expect(logged()).toBe('run1')
      })

      for (const [label, element] of [
        ['a function', `<div><i>{s.b()}</i><p ref={(el) => { if (el) s.a() }}>x</p></div>`],
        [
          'a function in a spread',
          `<div><i>{s.b()}</i><p {...{ ref: (el) => { if (el) s.a() } }}>x</p></div>`,
        ],
        [
          'an object whose setter reads',
          `<div><i>{s.b()}</i><p ref={{ set current(el) { if (el) s.a() } }}>x</p></div>`,
        ],
      ] as const) {
        it(`a ref that reads: ${label}`, async () => {
          const { s, logged } = await start(
            compile,
            `const App = () => <main>{() => { s.log.push('run'); return ${element} }}</main>`,
            mode,
          )
          expect(logged()).toBe('run')
          s.a.set(1)
          expect(logged()).toBe('')
          expect(readers(s)[0]).toBe(0)
        })
      }

      it('a ref in a spread that is applied again', async () => {
        const { s } = await start(
          compile,
          `const props = () => ({ title: 't' + s.b(), ref: (el) => { if (el) s.a() } })
           const App = () => <main>{() => <p {...props()}>x</p>}</main>`,
          mode,
        )
        s.b.set(1)
        expect(document.querySelector('p')!.title).toBe('t1')
        expect(readers(s)).toEqual([0, 1])
      })

      // Built inside the run only here: the other forms mount the element after it.
      if (mode === 'mount' && backend !== 'h()') {
        it('an effect that a ref makes still ends with the run around it', async () => {
          const { s, logged } = await start(
            compile,
            `const App = () => <main>{() => { const n = s.b(); return <div><i>{n}</i><p ref={(el) => { if (el) effect(() => { s.log.push('e' + n + s.a()) }) }}>x</p></div> }}</main>`,
            mode,
          )
          expect(logged()).toBe('e00')
          s.b.set(1)
          s.a.set(1)
          expect(logged()).toBe('e10 e11')
          end()
          s.a.set(2)
          expect(logged()).toBe('')
        })
      }

      it('what the element itself shows is still followed', async () => {
        const { s, host } = await start(
          compile,
          `const row = { get cls() { return 'c' + s.a() } }
           const App = () => <main>{() => <div class={row.cls}>{row.cls}</div>}</main>`,
          mode,
        )
        s.a.set(1)
        expect(host.querySelector('div')!.outerHTML.replace(/<!--[^>]*-->/g, '')).toBe(
          '<div class="c1">c1</div>',
        )
      })

      it('an effect that shows a page does not follow what its components read', async () => {
        const src = `${COUNTER}const App = () => { s.a(); return <main ref={(el) => { if (el) s.b() }}><p><Counter>{(c) => 1}</Counter></p></main> }`
        const host = document.body.appendChild(document.createElement('div'))
        const s = makeState()
        const App = evalApp(compile(src, false), { s })
        if (mode === 'hydrate') {
          host.innerHTML = await server.renderToString(
            core.h(evalApp(compile(src, true), { s: makeState() }) as never, null) as never,
          )
        }
        let runs = 0
        const shown = reactivity.effect(() => {
          if (++runs > 5) return
          end =
            mode === 'mount'
              ? dom.mount(core.h(App as never, null), host)
              : dom.hydrateRoot(host, core.h(App as never, null))
        })
        s.a.set(1)
        s.b.set(1)
        host.querySelector('button')!.click()
        expect(runs).toBe(1)
        expect(host.querySelector('button')!.textContent).toBe('0/1')
        shown.dispose()
      })
    })
  }
}

describe('elements without a component around them, shown by an effect', () => {
  const read = signal(0)
  const ref = (el: Element | null) => void (el && read())
  const rows = Array.from({ length: 6 }, (_, i) => i)
  const pages: [string, () => core.VNodeChild][] = [
    ['an element', () => core.h('p', { ref }, 'x')],
    [
      'the rows of a list',
      () =>
        core.h(
          'ul',
          null,
          core.h(core.For as never, { each: () => rows, by: (i: number) => i }, (i: number) =>
            core.h('li', { ref }, i),
          ),
        ),
    ],
  ]

  for (const [label, view] of pages) {
    for (const mode of ['mount', 'hydrate'] as const) {
      it(`${label}, ${mode}: the effect does not follow what a ref reads`, async () => {
        const host = document.body.appendChild(document.createElement('div'))
        if (mode === 'hydrate') host.innerHTML = await server.renderToString(view() as never)
        const shown = reactivity.effect(() => {
          end = mode === 'mount' ? dom.mount(view(), host) : dom.hydrateRoot(host, view())
        })
        expect(read.debug().subscriberCount).toBe(0)
        shown.dispose()
      })
    }
  }

  it('a spread without the ref tail, as older builds call it', () => {
    const el = document.createElement('p')
    const shown = reactivity.effect(() => {
      end = dom._applyProps(el, { ref })
    })
    expect(read.debug().subscriberCount).toBe(0)
    shown.dispose()
  })
})
