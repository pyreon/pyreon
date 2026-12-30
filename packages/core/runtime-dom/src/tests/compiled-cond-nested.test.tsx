/**
 * What a compiled condition (`_cond`) builds belongs to the ARM, not to the run
 * that built it. The outer condition keeps its arm while its answer is the
 * same; its re-run used to end what the arm had registered while it was built:
 * a nested condition never updated again (a wrong page, no error), an
 * `effect()` in a ref stopped, an `onCleanup()` ran with its element still on
 * the page.
 *
 * Real source through each compiler backend, client mount and hydration. The
 * expected page is always a fresh mount of the same state.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

type Backend = (source: string, ssr: boolean) => string

const backends: [string, Backend][] = [
  ['JavaScript', (source, ssr) => transformJSX_JS(source, 'nested.tsx', ssr ? { ssr: true } : {}).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source, ssr) => native.transformJsx(source, 'nested.tsx', ssr, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = { bindPolymorphicText, _$trackVisitorChanges: dom.trackVisitorChanges }

for (const ns of [reactivity, core, server, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k) && !(k in RUNTIME)) RUNTIME[k] = v
}

function evalApp(out: string, scope: Record<string, unknown>): () => unknown {
  const body = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const all = { ...RUNTIME, ...scope }

  return new Function(...Object.keys(all), `${body}\nreturn App`)(...Object.values(all)) as () => unknown
}

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
})

function track(host: HTMLElement, unmount: () => void) {
  let done = false
  const dispose = () => {
    if (done) return
    done = true
    unmount()
    host.remove()
  }
  open.push(dispose)

  return { host, dispose }
}

function mountApp(App: () => unknown) {
  const host = document.createElement('div')
  document.body.appendChild(host)

  return track(host, dom.mount(core.h(App as never, null), host))
}

function hydrateApp(App: () => unknown, html: string) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  host.innerHTML = html
  const warn = vi.spyOn(console, 'warn')
  const app = track(host, dom.hydrateRoot(host, core.h(App as never, null)))
  expect(warn, 'a hydration mismatch').not.toHaveBeenCalled()
  warn.mockRestore()

  return app
}

const page = (host: HTMLElement) => host.innerHTML.replace(/<!--[^>]*-->/g, '')

/** How many tracking readers does a signal have? */
function readers(source: unknown): number {
  const s = source as { _s1: unknown; _s: Set<unknown> | (() => void) | null }

  return (s._s1 ? 1 : 0) + (typeof s._s === 'function' ? 1 : (s._s?.size ?? 0))
}

/** Run something that is meant to throw or report, without the console output. */
function quiet<T>(fn: () => T): T {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    return fn()
  } finally {
    error.mockRestore()
    warn.mockRestore()
  }
}

const INNER = "{x() % 2 ? <b>odd</b> : <s>even</s>}"

// [label, the page's markup]; `n` drives the outer condition, `x` the inner one
const SHAPES: [string, string][] = [
  ['ternary in a ternary', `{n() > 0 ? <p>${INNER}</p> : <u>off</u>}`],
  ['ternary in the false side', `{n() < 1 ? <u>off</u> : <p>${INNER}</p>}`],
  ['ternary in &&', `{n() > 0 && <p>${INNER}</p>}`],
  ['&& in a ternary', '{n() > 0 ? <p>{x() % 2 === 1 && <b>odd</b>}</p> : null}'],
  ['&& in &&', '{n() > 0 && <p>{x() % 2 === 1 && <b>odd</b>}</p>}'],
  ['three levels', `{n() > 0 ? <p>{n() > -1 && <em>{n() > -2 ? <i>${INNER}</i> : null}</em>}</p> : null}`],
  ['in an attribute', "{n() > 0 ? <p title={x() % 2 ? 'odd' : 'even'}>t</p> : null}"],
  ["in a component's children", `{n() > 0 ? <Box>${INNER}</Box> : null}`],
  ["in an element of a component's children", `{n() > 0 ? <p><Box><i>${INNER}</i></Box></p> : null}`],
  ['both arms hold one', `{n() > 0 ? <p>${INNER}</p> : <u>${INNER}</u>}`],
  ['in a fragment', `{n() > 0 ? <><i>1</i>${INNER}</> : null}`],
  ['in a list row', `<For each={() => [1]} by={(v) => v}>{(v) => <p>{n() > 0 ? <i>${INNER}</i> : null}</p>}</For>`],
  ['the inner one has bindings', '{n() > 0 ? <p>{x() % 2 ? <b title={String(x())}>{x()}</b> : <s>{x() + n()}</s>}</p> : null}'],
]

const Box = (props: { children?: unknown }) => core.h('span', null, props.children as never)

for (const [name, compile] of backends) {
  describe(`nested compiled conditions (${name})`, () => {
    for (const mode of ['mount', 'hydrate'] as const) {
      for (const [label, markup] of SHAPES) {
        it(`${mode} · ${label}: every sequence of 3 writes shows the page of a fresh mount`, async () => {
          const n = signal(1)
          const x = signal(0)
          const src = `const App = () => <div>${markup}</div>`
          const client = compile(src, false)
          expect(client).toContain('_cond(')
          const App = evalApp(client, { n, x, Box })
          const html = await server.renderToString(core.h(evalApp(compile(src, true), { n, x, Box }) as never, null) as never)
          // the expected page of every state, from a fresh mount
          const fresh = new Map<string, string>()
          const expected = () => {
            const key = `${n.peek()}/${x.peek()}`
            if (!fresh.has(key)) {
              const f = mountApp(App)
              fresh.set(key, page(f.host))
              f.dispose()
            }

            return fresh.get(key)
          }
          // outer: two times "on" (the same answer), "off"; inner: the other answer
          const writes = [() => n.set(1), () => n.set(2), () => n.set(0), () => x.update((v) => v + 1)]
          // A hydrated arm is adopted, not built: there each sequence runs again
          // on the arm that is built after a flip away and back.
          const all = writes.length ** 3
          for (let run = 0; run < (mode === 'mount' ? all : 2 * all); run++) {
            const seq = run % all
            n.set(1)
            x.set(0)
            const app = mode === 'mount' ? mountApp(App) : hydrateApp(App, html)
            if (run >= all) {
              n.set(0)
              n.set(1)
            }
            for (let k = 0, rest = seq; k < 3; k++, rest = Math.floor(rest / writes.length)) writes[rest % writes.length]!()
            const got = page(app.host)
            app.dispose()
            expect(got, `writes ${seq.toString(4).padStart(3, '0')} (last first)${run >= all ? ', after a flip' : ''}`).toBe(expected())
            expect(_hasSubscribers(x), 'a reader is left after unmount').toBe(false)
          }
        })
      }
    }

    it('holds no more readers after 1,000 flips than after the first mount, and none after unmount', () => {
      const n = signal(1)
      const x = signal(0)
      const live = new Set<number>()
      let made = 0
      const watch = (el: Element | null) => {
        if (!el) return
        const id = ++made
        reactivity.effect(() => {
          x()
          live.add(id)
          reactivity.onCleanup(() => live.delete(id))
        })
      }
      const src = `const App = () => <div>{n() > 0 ? <p ref={watch}>${INNER}</p> : null}</div>`
      const app = mountApp(evalApp(compile(src, false), { n, x, watch }))
      const start = readers(x)
      expect(start).toBe(2)
      for (let i = 0; i < 1000; i++) n.set(i % 2 ? 1 : 0)
      expect(n.peek()).toBe(1)
      expect(made).toBeGreaterThan(400)
      expect(readers(x)).toBe(start)
      expect(live.size).toBe(1)
      app.dispose()
      expect(readers(x)).toBe(0)
      expect(live.size).toBe(0)
    })

    it('a ref of a plain element in a mounted arm: its effect and its cleanup live as long as the arm', () => {
      const n = signal(1)
      const x = signal(0)
      const log: string[] = []
      const watch = (el: Element | null) => {
        if (!el) return
        const tag = el.tagName
        reactivity.effect(() => {
          log.push(`${tag} saw ${x()}`)
        })
        reactivity.onCleanup(() => log.push(`${tag} closed`))
      }
      const src = 'const App = () => <div>{n() > 0 ? <b ref={watch}>on</b> : <i ref={watch}>off</i>}</div>'
      const app = mountApp(evalApp(compile(src, false), { n, x, watch }))
      const step = (write: () => void) => {
        log.length = 0
        write()

        return log.slice()
      }
      expect(log).toEqual(['B saw 0'])
      expect(step(() => n.set(2)), 'kept').toEqual([])
      expect(step(() => x.set(1)), 'still alive').toEqual(['B saw 1'])
      expect(step(() => n.set(0)), 'flipped: closed before the other arm opens').toEqual(['B closed', 'I saw 1'])
      expect(step(() => x.set(2))).toEqual(['I saw 2'])
      expect(step(() => app.dispose()), 'unmounted').toEqual(['I closed'])
      expect(step(() => x.set(3))).toEqual([])
    })

    it('a cleanup registered in an arm runs once per arm', () => {
      const n = signal(1)
      let opened = 0
      let closed = 0
      const watch = (el: Element | null) => {
        if (!el) return
        opened++
        reactivity.onCleanup(() => closed++)
      }
      const app = mountApp(evalApp(compile('const App = () => <div>{n() > 0 ? <b ref={watch}>on</b> : null}</div>', false), { n, watch }))
      for (const v of [2, 0, -1, 1, 3, 0, 1]) n.set(v)
      expect([opened, closed]).toEqual([3, 2])
      app.dispose()
      expect([opened, closed]).toEqual([3, 3])
    })

    it('an arm that throws while it is built: nothing it registered stays, and the old arm is whole again', () => {
      const n = signal(1)
      const x = signal(0)
      let seen = 0
      const boom = (): string => {
        reactivity.effect(() => {
          x()
          seen++
        })
        throw new Error('boom')
      }
      const src = `const App = () => <div>{n() > 0 ? <p>${INNER}</p> : <i title={boom()}>off</i>}</div>`
      const app = mountApp(evalApp(compile(src, false), { n, x, boom }))
      const error = console.error
      console.error = () => {}
      try {
        n.set(0)
        seen = 0
        n.set(1)
        x.set(1)
      } finally {
        console.error = error
      }
      expect(seen).toBe(0)
      expect(page(app.host)).toBe('<div><p><b>odd</b></p></div>')
      app.dispose()
      expect(_hasSubscribers(x)).toBe(false)
    })

    describe('what an arm registered ends on every path that ends its condition', () => {
      const boom = (): string => {
        throw new Error('boom')
      }
      const mounted = (markup: string, scope: Record<string, unknown>) =>
        quiet(() => mountApp(evalApp(compile(`const App = () => ${markup}`, false), { boom, ...scope })))

      it('a sibling binding of the template throws', () => {
        const [n, x] = [signal(1), signal(0)]
        mounted(`<div>{n() > 0 ? <p>${INNER}</p> : null}<i title={boom()}>i</i></div>`, { n, x })
        expect([readers(n), readers(x)]).toEqual([0, 0])
      })

      it('an arm throws after a condition with a condition inside', () => {
        const [n, x] = [signal(0), signal(0)]
        const app = mounted(
          `<div>{n() > 0 ? <p>{n() > -1 ? <em>${INNER}</em> : null}<i title={boom()}>i</i></p> : <u>off</u>}</div>`,
          { n, x },
        )
        for (const v of [1, 0, 2, 0, 3]) {
          quiet(() => n.set(v))
          expect([readers(n), readers(x)], `n = ${v}`).toEqual([1, 0])
        }
        app.dispose()
        expect([readers(n), readers(x)]).toEqual([0, 0])
      })

      it('rows of a list throw', () => {
        const [n, x, rows] = [signal(1), signal(0), signal([1])]
        const app = mounted(
          `<ul><For each={rows} by={(v) => v}>{(v) => <li>{n() > 0 ? <p>${INNER}</p> : null}<i title={v > 1 ? boom() : 'ok'}>i</i></li>}</For></ul>`,
          { n, x, rows },
        )
        for (let k = 2; k < 12; k++) quiet(() => rows.set([1, k]))
        expect([readers(n), readers(x)]).toEqual([1, 1])
        app.dispose()
        expect([readers(n), readers(x)]).toEqual([0, 0])
      })

      it('an element built by an accessor that does not show it', () => {
        const [n, x, y] = [signal(1), signal(0), signal(0)]
        const app = mounted(
          `<div>{() => { const el = <p>{n() > 0 ? <b>${INNER}</b> : null}</p>; return y() % 2 ? el : null }}</div>`,
          { n, x, y },
        )
        for (let k = 0; k < 20; k++) y.set(k)
        const early = readers(x)
        for (let k = 0; k < 200; k++) y.set(k)
        expect(readers(x)).toBe(early)
        app.dispose()
      })

      it('a ref in the new arm unmounts the page', () => {
        const [n, x] = [signal(1), signal(0)]
        let app: { dispose(): void } | undefined
        const leave = (el: Element | null) => {
          if (!el) return
          reactivity.effect(() => {
            x()
          })
          app?.dispose()
        }
        app = mounted('<div>{n() > 0 ? <b>a</b> : <i ref={leave}>b</i>}</div>', { n, leave })
        quiet(() => n.set(0))
        expect([readers(n), readers(x)]).toEqual([0, 0])
      })

      it('a cleanup of the old arm unmounts the page: it runs once', () => {
        const [n, x] = [signal(1), signal(0)]
        let app: { dispose(): void } | undefined
        let closed = 0
        const leave = (el: Element | null) => {
          if (!el) return
          reactivity.onCleanup(() => {
            closed++
            app?.dispose()
          })
        }
        const watch = (el: Element | null) => {
          if (!el) return
          reactivity.effect(() => {
            x()
          })
        }
        app = mounted('<div>{n() > 0 ? <b ref={leave}>a</b> : <i ref={watch}>b</i>}</div>', { n, leave, watch })
        quiet(() => n.set(0))
        expect(closed).toBe(1)
        expect([readers(n), readers(x)]).toEqual([0, 0])
      })

      // [where the page is unmounted in the middle of a flip, the two arms]
      const MIDDLE: [string, string, string][] = [
        ['a cleanup in the old arm', '<p ref={gone}><b ref={leaveLater}>a</b><Part id="old" /></p>', '<Part id="new" />'],
        ['a ref in the new arm, while it is built,', '<p ref={gone}><Part id="old" /></p>', '<b ref={leave}>b</b>'],
        ['a ref in the new arm, while it is mounted,', '<p ref={gone}><Part id="old" /></p>', '<p><b ref={leave}>b</b><Part id="new" /></p>'],
        ['onUnmount in the old arm', '<p ref={gone}><Part id="old" last /></p>', '<Part id="new" />'],
        ['onMount in the new arm', '<p ref={gone}><Part id="old" /></p>', '<Part id="new" first />'],
      ]
      for (const [where, a, b] of MIDDLE) {
        it(`${where} unmounts the page: every component is unmounted exactly once, nothing stays on the page`, () => {
          const [n, x] = [signal(1), signal(0)]
          const log: string[] = []
          let app: ReturnType<typeof mountApp> | undefined
          const leave = (el: Element | null) => {
            if (el) app?.dispose()
          }
          const leaveLater = (el: Element | null) => {
            if (el) reactivity.onCleanup(() => app?.dispose())
          }
          const gone = (el: Element | null) => {
            if (!el) log.push('ref(null)')
          }
          const Part = (props: { id: string; first?: boolean; last?: boolean }) => {
            log.push(`set up ${props.id}`)
            core.onMount(() => {
              log.push(`+${props.id}`)
              if (props.first) app?.dispose()
            })
            core.onUnmount(() => {
              log.push(`-${props.id}`)
              if (props.last) app?.dispose()
            })

            return core.h('q', null, () => String(x()))
          }
          app = mounted(`<div>{n() > 0 ? ${a} : ${b}}</div>`, { n, Part, leave, leaveLater, gone })
          quiet(() => n.set(0))
          expect(log.filter((l) => l === '-old')).toHaveLength(1)
          expect(log.filter((l) => l === 'ref(null)')).toHaveLength(1)
          // unmounted before the new arm is built: its component never starts
          if (where === 'a cleanup in the old arm') expect(log).not.toContain('set up new')
          expect(log.filter((l) => l === '-new')).toHaveLength(log.filter((l) => l === 'set up new').length)
          // gone before the arm was in the page: no `onMount`
          expect(log.filter((l) => l === '+new')).toHaveLength(where === 'onMount in the new arm' ? 1 : 0)
          expect([readers(n), readers(x)]).toEqual([0, 0])
          expect(app.host.querySelector('q')).toBe(null)
          quiet(() => n.set(1))
          expect(app.host.querySelector('q')).toBe(null)
        })
      }

      it('a failed build ends every level of the old arm: none of them reads what is gone', () => {
        const user = signal<{ admin: boolean; name: string } | null>({ admin: true, name: 'a' })
        const errors: string[] = []
        reactivity.setErrorHandler((err) => errors.push((err as Error).message))
        try {
          const read = (part: string) => `user().name.${part}`
          const app = mounted(
            `<div>{user() ? <p>{user().admin ? <em>{${read('length')} ? <b>on</b> : null}</em> : null}</p> : <i title={boom()}>x</i>}</div>`,
            { user },
          )
          quiet(() => user.set(null))
          expect(errors).toEqual(['boom'])
          app.dispose()
        } finally {
          reactivity.setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
        }
        expect(readers(user)).toBe(0)
      })
    })

    it('a nested arm lets go before the next arm is built, so a shared key stays registered', () => {
      const [n, x] = [signal(1), signal(0)]
      const log: string[] = []
      const registry = new Map<string, string>()
      const claim = (id: string) => (el: Element | null) => {
        if (!el) return
        registry.set('key', id)
        log.push(`open ${id}`)
        reactivity.onCleanup(() => {
          log.push(`close ${id}`)
          registry.delete('key')
        })
      }
      const src = 'const App = () => <div>{n() > 0 ? <p>{x() < 5 ? <b ref={a}>a</b> : null}</p> : <i ref={b}>b</i>}</div>'
      mountApp(evalApp(compile(src, false), { n, x, a: claim('A'), b: claim('B') }))
      n.set(0)
      expect(log).toEqual(['open A', 'close A', 'open B'])
      expect(registry.get('key')).toBe('B')
    })

    // A plain element runs its ref while the arm is BUILT; these run it while the
    // arm is mounted or adopted, outside the arm's window. The cleanup is the
    // arm's; an `effect()` made there is not ended by a flip yet (#5432).
    for (const mode of ['mount', 'hydrate'] as const) {
      for (const [label, arm] of [
        ['a plain element', '<b ref={w}>on</b>'],
        ['a keyed element', '<b key="k" ref={w}>on</b>'],
        ['a fragment', '<><b ref={w}>on</b><i>2</i></>'],
        ["a component's child", '<Box><b ref={w}>on</b></Box>'],
      ] as const) {
        const own = mode === 'mount' && label === 'a plain element'
        it(`${mode} · a ref in ${label}: the cleanup lives as long as the arm${own ? ', the effect too' : ''}`, async () => {
          const [n, x] = [signal(1), signal(0)]
          const log: string[] = []
          const w = (el: Element | null) => {
            if (!el) return
            reactivity.effect(() => {
              log.push(`saw ${x()}`)
            })
            reactivity.onCleanup(() => log.push('closed'))
          }
          const src = `const App = () => <div>{n() > 0 ? ${arm} : null}</div>`
          const scope = { n, x, w, Box }
          const client = compile(src, false)
          expect(client).toContain('_cond(')
          const App = evalApp(client, scope)
          const html = await server.renderToString(core.h(evalApp(compile(src, true), scope) as never, null) as never)
          log.length = 0
          const app = mode === 'mount' ? mountApp(App) : hydrateApp(App, html)
          const step = (write: () => void) => {
            log.length = 0
            write()

            return log.slice()
          }
          expect(log).toEqual(['saw 0'])
          expect(step(() => n.set(2)), 'kept').toEqual([])
          expect(step(() => x.set(1)), 'still alive').toEqual(['saw 1'])
          expect(step(() => n.set(0)), 'flipped').toEqual(['closed'])
          expect(step(() => x.set(2)), 'after the flip').toEqual(own ? [] : ['saw 2'])
          app.dispose()
          expect(readers(x), 'after unmount').toBe(0)
        })
      }
    }

    it('after a failed build, an arm that registered nothing is kept: its element stays the same one', () => {
      const [n, t] = [signal(1), signal('a')]
      const boom = (): string => {
        throw new Error('boom')
      }
      const src = 'const App = () => <div>{n() > 0 ? <input title={t()} /> : <i title={boom()}>off</i>}</div>'
      const app = mountApp(evalApp(compile(src, false), { n, t, boom }))
      const input = app.host.querySelector('input')
      quiet(() => n.set(0))
      n.set(2)
      t.set('b')
      expect(app.host.querySelector('input')).toBe(input)
      expect(input!.title).toBe('b')
    })

    it('random pages of nested conditions show the page of a fresh mount after every write', () => {
      let seed = 0
      const next = () => {
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
      const pick = <T,>(list: T[]): T => list[Math.floor(next() * list.length)] as T
      const TESTS = ['n() > 0', 'x() % 2', 'n() > x()', 'y()', 'y() && x()', '!y()', 'n() + x() > 2']
      const TEXTS = ['n()', 'x()', 'String(y())', "'t'", 'n() + x()']
      const markup = (depth: number): string => {
        const kind = depth === 0 ? 0 : Math.floor(next() * 7)
        const test = pick(TESTS)
        if (kind === 0) return `<i title={String(${pick(TEXTS)})}>{${pick(TEXTS)}}</i>`
        if (kind < 3) return `{${test} ? <p>${markup(depth - 1)}</p> : <u>${markup(depth - 1)}</u>}`
        if (kind < 5) return `{!!(${test}) && <em>${markup(depth - 1)}${markup(depth - 1)}</em>}`
        if (kind === 5) return `<Box>${markup(depth - 1)}</Box>`

        return `<Show when={() => ${test}}><b>${markup(depth - 1)}</b></Show>`
      }
      for (let k = 1; k <= 60; k++) {
        seed = k
        const [n, x, y] = [signal(1), signal(0), signal(true)]
        const writes = [() => n.set(2), () => n.set(0), () => n.set(1), () => x.update((v) => v + 1), () => y.update((v) => !v)]
        const src = `const App = () => <div>${markup(4)}</div>`
        const App = evalApp(compile(src, false), { n, x, y, Box })
        const app = mountApp(App)
        for (let step = 1; step <= 12; step++) {
          pick(writes)()
          const fresh = mountApp(App)
          expect(page(app.host), `seed ${k}, write ${step}: ${src}`).toBe(page(fresh.host))
          fresh.dispose()
        }
        app.dispose()
        expect([n, x, y].map(readers), `seed ${k}`).toEqual([0, 0, 0])
      }
    })
  })
}
