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
import { _hasSubscribers } from '@pyreon/reactivity/internal'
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
  // S's components are also plain identifiers: a member tag (`<Panel/>`)
  // is an eager property read, so a branch holding one is not lowered.
  const scope = { ...RUNTIME, ...S, S }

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

  return { host, dispose, out: client.out, kept: before.filter((n) => after.has(n)).length, total: before.length }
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
        const input = host.querySelector('input')!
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
      const { host, kept, total } = await roundTrip(compile, `const App = () => <div>{S.n() > 5 ? <Panel/> : <span>small</span>}</div>`, { n, Panel })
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

    // <Show> is main's: it adopts the server nodes, and an h() child is rebuilt
    // on a same-truthiness re-run (only a compiled-template child is kept).
    it('<Show> adopts its child; a plain-VNode child is rebuilt on the same truthiness, as on main', async () => {
      const n = signal(6)
      const { host, kept, total } = await roundTrip(
        compile,
        `const App = () => <div><Show when={() => S.n() > 5} fallback={<span>small</span>}><input class="big"/></Show></div>`,
        { n },
      )
      expect(kept).toBe(total)
      const input = host.querySelector('input')
      n.set(7)
      expect(host.querySelector('input')).not.toBe(input)
      expect(strip(host.innerHTML)).toBe('<div><input class="big"></div>')
      n.set(1)
      expect(strip(host.innerHTML)).toBe('<div><span>small</span></div>')
    })
  })

  describe(`hydrated and client-mounted _cond render the SAME nodes (${name})`, () => {
    /** Node structure: type + text of every element and text node under `el`
     *  (anchors are comments, whose count legitimately differs). */
    const shape = (el: Node): string =>
      Array.from(el.childNodes)
        .filter((n) => n.nodeType !== 8)
        .map((n) => (n.nodeType === 3 ? `t:${JSON.stringify((n as Text).data)}` : `e:${(n as Element).localName}[${shape(n)}]`))
        .join(',')

    function clientMount(source: string, S: Record<string, unknown>): HTMLElement {
      const host = document.createElement('div')
      document.body.appendChild(host)
      disposers.push(dom.mount(core.h(compileApp(compile, source, S, false).App as never, null), host))

      return host
    }

    for (const [label, src] of [
      ['sole', `const App = () => <div>{S.v() && <b>yes</b>}</div>`],
      ['last', `const App = () => <div><i>a</i>{S.v() && <b>yes</b>}</div>`],
      ['adjacent', `const App = () => <div>{S.v() && <b>yes</b>}{S.w() && <u>w</u>}</div>`],
    ] as const) {
      for (const init of [false, '', 0, null, Number.NaN, 5]) {
        it(`${label}, \`&&\` starting at ${String(init) || "''"}, then 0 -> null -> 5 -> ''`, async () => {
          const hv = signal<unknown>(init)
          const hw = signal<unknown>(init)
          const { host } = await roundTrip(compile, src, { v: hv, w: hw })
          const cv = signal<unknown>(init)
          const cw = signal<unknown>(init)
          const client = clientMount(src, { v: cv, w: cw })
          const sig = (h: Element) => shape(h.querySelector('div') as Element)
          expect(sig(host)).toBe(sig(client))
          for (const next of [0, null, 5, '']) {
            hv.set(next)
            hw.set(next)
            cv.set(next)
            cw.set(next)
            expect(sig(host)).toBe(sig(client))
          }
        })
      }
    }
  })

  describe(`an arm the template path refuses is not baked into HTML (${name})`, () => {
    // Raw-text elements, void elements written with children and
    // property-only attributes stay on h() outside a conditional; a _cond arm
    // renders exactly what the same element renders unconditionally.
    for (const arm of [
      '<style>a &amp; b</style>',
      '<div><style>a &amp; b</style></div>',
      '<textarea defaultValue="dv"></textarea>',
      '<p textContent="T">body</p>',
      '<p><br>x</br>y</p>',
      '<meta httpEquiv="refresh"></meta>',
      '<noscript><b>n</b></noscript>',
      '<form acceptCharset="utf-8"></form>',
    ]) {
      it(arm, () => {
        const v = signal(false)
        const condSrc = `const App = () => <main>{S.v() ? ${arm} : null}</main>`
        const { App, out } = compileApp(compile, condSrc, { v }, false)
        expect(out).toContain('_cond(')
        expect(out).not.toContain(`_cond(v, "`)
        const host = document.createElement('div')
        document.body.appendChild(host)
        disposers.push(dom.mount(core.h(App as never, null), host))
        v.set(true)
        const ref = document.createElement('div')
        document.body.appendChild(ref)
        disposers.push(dom.mount(core.h(compileApp(compile, `const App = () => <main>${arm}</main>`, {}, false).App as never, null), ref))
        expect(strip(host.innerHTML)).toBe(strip(ref.innerHTML))
        const ta = host.querySelector('textarea')
        if (ta) expect(ta.value).toBe(ref.querySelector('textarea')!.value)
      })
    }
  })

  describe(`a _cond inside a <Show> fallback, re-shown after hydration (${name})`, () => {
    // Compiled-hydration fuzz seed 966, found while <Show> re-inserted the SAME
    // fallback element (a `computed` verdict that was dropped from this PR):
    // the hydrated arm's teardown removed its adopted nodes, a client mount's
    // left them. With main's <Show> the fallback item rebuilds itself on
    // re-show, so this parity check passes with or without `_cond`'s
    // teardown rule (both leave the nodes, `_detachAsUnit`); it stays as a
    // parity check, not as that rule's lock.
    for (const [s0, s1] of [[false, false], [false, true], [true, false], [true, true]] as const) {
      it(`when=${s0} arm=${s1}: hydrated and client trees stay equal across show / re-show`, async () => {
        const src = `const App = () => <main><Show when={() => Boolean(S.a())} fallback={<p>{() => (S.b() ? <span>a{S.t()}</span> : <i>b</i>)}</p>}><input /></Show></main>`
        const A = { a: signal<unknown>(s0), b: signal<unknown>(s1), t: signal("t") }
        const B = { a: signal<unknown>(s0), b: signal<unknown>(s1), t: signal("t") }
        const { host } = await roundTrip(compile, src, A)
        const client = document.createElement('div')
        document.body.appendChild(client)
        disposers.push(dom.mount(core.h(compileApp(compile, src, B, false).App as never, null), client))
        for (const [x, y] of [[!s0, !s1], [s0, s1]]) {
          A.a.set(x)
          A.b.set(y)
          B.a.set(x)
          B.b.set(y)
          expect(strip(host.innerHTML)).toBe(strip(client.innerHTML))
        }
      })
    }
  })

  it(`a hydrated _cond leaves no subscriber on its test after teardown (${name})`, async () => {
    for (const src of [
      `const App = () => <div>{S.on() ? <i>a</i> : <b>b</b>}</div>`,
      `const App = () => <div><b>x</b>{S.on() ? <Panel/> : null}<i>y</i></div>`,
    ]) {
      const on = signal(true)
      const { dispose } = await roundTrip(compile, src, { on, Panel: () => core.h('p', null, 'p') })
      on.set(false)
      on.set(true)
      expect(_hasSubscribers(on)).toBe(true)
      dispose()
      expect(_hasSubscribers(on)).toBe(false)
    }
  })

  // Coverage asked by the final review of #5041.
  it(`a _cond inside <Suspense>, rendered by renderToStream, hydrates, keeps and flips (${name})`, async () => {
    const on = signal(true)
    const n = signal(1)
    const S = { on, n }
    const src = `const App = () => <main><Suspense fallback={<p>loading</p>}><div>{S.on() ? <b>{S.n()}</b> : <i>off</i>}</div></Suspense></main>`
    const stream = server.renderToStream(core.h(compileApp(compile, src, S, true).App as never, null) as never) as ReadableStream<string>
    let html = ''
    const reader = stream.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      html += value
    }
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.appendChild(host)
    // The stream sends the fallback first and the resolved boundary as a
    // <template> plus an inline swap script; happy-dom runs no inline script,
    // so the swap it performs (`__NS`) is done here, exactly as written there.
    expect(html).toContain('__NS(')
    for (const t of Array.from(host.querySelectorAll('template[id^="pyreon-t-"]')) as HTMLTemplateElement[]) {
      const slot = host.querySelector(`#pyreon-s-${t.id.slice('pyreon-t-'.length)}`)!
      slot.replaceWith(t.content.cloneNode(true))
      t.remove()
    }
    for (const sc of Array.from(host.querySelectorAll('script'))) sc.remove()
    const serverB = host.querySelector('b')
    expect(serverB?.textContent, html).toBe('1')
    const client = compileApp(compile, src, S, false)
    expect(client.out).toContain('_cond(')
    disposers.push(dom.hydrateRoot(host, core.h(client.App as never, null)))
    expect(host.querySelector('b')).toBe(serverB)
    n.set(2)
    expect(host.querySelector('b')).toBe(serverB)
    expect(serverB!.textContent).toBe('2')
    on.set(false)
    expect(strip(host.querySelector('main')!.innerHTML)).toBe('<div><i>off</i></div>')
    on.set(true)
    expect(host.querySelector('b')!.textContent).toBe('2')
  })

  it(`an ErrorBoundary inside a hydrated branch: adopted, kept, catches a later child throw, recovers (${name})`, async () => {
    const on = signal(true)
    const n = signal(1)
    const bad = signal(false)
    let setups = 0
    const Child = () => {
      setups++
      if (bad()) throw new Error('boom')
      return core.h('span', null, 'ok')
    }
    const S = { on, n, bad, Child }
    const src = `const App = () => <div>{S.on() ? <ErrorBoundary fallback={(e) => <p>caught</p>}><Child/></ErrorBoundary> : <i>off</i>}</div>`
    const prevErr = console.error
    console.error = () => {}
    try {
      const { host, out } = await roundTrip(compile, src, S)
      expect(out).toContain('_cond(')
      const span = host.querySelector('span')
      expect(span?.textContent).toBe('ok')
      setups = 0
      n.set(2) // not read by the test: nothing re-runs
      expect(host.querySelector('span')).toBe(span)
      on.set(false)
      bad.set(true)
      on.set(true)
      expect(strip(host.innerHTML)).toBe('<div><p>caught</p></div>')
      on.set(false)
      bad.set(false)
      on.set(true)
      expect(strip(host.innerHTML)).toBe('<div><span>ok</span></div>')
      expect(setups).toBe(2)
    } finally {
      console.error = prevErr
    }
  })

  // Delta review 3 of #5041: re-entrant adoption inside an ErrorBoundary and in a streamed Suspense boundary.
  for (const when of ['setup', 'onMount'] as const) {
    it(`an ErrorBoundary around an adopted arm whose ${when} writes the test (${name})`, async () => {
      const on = signal(true)
      let armed = false
      const W = () => {
        const fire = () => {
          if (!armed) return
          armed = false
          on.set(false)
        }
        if (when === 'setup') fire()
        else core.onMount(fire)

        return core.h('em', null, 'W')
      }
      const src = `const App = () => <div>{S.on() ? <ErrorBoundary fallback={(e) => <p>caught</p>}><W/></ErrorBoundary> : <i>off</i>}</div>`
      const S = { on, W }
      const html = await renderToString(core.h(compileApp(compile, src, S, true).App as never, null) as never)
      const host = document.createElement('div')
      host.innerHTML = html
      document.body.appendChild(host)
      armed = true
      const errors: unknown[] = []
      const pe = console.error
      console.error = (...a: unknown[]) => errors.push(a)
      try {
        const client = compileApp(compile, src, S, false)
        expect(client.out).toContain('_cond(')
        disposers.push(dom.hydrateRoot(host, core.h(client.App as never, null)))
        expect(strip(host.innerHTML)).toBe('<div><i>off</i></div>')
        on.set(true)
        expect(strip(host.innerHTML)).toBe('<div><em>W</em></div>')
        on.set(false)
        expect(strip(host.innerHTML)).toBe('<div><i>off</i></div>')
      } finally {
        console.error = pe
      }
      expect(errors).toEqual([])
    })
  }

  it(`a streamed Suspense boundary whose adopted _cond arm writes the test from a ref (${name})`, async () => {
    const on = signal(true)
    let armed = false
    const fireRef = () => {
      if (!armed) return
      armed = false
      on.set(false)
    }
    const S = { on, fireRef }
    const src = `const App = () => <main><Suspense fallback={<p>loading</p>}><div><u>x</u>{S.on() ? <b ref={() => S.fireRef()}>A</b> : <i>B</i>}<u>y</u></div></Suspense></main>`
    const stream = server.renderToStream(core.h(compileApp(compile, src, S, true).App as never, null) as never) as ReadableStream<string>
    let html = ''
    const reader = stream.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      html += value
    }
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.appendChild(host)
    for (const t of Array.from(host.querySelectorAll('template[id^="pyreon-t-"]')) as HTMLTemplateElement[]) {
      host.querySelector(`#pyreon-s-${t.id.slice('pyreon-t-'.length)}`)!.replaceWith(t.content.cloneNode(true))
      t.remove()
    }
    for (const sc of Array.from(host.querySelectorAll('script'))) sc.remove()
    armed = true
    const client = compileApp(compile, src, S, false)
    expect(client.out).toContain('_cond(')
    disposers.push(dom.hydrateRoot(host, core.h(client.App as never, null)))
    const inner = () => strip(host.querySelector('main div')!.innerHTML)
    expect(inner()).toBe('<u>x</u><i>B</i><u>y</u>')
    on.set(true)
    expect(inner()).toBe('<u>x</u><b>A</b><u>y</u>')
    on.set(false)
    expect(inner()).toBe('<u>x</u><i>B</i><u>y</u>')
  })

  it(`reads made while ADOPTING an arm (a component's setup) do not subscribe the boundary (${name})`, async () => {
    const x = signal(1)
    const n = signal(6)
    let setups = 0
    const Panel = () => {
      setups++
      x()
      return core.h('p', null, 'p')
    }
    const g = globalThis as { __pyreon_count__?: ((k: string, c?: number) => void) | undefined }
    const prev = g.__pyreon_count__
    let keeps = 0
    g.__pyreon_count__ = (k) => {
      if (k === 'runtime.cond.keep') keeps++
    }
    try {
      const { out } = await roundTrip(compile, `const App = () => <div>{S.n() > 5 ? <Panel/> : <i>b</i>}</div>`, { n, Panel })
      expect(out).toContain('_cond(')
      const s0 = setups
      x.set(2)
      x.set(3)
      expect(keeps).toBe(0)
      expect(setups).toBe(s0)
    } finally {
      g.__pyreon_count__ = prev
    }
  })
}

