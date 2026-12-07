/**
 * Hydrating a compiled conditional child (`_cond`) and `<Show>`: the server
 * nodes of whichever branch the server rendered are ADOPTED (node identity
 * kept), and afterwards the boundary behaves exactly like a client mount: a
 * change that keeps the condition's truthiness keeps the branch, a flip swaps
 * it. SSR through the compiled SSR emit, hydration through the compiled client
 * emit of the same source, as production runs.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

type Backend = (source: string, ssr: boolean) => string

const backends: [string, Backend][] = [
  ['JavaScript', (source, ssr) => transformJSX_JS(source, 'cond.tsx', ssr ? { ssr: true } : {}).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source, ssr) => native.transformJsx(source, 'cond.tsx', ssr, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = { bindPolymorphicText }
for (const ns of [reactivity, core, server, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k) && !(k in RUNTIME)) RUNTIME[k] = v
}

function compileApp(compile: Backend, source: string, S: Record<string, unknown>, ssr: boolean) {
  const out = compile(source, ssr)
  const body = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const scope = { ...RUNTIME, S }

  return { App: new Function(...Object.keys(scope), `${body}\nreturn App`)(...Object.values(scope)) as () => unknown, out }
}

const strip = (html: string) => html.replace(/<!--[^>]*-->/g, '')
const disposers: (() => void)[] = []

afterEach(() => {
  for (const d of disposers.splice(0)) d()
  document.body.innerHTML = ''
})

async function roundTrip(compile: Backend, source: string, S: Record<string, unknown>) {
  const html = await renderToString(core.h(compileApp(compile, source, S, true).App as never, null) as never)
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)
  const before = Array.from(host.querySelectorAll('*'))
  const client = compileApp(compile, source, S, false)
  const dispose = dom.hydrateRoot(host, core.h(client.App as never, null))
  disposers.push(dispose)
  const after = new Set(host.querySelectorAll('*'))

  return { host, out: client.out, kept: before.filter((n) => after.has(n)).length, total: before.length }
}

for (const [name, compile] of backends) {
  describe(`hydrating a compiled conditional branch (${name})`, () => {
    for (const [label, src] of [
      ['sole slot', `const App = () => <div>{S.n() > 5 ? <label><input class="big"/></label> : <span>small</span>}</div>`],
      ['mid slot', `const App = () => <div><b>x</b>{S.n() > 5 ? <label><input class="big"/></label> : <span>small</span>}<i>y</i></div>`],
    ] as const) {
      it(`${label}: adopts the true branch, keeps it on the same truthiness, then flips`, async () => {
        const n = signal(6)
        const { host, out, kept, total } = await roundTrip(compile, src, { n })
        expect(out).toContain('_cond(')
        expect(kept).toBe(total)
        const input = host.querySelector('input') as HTMLInputElement
        input.value = 'typed'
        n.set(7)
        expect(host.querySelector('input')).toBe(input)
        expect(input.value).toBe('typed')
        n.set(1)
        expect(host.querySelector('input')).toBeNull()
        expect(host.querySelector('span')!.textContent).toBe('small')
        const span = host.querySelector('span')
        n.set(2)
        expect(host.querySelector('span')).toBe(span)
        n.set(8)
        expect(host.querySelector('input')).not.toBe(input)
        expect(host.querySelectorAll('input').length).toBe(1)
      })

      it(`${label}: adopts the false branch, keeps it, then flips`, async () => {
        const n = signal(1)
        const { host, kept, total } = await roundTrip(compile, src, { n })
        expect(kept).toBe(total)
        const span = host.querySelector('span')
        n.set(2)
        expect(host.querySelector('span')).toBe(span)
        n.set(6)
        expect(host.querySelector('span')).toBeNull()
        expect(host.querySelectorAll('input').length).toBe(1)
        n.set(0)
        expect(strip(host.innerHTML)).toContain('<span>small</span>')
      })
    }

    it('a component branch is adopted (one setup) and kept on the same truthiness', async () => {
      let setups = 0
      function Panel() {
        setups++
        return core.h('p', null, 'panel')
      }
      const n = signal(6)
      const { host, kept, total } = await roundTrip(compile, `const App = () => <div>{S.n() > 5 ? <S.Panel/> : <span>small</span>}</div>`, { n, Panel })
      expect(kept).toBe(total)
      const setupsAfterHydrate = setups
      const p = host.querySelector('p')
      n.set(7)
      expect(host.querySelector('p')).toBe(p)
      expect(setups).toBe(setupsAfterHydrate)
      n.set(0)
      expect(strip(host.innerHTML)).toBe('<div><span>small</span></div>')
    })

    it('`T && A` with a 0 test adopts the server text, then flips', async () => {
      const v = signal<unknown>(0)
      const { host } = await roundTrip(compile, `const App = () => <div>{S.v() && <b>yes</b>}</div>`, { v })
      expect(host.querySelector('div')!.textContent).toBe('0')
      v.set(5)
      expect(strip(host.innerHTML)).toBe('<div><b>yes</b></div>')
      const b = host.querySelector('b')
      v.set(6)
      expect(host.querySelector('b')).toBe(b)
      v.set(false)
      expect(host.querySelector('div')!.textContent).toBe('')
    })

    it('a literal number arm in a mid slot (server text collapsed by the verifier) renders once, then flips', async () => {
      const n = signal(1)
      const { host } = await roundTrip(compile, `const App = () => <main>{S.n() ? 37 : <i>i</i>}<img/></main>`, { n })
      expect(strip(host.innerHTML)).toBe('<main>37<img></main>')
      n.set(2)
      expect(strip(host.innerHTML)).toBe('<main>37<img></main>')
      n.set(0)
      expect(strip(host.innerHTML)).toBe('<main><i>i</i><img></main>')
      n.set(3)
      expect(strip(host.innerHTML)).toBe('<main>37<img></main>')
    })

    it('<Show> adopts its child and keeps a plain-VNode child on the same truthiness', async () => {
      const n = signal(6)
      const { host, kept, total } = await roundTrip(
        compile,
        `const App = () => <div><Show when={() => S.n() > 5} fallback={<span>small</span>}><input class="big"/></Show></div>`,
        { n },
      )
      expect(kept).toBe(total)
      const input = host.querySelector('input')
      n.set(7)
      expect(host.querySelector('input')).toBe(input)
      n.set(1)
      expect(strip(host.innerHTML)).toBe('<div><span>small</span></div>')
    })
  })
}
