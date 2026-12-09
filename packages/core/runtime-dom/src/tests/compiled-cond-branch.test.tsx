/**
 * Compiled conditional children (`{T ? A : B}`, `{T && A}`) lower to `_cond`,
 * a branch primitive that KEEPS the mounted branch while the test's truthiness
 * is unchanged. Before, every re-run of the condition rebuilt the branch
 * (`_mountSlot` → `mountReactive`), so `{n() > 5 ? <input/> : <span/>}`
 * recreated the input on 6 → 7. `<Show>` / `<Switch>` are unchanged (main's
 * accessors); what they keep and rebuild is locked below.
 *
 * Real source through each compiler backend, lowered to `h()`, mounted.
 */
import { createRequire } from 'node:module'
import { transformJSX, transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { createStore, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _rdTargetBindings } from '@pyreon/reactivity/internal'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import * as template from '../template'

type Backend = (source: string) => string

const backends: [string, Backend][] = [['JavaScript', (source) => transformJSX_JS(source, 'cond.tsx').code]]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source) => native.transformJsx(source, 'cond.tsx', false, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = {}

for (const ns of [reactivity, core, template, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k)) RUNTIME[k] = v
}

function load(compile: Backend, src: string, S: Record<string, unknown> = {}) {
  const out = compile(src)
  const body = transformSync(out.replace(/^import\s.*$/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  // S's components are also plain identifiers: a member tag (`<Panel/>`)
  // is an eager property read, so a branch holding one is not lowered.
  const scope = { ...RUNTIME, ...S, S }
  const App = new Function(...Object.keys(scope), `${body}\nreturn App`)(...Object.values(scope)) as (
    p: unknown,
  ) => unknown

  return { App, out }
}

const mounted: (() => void)[] = []
const g = globalThis as { __pyreon_count__?: ((name: string, n?: number) => void) | undefined }
let counts: Record<string, number> = {}
let prevSink: typeof g.__pyreon_count__

beforeEach(() => {
  counts = {}
  prevSink = g.__pyreon_count__
  g.__pyreon_count__ = (name, n = 1) => {
    counts[name] = (counts[name] ?? 0) + n
  }
})

afterEach(() => {
  for (const c of mounted.splice(0)) c()
  g.__pyreon_count__ = prevSink
  document.body.innerHTML = ''
})

function mountApp(App: (p: unknown) => unknown, props: Record<string, unknown> = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const unmount = dom.mount(core.h(App as never, props), container)
  let done = false
  const dispose = () => {
    if (done) return
    done = true
    unmount()
    container.remove()
  }
  mounted.push(dispose)

  return { root: container, dispose }
}

const strip = (html: string) => html.replace(/<!--[^>]*-->/g, '')

for (const [name, compile] of backends) {
  describe(`compiled conditional branch (${name})`, () => {
    it('lowers the maplist row cell to _cond with a direct test and static HTML branches', () => {
      const { out } = load(
        compile,
        `const App = (props) => <table><tbody><For each={props.rows} by={(r) => r.id}>{(row) => (
          <tr><td class="status">{row.done() ? <span class="done">done</span> : <em class="todo">todo</em>}</td></tr>
        )}</For></tbody></table>`,
      )
      expect(out).toContain(
        '_cond(row.done, "<span class=\\"done\\">done</span>", "<em class=\\"todo\\">todo</em>", __e0, __p0, 1, row)',
      )
      expect(out).not.toContain('_mountSlot')
    })

    it('keeps a templated branch (identity, typed value) while the truthiness holds', () => {
      const n = signal(6)
      const { App, out } = load(compile, `const App = () => <div>{S.n() > 5 ? <label><input class="big"/></label> : <span>small</span>}</div>`, { n })
      expect(out).toContain('_cond(')
      const { root } = mountApp(App)
      const input = root.querySelector('input')!
      input.value = 'typed'
      n.set(7)
      expect(root.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
      n.set(2)
      expect(root.querySelector('input')).toBeNull()
      expect(strip(root.innerHTML)).toBe('<div><span>small</span></div>')
      n.set(9)
      const again = root.querySelector('input')
      expect(again).not.toBeNull()
      expect(again).not.toBe(input)
    })

    it('keeps a plain-VNode branch (a self-closing <input/>) while the truthiness holds', () => {
      const n = signal(6)
      const { App } = load(compile, `const App = () => <div>{S.n() > 5 ? <input class="big"/> : <span>small</span>}</div>`, { n })
      const { root } = mountApp(App)
      const input = root.querySelector('input')!
      input.value = 'typed'
      n.set(7)
      expect(root.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
    })

    it('keeps a component branch (no second setup) while the truthiness holds; its props stay reactive', () => {
      let setups = 0
      function Panel(props: { label: string }) {
        setups++
        return core.h('p', null, () => props.label)
      }
      const n = signal(6)
      const label = signal('a')
      const { App } = load(compile, `const App = () => <div>{S.n() > 5 ? <Panel label={S.label()}/> : null}</div>`, { n, label, Panel })
      const { root } = mountApp(App)
      expect(strip(root.innerHTML)).toBe('<div><p>a</p></div>')
      n.set(7)
      label.set('b')
      expect(setups).toBe(1)
      expect(strip(root.innerHTML)).toBe('<div><p>b</p></div>')
      n.set(0)
      expect(strip(root.innerHTML)).toBe('<div></div>')
      n.set(8)
      expect(setups).toBe(2)
      expect(strip(root.innerHTML)).toBe('<div><p>b</p></div>')
    })

    it('a component branch mounted by a flip resolves ancestor context', () => {
      const Ctx = core.createContext('none')
      function Provider(props: { children?: unknown }) {
        core.provide(Ctx, 'provided')
        return props.children as never
      }
      function Reader() {
        return core.h('b', null, core.useContext(Ctx))
      }
      const on = signal(false)
      const { App } = load(compile, `const App = () => <Provider><div>{S.on() ? <Reader/> : <i>off</i>}</div></Provider>`, { on, Provider, Reader })
      const { root } = mountApp(App)
      expect(strip(root.innerHTML)).toBe('<div><i>off</i></div>')
      on.set(true)
      expect(strip(root.innerHTML)).toBe('<div><b>provided</b></div>')
    })

    it('flips both ways repeatedly and nested conditionals keep their own branch', () => {
      const a = signal(1)
      const b = signal(1)
      const { App } = load(
        compile,
        `const App = () => <main>{S.a() ? <section>{S.b() > 0 ? <i>pos</i> : <u>neg</u>}</section> : <p>none</p>}</main>`,
        { a, b },
      )
      const { root } = mountApp(App)
      const section = root.querySelector('section')
      const i = root.querySelector('i')
      b.set(2)
      expect(root.querySelector('i')).toBe(i)
      a.set(3)
      expect(root.querySelector('section')).toBe(section)
      for (let k = 0; k < 4; k++) {
        a.set(0)
        expect(strip(root.innerHTML)).toBe('<main><p>none</p></main>')
        a.set(1)
        expect(strip(root.innerHTML)).toBe('<main><section><i>pos</i></section></main>')
        b.set(-1)
        expect(strip(root.innerHTML)).toBe('<main><section><u>neg</u></section></main>')
        b.set(1)
      }
    })

    it('`T && A` renders the falsy test value exactly as before (0, NaN shown; "", null, false, undefined not)', () => {
      const v = signal<unknown>(0)
      const { App, out } = load(compile, `const App = () => <div>{S.v() && <b>yes</b>}</div>`, { v })
      expect(out).toMatch(/_cond\(.*, "<b>yes<\/b>", 0, /)
      const { root } = mountApp(App)
      const text = () => root.querySelector('div')!.textContent
      const table: [unknown, string][] = [
        [0, '0'],
        ['', ''],
        [Number.NaN, 'NaN'],
        [null, ''],
        [false, ''],
        [undefined, ''],
        [1, 'yes'],
        [0, '0'],
        [true, 'yes'],
        [Number.NaN, 'NaN'],
        [0, '0'],
        [0n, '0'],
        [true, 'yes'],
        [0n, '0'],
      ]
      expect(text()).toBe('0')
      for (const [value, shown] of table) {
        v.set(value)
        expect(text()).toBe(shown)
      }
    })

    it('a branch whose handler reads a signal eagerly keeps today\'s _mountSlot emit', () => {
      const { out } = load(compile, `const App = () => <div>{S.on() ? <button onClick={S.make(S.x())}>b</button> : null}</div>`)
      expect(out).not.toContain('_cond(')
      expect(out).toContain('_mountSlot(')
    })
  })

  // <Show>/<Switch> are unchanged by this PR (main's accessor implementation).
  // These lock what they keep and what they rebuild on a same-truthiness
  // re-run, so the docs that state it stay true: only a <Show> with one
  // or several compiled-template children (NativeItems, the runtime's identity
  // skip) are kept; a component, an h() child, several children holding one
  // and a <Switch>'s picked branch (templated or a component) are rebuilt.
  describe(`<Show> / <Switch> on a same-truthiness re-run, as on main (${name})`, () => {
    const showSrc = (child: string) =>
      `const App = () => <div><Show when={() => S.n() > 5} fallback={<span>small</span>}>${child}</Show></div>`
    const counter = () => {
      const c = {
        setups: 0,
        Panel: () => {
          c.setups++
          return core.h('p', null, 'panel')
        },
      }

      return c
    }

    it('a templated child is kept', () => {
      const n = signal(6)
      const { App } = load(compile, showSrc('<label><input class="big"/></label>'), { n })
      const { root } = mountApp(App)
      const input = root.querySelector('input')!
      input.value = 'typed'
      n.set(7)
      expect(root.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
    })

    it('several templated children are kept', () => {
      const n = signal(6)
      const { App } = load(compile, showSrc('<label><input class="a"/></label><label><input class="b"/></label>'), { n })
      const { root } = mountApp(App)
      const [a, b] = Array.from(root.querySelectorAll('input'))
      n.set(7)
      expect(root.querySelector('input.a')).toBe(a)
      expect(root.querySelector('input.b')).toBe(b)
    })

    it('<Switch> rebuilds even a templated <Match> child while the same branch stays picked', () => {
      const n = signal(6)
      const { App } = load(
        compile,
        `const App = () => <div><Switch fallback={<i>none</i>}><Match when={() => S.n() > 5}><label><input/></label></Match><Match when={() => S.n() > 0}><b>small</b></Match></Switch></div>`,
        { n },
      )
      const { root } = mountApp(App)
      const input = root.querySelector('input')
      n.set(7)
      expect(root.querySelector('input')).not.toBe(input)
      expect(strip(root.innerHTML)).toBe('<div><label><input></label></div>')
    })

    it('a self-closing (h()) child is rebuilt', () => {
      const n = signal(6)
      const { App } = load(compile, showSrc('<input class="big"/>'), { n })
      const { root } = mountApp(App)
      const input = root.querySelector('input')!
      n.set(7)
      expect(root.querySelector('input')).not.toBe(input)
      n.set(1)
      expect(strip(root.innerHTML)).toBe('<div><span>small</span></div>')
    })

    it('a component child is set up again on every re-run', () => {
      const c = counter()
      const n = signal(6)
      const { App } = load(compile, showSrc('<Panel/>'), { n, Panel: c.Panel })
      mountApp(App)
      n.set(7)
      n.set(8)
      expect(c.setups).toBe(3)
    })

    it('a component child behind a TEXT fallback is set up again on every re-run', () => {
      const c = counter()
      const n = signal(1)
      const { App } = load(compile, `const App = () => <div><Show when={() => S.n() > 5} fallback="loading"><Panel/></Show></div>`, { n, Panel: c.Panel })
      const { root } = mountApp(App)
      expect(strip(root.innerHTML)).toBe('<div>loading</div>')
      n.set(6)
      n.set(7)
      expect(c.setups).toBe(2)
      n.set(0)
      expect(strip(root.innerHTML)).toBe('<div>loading</div>')
    })

    it('several children behind a text fallback are rebuilt on every re-run', () => {
      const c = counter()
      const n = signal(1)
      const { App } = load(compile, `const App = () => <div><Show when={() => S.n() > 5} fallback="loading"><Panel/><Panel/></Show></div>`, { n, Panel: c.Panel })
      const { root } = mountApp(App)
      n.set(6)
      const first = root.querySelector('p')
      n.set(7)
      n.set(8)
      expect(root.querySelector('p')).not.toBe(first)
      expect(root.querySelectorAll('p').length).toBe(2)
      expect(c.setups).toBe(6)
    })

    it('<Switch> re-runs the picked <Match> branch on every re-run', () => {
      const c = counter()
      const n = signal(6)
      const { App } = load(
        compile,
        `const App = () => <div><Switch fallback={<i>none</i>}><Match when={() => S.n() > 5}><Panel/></Match><Match when={() => S.n() > 0}><b>small</b></Match></Switch></div>`,
        { n, Panel: c.Panel },
      )
      const { root } = mountApp(App)
      n.set(7)
      n.set(8)
      expect(c.setups).toBe(3)
      n.set(1)
      expect(strip(root.innerHTML)).toBe('<div><b>small</b></div>')
      n.set(0)
      expect(strip(root.innerHTML)).toBe('<div><i>none</i></div>')
    })
  })

  describe(`_cond inside list rows (${name})`, () => {
    function rowsOf(n: number) {
      return Array.from({ length: n }, (_, i) => ({ id: i + 1, label: signal(`r${i + 1}`), done: signal<unknown>(i % 2 === 0 ? 1 : 0) }))
    }

    for (const shape of ['For', 'map'] as const) {
      const src =
        shape === 'For'
          ? `const App = (props) => <table><tbody><For each={props.rows} by={(r) => r.id}>{(row) => (
              <tr><td>{row.label()}</td><td>{row.done() ? <Badge/> : <em>todo</em>}</td></tr>
            )}</For></tbody></table>`
          : `const App = (props) => <table><tbody>{props.rows().map((row) => (
              <tr key={row.id}><td>{row.label()}</td><td>{row.done() ? <Badge/> : <em>todo</em>}</td></tr>
            ))}</tbody></table>`

      it(`${shape}: a label write re-runs nothing else; removal disposes a branch once; clear-all works`, () => {
        let unmounts = 0
        function Badge() {
          core.onUnmount(() => {
            unmounts++
          })

          return core.h('span', null, 'done')
        }
        const rows = signal(rowsOf(4))
        let listRuns = 0
        const each = () => {
          listRuns++
          return rows()
        }
        const { App, out } = load(compile, src, { Badge })
        expect(out).toContain('_cond(row.done')
        const { root } = mountApp(App, { rows: shape === 'For' ? core._rp(each) : each })
        expect(root.querySelectorAll('span').length).toBe(2)
        const runsBefore = listRuns
        counts = {}
        rows.peek()[1]!.label.set('changed')
        expect(root.querySelectorAll('tr')[1]!.firstElementChild!.textContent).toBe('changed')
        // The M-E2 question: no list re-run, no effect run, no branch rebuilt.
        expect(listRuns).toBe(runsBefore)
        expect(counts['reactivity.effectRun'] ?? 0).toBe(0)
        expect(counts['runtime.cond'] ?? 0).toBe(0)
        expect(counts['runtime.tpl'] ?? 0).toBe(0)
        // A same-truthiness write (1 → 2) keeps the branch.
        const badge = root.querySelector('span')
        rows.peek()[0]!.done.set(2)
        expect(root.querySelector('span')).toBe(badge)
        // Remove row 1 (a Badge branch): its branch is disposed exactly once.
        rows.set(rows.peek().slice(1))
        expect(unmounts).toBe(1)
        expect(root.querySelectorAll('tr').length).toBe(3)
        // Clear all (bulk detach): the remaining Badge disposes once.
        rows.set([])
        expect(unmounts).toBe(2)
        expect(root.querySelectorAll('tr').length).toBe(0)
      })
    }
  })

  // Final review of #5041: a read `isDynamic` cannot see (a store proxy, a
  // getter, a constructor) in a position evaluated while the branch is built
  // keeps the branch on `_mountSlot`, so it stays live exactly as on main.
  describe(`an eager read the compiler cannot classify keeps the rebuilding emit (${name})`, () => {
    it('store reads in an attribute, a text child and a component prop stay live', () => {
      const store = createStore({ label: 'a' })
      const on = signal(true)
      const Label = (p: { text: string }) => core.h('em', null, () => p.text)
      const { App, out } = load(
        compile,
        `const App = () => <div>{S.on() ? <span title={S.store.label}>{S.store.label}</span> : null}{S.on() ? <Label text={S.store.label}/> : null}</div>`,
        { on, store, Label },
      )
      expect(out).not.toContain('_cond(')
      const { root } = mountApp(App)
      expect(strip(root.innerHTML)).toBe('<div><span title="a">a</span><em>a</em></div>')
      store.label = 'b'
      expect(strip(root.innerHTML)).toBe('<div><span title="b">b</span><em>b</em></div>')
    })

    it('a getter and a constructor read stay live', () => {
      const v = signal('a')
      const on = signal(true)
      const g = {
        get v() {
          return v()
        },
      }
      const Box = class {
        x = v()
      }
      const { App } = load(compile, `const App = () => <div>{S.on() ? <i title={S.g.v} lang={new S.Box().x}>x</i> : null}</div>`, { on, g, Box })
      const { root } = mountApp(App)
      v.set('b')
      expect(strip(root.innerHTML)).toBe('<div><i title="b" lang="b">x</i></div>')
    })
  })

  describe(`the arrow form and the shapes that still rebuild (${name})`, () => {
    function counter() {
      const st = { setups: 0, Panel: () => {
        st.setups++
        return core.h('p', null, 'panel')
      } }

      return st
    }

    it('`{() => (T ? A : B)}` lowers to _cond and keeps the branch', () => {
      const st = counter()
      const n = signal(6)
      const { App, out } = load(compile, `const App = () => <div>{() => (S.n() > 5 ? <Panel/> : null)}</div>`, { n, Panel: st.Panel })
      expect(out).toContain('_cond(')
      mountApp(App)
      n.set(7)
      n.set(8)
      expect(st.setups).toBe(1)
    })

    it('an `||` arm is not a _cond and still rebuilds on every re-run (documented)', () => {
      const st = counter()
      const n = signal(6)
      const { App, out } = load(compile, `const App = () => <div>{S.n() > 5 ? (S.x || <Panel/>) : null}</div>`, { n, Panel: st.Panel, x: null })
      expect(out).not.toContain('_cond(')
      mountApp(App)
      n.set(7)
      n.set(8)
      expect(st.setups).toBe(3)
    })
  })

  describe(`teardown leaves no subscriber behind (${name})`, () => {
    for (const [label, src] of [
      ['_cond, direct tier', `const App = () => <div>{S.on() ? <i>a</i> : <b>b</b>}</div>`],
      ['_cond, effect tier', `const App = () => <div>{S.on() ? <Panel/> : null}</div>`],
      ['<Show> (its verdict computed)', `const App = () => <div><Show when={() => S.on()}><Panel/></Show></div>`],
      ['<Switch> (its picked-branch computed)', `const App = () => <div><Switch><Match when={() => S.on()}><Panel/></Match></Switch></div>`],
    ] as const) {
      it(label, () => {
        const on = signal(true)
        const { App } = load(compile, src, { on, Panel: () => core.h('p', null, 'p') })
        const { dispose } = mountApp(App)
        on.set(false)
        on.set(true)
        expect(_hasSubscribers(on)).toBe(true)
        dispose()
        expect(_hasSubscribers(on)).toBe(false)
      })
    }
  })

  // Two moments a branch can throw, with different retry rules:
  // - while the arm is BUILT (its template's bind throws before the boundary
  //   records the new key): retried on every re-run of the test, as on main;
  // - while the built arm is MOUNTED (a component's setup throws; the mount
  //   reports it): the key is recorded, so it is retried only on a flip.
  describe(`a branch that throws (${name})`, () => {
    it('a throw while the arm is built is retried on every re-run, as on main', () => {
      let calls = 0
      const boom = () => {
        calls++
        throw new Error('boom')
      }
      const n = signal(1)
      const prev = console.error
      console.error = () => {}
      try {
        const { root } = mountApp(load(compile, `const App = () => <div>{S.n() > 0 ? <b>{S.boom()}</b> : <i>x</i>}</div>`, { n, boom }).App)
        const first = calls
        expect(first).toBeGreaterThan(0)
        n.set(2)
        n.set(3)
        expect(calls).toBe(first * 3)
        n.set(0)
        expect(strip(root.innerHTML)).toBe('<div><i>x</i></div>')
      } finally {
        console.error = prev
      }
    })

    it('a throw while the arm is mounted (component setup) is retried only when the condition flips', () => {
      let calls = 0
      function Boom(): never {
        calls++
        throw new Error('boom')
      }
      const n = signal(6)
      const errors: unknown[] = []
      const off = core.registerErrorHandler((e: unknown) => {
        errors.push(e)
      })
      const { App } = load(compile, `const App = () => <div>{S.n() > 5 ? <Boom/> : <i>ok</i>}</div>`, { n, Boom })
      const { root } = mountApp(App)
      expect(calls).toBe(1)
      n.set(7)
      expect(calls).toBe(1)
      n.set(1)
      expect(strip(root.innerHTML)).toBe('<div><i>ok</i></div>')
      n.set(9)
      expect(calls).toBe(2)
      off()
    })
  })

  describe(`_cond re-entrancy and cleanup (${name})`, () => {
    it('a branch whose setup flips the test is superseded; its cleanup runs once', () => {
      const n = signal(0)
      let unmounts = 0
      function Flipper() {
        core.onUnmount(() => {
          unmounts++
        })
        n.set(0)
        return core.h('b', null, 'flipper')
      }
      const { App } = load(compile, `const App = () => <div>{S.n() > 0 ? <Flipper/> : <span>zero</span>}</div>`, { n, Flipper })
      const { root, dispose } = mountApp(App)
      n.set(1)
      expect(strip(root.innerHTML)).toBe('<div><span>zero</span></div>')
      expect(unmounts).toBe(1)
      dispose()
      expect(unmounts).toBe(1)
    })

    it('an ErrorBoundary around a throwing branch shows its fallback and recovers on a flip', () => {
      const on = signal(false)
      function Thrower(): never {
        throw new Error('boom')
      }
      const { App } = load(
        compile,
        `const App = () => <div><ErrorBoundary fallback={(e) => <p>caught</p>}><div>{S.on() ? <Thrower/> : <span>ok</span>}</div></ErrorBoundary></div>`,
        { on, Thrower },
      )
      const { root } = mountApp(App)
      expect(strip(root.innerHTML)).toContain('<span>ok</span>')
      on.set(true)
      expect(strip(root.innerHTML)).toContain('caught')
    })

    it('a component branch flipped away to a null arm is unmounted once, not again on teardown', () => {
      let unmounts = 0
      function Panel() {
        core.onUnmount(() => {
          unmounts++
        })

        return core.h('p', null, 'p')
      }
      const n = signal(1)
      const { App } = load(compile, `const App = () => <div>{S.n() > 0 ? <Panel/> : null}</div>`, { n, Panel })
      const { dispose } = mountApp(App)
      n.set(0)
      expect(unmounts).toBe(1)
      dispose()
      expect(unmounts).toBe(1)
    })

    it('a component branch is unmounted exactly once on teardown', () => {
      let unmounts = 0
      function Panel() {
        core.onUnmount(() => {
          unmounts++
        })

        return core.h('p', null, 'p')
      }
      const n = signal(1)
      const { App } = load(compile, `const App = () => <div>{S.n() ? <Panel/> : null}</div>`, { n, Panel })
      const { dispose } = mountApp(App)
      n.set(2)
      dispose()
      expect(unmounts).toBe(1)
    })
  })
}

// The keep rule lives in the producers that own a verdict (`_cond`, `<Show>`,
// `<Switch>`), NOT in the renderer: `signal.trigger()` after an in-place
// mutation still re-mounts a reactive child, at any depth (review of #5041:
// a renderer-wide identity skip showed stale content in all three).
describe('signal.trigger() after an in-place mutation still re-mounts', () => {
  const { h } = core
  function mountInto(child: () => unknown) {
    const root = document.createElement('div')
    document.body.appendChild(root)
    mounted.push(dom.mount(h('ul', null, child as never), root))

    return root
  }

  it('a nested array mutated in place', () => {
    const inner: unknown[] = [h('li', null, 'a')]
    const rows = signal<unknown[]>([h('li', null, 'head'), inner])
    const root = mountInto(() => rows())
    expect(root.textContent).toBe('heada')
    inner.push(h('li', null, 'b'))
    rows.trigger()
    expect(root.textContent).toBe('headab')
  })

  it('an array element VNode mutated in place', () => {
    const el = h('li', null, 'a') as unknown as { children: unknown[] }
    const rows = signal<unknown[]>([el])
    const root = mountInto(() => rows())
    el.children[0] = 'z'
    rows.trigger()
    expect(root.textContent).toBe('z')
  })

  it('a VNode mutated in place', () => {
    const v = h('p', { class: 'a' }, 'x') as unknown as { props: Record<string, unknown>; children: unknown[] }
    const s = signal<unknown>(v)
    const root = mountInto(() => s())
    v.props.class = 'b'
    v.children[0] = 'y'
    s.trigger()
    expect(root.querySelector('p')!.className + root.textContent).toBe('by')
  })
})

// Plain Mode: the pre-pass turns `state()` into a signal before the backend, so
// a conditional over it lowers to `_cond` and keeps / flips like any other.
describe('a Plain Mode conditional at runtime', () => {
  it('lowers to _cond, keeps the branch on the same truthiness, flips', () => {
    const out = transformJSX(
      `'use plain'\nimport { state } from '@pyreon/core/plain'\nlet n = state(6)\nexport const bump = (v: number) => { n = v }\nexport const App = () => <div>{n > 5 ? <label><input/></label> : <b>small</b>}</div>`,
      'plain.tsx',
    ).code
    expect(out).toContain('_cond(')
    const body = transformSync(out.replace(/^import\s.*$/gm, '').replace(/^export /gm, ''), { loader: 'tsx' }).code
    const scope = { ...RUNTIME }
    const mod = new Function(...Object.keys(scope), `${body}\nreturn { App, bump }`)(...Object.values(scope)) as {
      App: (p: unknown) => unknown
      bump: (v: number) => void
    }
    const { root } = mountApp(mod.App)
    const input = root.querySelector('input')
    mod.bump(7)
    expect(root.querySelector('input')).toBe(input)
    mod.bump(1)
    expect(strip(root.innerHTML)).toBe('<div><b>small</b></div>')
  })
})

// Pins for what the mutation pass over cond.ts showed no other test observed.
describe('_cond contracts the DOM alone does not show', () => {
  const compile: Backend = (src) => transformJSX_JS(src, 'cond.tsx').code

  it('counts runtime.cond per boundary and runtime.cond.keep per kept run', () => {
    const n = signal(6)
    const { App } = load(compile, `const App = () => <div>{S.n() > 5 ? <b>a</b> : <i>b</i>}</div>`, { n })
    mountApp(App)
    expect(counts['runtime.cond']).toBe(1)
    n.set(7)
    n.set(8)
    expect(counts['runtime.cond.keep']).toBe(2)
  })

  it('a depth-1 member test that is not a signal is called with its receiver', () => {
    const flag = signal(true)
    const obj = {
      flag,
      isOn() {
        return this.flag()
      },
    }
    const { App, out } = load(compile, `const App = () => <div>{obj.isOn() ? <b>a</b> : <i>b</i>}</div>`, { obj })
    expect(out).toMatch(/_cond\(obj\.isOn, .*, obj\)/)
    const { root } = mountApp(App)
    expect(strip(root.innerHTML)).toBe('<div><b>a</b></div>')
    flag.set(false)
    expect(strip(root.innerHTML)).toBe('<div><i>b</i></div>')
  })

  it('the direct tier runs no effect on a flip', () => {
    const on = signal(true)
    const { App, out } = load(compile, `const App = () => <div>{S.on() ? <b>a</b> : <i>b</i>}</div>`, { on })
    expect(out).toContain('_cond(S.on,')
    mountApp(App)
    const before = counts['reactivity.effectRun'] ?? 0
    on.set(false)
    on.set(true)
    expect(counts['reactivity.effectRun'] ?? 0).toBe(before)
  })

  it('a direct-tier boundary built inside an outer reactive accessor does not subscribe that accessor to its test', () => {
    // `||` is not lowered: its accessor builds the <b> template inside its own
    // tracked run, so the inner `_cond`'s first run happens there.
    const on = signal(true)
    const x = signal<unknown>(null)
    const { App, out } = load(compile, `const App = () => <div>{S.x() || <b>{S.on() ? <i>a</i> : <s>b</s>}</b>}</div>`, { on, x })
    expect(out).toContain('_cond(S.on,')
    const { root } = mountApp(App)
    const b = root.querySelector('b')
    on.set(false)
    expect(root.querySelector('b')).toBe(b)
    expect(strip(root.innerHTML)).toBe('<div><b><s>b</s></b></div>')
  })

  it("reads made by an arm's mount or teardown do not subscribe the boundary", () => {
    const x = signal(1)
    const y = signal(1)
    const n = signal(6)
    function Panel() {
      x()
      core.onUnmount(() => {
        y()
      })

      return core.h('p', null, 'p')
    }
    const { App } = load(compile, `const App = () => <div>{S.n() > 5 ? <Panel/> : <i>b</i>}</div>`, { n, Panel })
    mountApp(App)
    x.set(2)
    expect(counts['runtime.cond.keep'] ?? 0).toBe(0)
    n.set(1)
    y.set(2)
    x.set(3)
    expect(counts['runtime.cond.keep'] ?? 0).toBe(0)
  })

  it("an arm's bindings survive a same-truthiness re-run of an effect-tier boundary", () => {
    const n = signal(6)
    const t = signal('a')
    const { App } = load(compile, `const App = () => <div>{S.n() > 5 ? <b>{S.t()}</b> : <i>b</i>}</div>`, { n, t })
    const { root } = mountApp(App)
    n.set(7)
    t.set('b')
    expect(strip(root.innerHTML)).toBe('<div><b>b</b></div>')
  })

  it('a list clear removes no _cond arm node by itself and walks no contains (the bulk-detach window)', () => {
    const rows = signal([1, 2, 3].map((id) => ({ id, on: signal(id % 2 === 0), t: signal('t') })))
    const { App } = load(
      compile,
      `const App = () => <table><tbody><For each={S.rows} by={(r) => r.id}>{(r) => <tr><td>{r.on() ? <b>{r.t()}</b> : <i>x</i>}</td><td>{r.on() ? <b>s</b> : <i>y</i>}</td></tr>}</For></tbody></table>`,
      { rows },
    )
    mountApp(App)
    const proto = Node.prototype as unknown as { contains: (n: Node) => boolean; removeChild: (n: Node) => Node }
    const origContains = proto.contains
    const origRemove = proto.removeChild
    let contains = 0
    let removedArms = 0
    proto.contains = function (this: Node, n: Node) {
      contains++
      return origContains.call(this, n)
    }
    proto.removeChild = function (this: Node, n: Node) {
      if ((n as Element).tagName === 'B' || (n as Element).tagName === 'I') removedArms++
      return origRemove.call(this, n)
    }
    try {
      rows.set([])
    } finally {
      proto.contains = origContains
      proto.removeChild = origRemove
    }
    expect(removedArms).toBe(0)
    expect(contains).toBe(0)
  })

  it('the dev reactive graph labels the boundary as a binding of its parent, and drops one whose test read nothing', () => {
    const on = signal(true)
    const { App } = load(
      compile,
      `const App = (props) => <main><p class="direct">{S.on() ? <b>a</b> : <i>b</i>}</p><p class="effect">{S.on() ? <b>{S.on()}</b> : <i>b</i>}</p><p class="dead">{() => (props.flag ? <b>a</b> : <i>b</i>)}</p></main>`,
      { on },
    )
    const { root } = mountApp(App, { flag: true })
    const bindings = (sel: string) => _rdTargetBindings(root.querySelector(sel)!)
    // one binding (the boundary) is registered on each live slot's parent
    expect(bindings('p.direct')).toHaveLength(1)
    expect(bindings('p.effect')).toHaveLength(1)
    // a test that read nothing can never re-run: its node is dropped
    expect(bindings('p.dead')).toHaveLength(0)
  })
})

