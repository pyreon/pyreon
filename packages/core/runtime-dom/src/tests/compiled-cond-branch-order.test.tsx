/**
 * A compiled conditional's boundary subscribes to its test BEFORE any binding of
 * the branch it builds, on every path: a client mount, hydration (adoption and
 * a server/client mismatch), a flip back, and the direct signal tier. So on a
 * flip the boundary tears the branch down before the branch's own bindings see
 * the new value: `{user() ? <b>{user().name}</b> : <i>none</i>}` never reads
 * `null.name`, and a binding reading the test never runs with the value that
 * removes it.
 *
 * Main's `_mountSlot` accessor built the branch INSIDE its own run, after its
 * read of the test, so a client mount there ran the inner binding first and
 * threw (pinned below against main's recorded emit). An earlier head of #5041
 * adopted the hydrated branch before the boundary subscribed and threw after
 * hydration.
 *
 * Real source through each compiler backend; SSR through the compiled SSR emit.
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

function evalApp(out: string, S: Record<string, unknown>): () => unknown {
  const body = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const scope = { ...RUNTIME, S }

  return new Function(...Object.keys(scope), `${body}\nreturn App`)(...Object.values(scope)) as () => unknown
}

const strip = (html: string) => html.replace(/<!--[^>]*-->/g, '')
const disposers: (() => void)[] = []

afterEach(() => {
  for (const d of disposers.splice(0)) d()
  document.body.innerHTML = ''
})

async function mountOrHydrate(compile: Backend, src: string, S: Record<string, unknown>, mode: 'mount' | 'hydrate') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const client = compile(src, false)
  if (mode === 'hydrate') {
    host.innerHTML = await renderToString(core.h(evalApp(compile(src, true), S) as never, null) as never)
    disposers.push(dom.hydrateRoot(host, core.h(evalApp(client, S) as never, null)))
  } else disposers.push(dom.mount(core.h(evalApp(client, S) as never, null), host))

  return { host, out: client }
}

/** Runs `fn`, collecting a throw and anything reported through console.error. */
function errorsOf(fn: () => void): unknown[] {
  const errs: unknown[] = []
  const prev = console.error
  console.error = (...a: unknown[]) => {
    errs.push(a.map(String).join(' '))
  }
  try {
    fn()
  } catch (e) {
    errs.push(e)
  } finally {
    console.error = prev
  }

  return errs
}

// [label, source with ARM standing for the guarded branch, expected HTML when the test is null]
const SHAPES: [string, (arm: string) => string, string][] = [
  ['sole ternary', (arm) => `const App = () => <div>{S.user() ? ${arm} : <i>none</i>}</div>`, '<div><i>none</i></div>'],
  ['mid ternary', (arm) => `const App = () => <div><u>x</u>{S.user() ? ${arm} : <i>none</i>}<u>y</u></div>`, '<div><u>x</u><i>none</i><u>y</u></div>'],
  ['last ternary', (arm) => `const App = () => <div><u>x</u>{S.user() ? ${arm} : <i>none</i>}</div>`, '<div><u>x</u><i>none</i></div>'],
  ['sole &&', (arm) => `const App = () => <div>{S.user() && ${arm}}</div>`, '<div></div>'],
  ['mid &&', (arm) => `const App = () => <div><u>x</u>{S.user() && ${arm}}<u>y</u></div>`, '<div><u>x</u><u>y</u></div>'],
  ['last &&', (arm) => `const App = () => <div><u>x</u>{S.user() && ${arm}}</div>`, '<div><u>x</u></div>'],
  ['sole arrow', (arm) => `const App = () => <div>{() => (S.user() ? ${arm} : <i>none</i>)}</div>`, '<div><i>none</i></div>'],
  ['mid arrow', (arm) => `const App = () => <div><u>x</u>{() => (S.user() ? ${arm} : <i>none</i>)}<u>y</u></div>`, '<div><u>x</u><i>none</i><u>y</u></div>'],
]

for (const [name, compile] of backends) {
  describe(`a compiled conditional subscribes before its branch's bindings (${name})`, () => {
    for (const [label, shape, none] of SHAPES) {
      for (const mode of ['mount', 'hydrate'] as const) {
        it(`${label}, ${mode}: a guarded read in the branch never sees the value that removes it`, async () => {
          const user = signal<{ name: string } | null>({ name: 'a' })
          const { host, out } = await mountOrHydrate(compile, shape('<b>{S.user().name}</b>'), { user }, mode)
          expect(out).toContain('_cond(')
          expect(strip(host.innerHTML)).toContain('<b>a</b>')
          expect(errorsOf(() => user.set(null))).toEqual([])
          expect(strip(host.innerHTML)).toBe(none)
          // flip back and again: the rebuilt branch follows the same order
          expect(errorsOf(() => user.set({ name: 'b' }))).toEqual([])
          expect(strip(host.innerHTML)).toContain('<b>b</b>')
          expect(errorsOf(() => user.set(null))).toEqual([])
          expect(strip(host.innerHTML)).toBe(none)
        })

        it(`${label}, ${mode}: a binding reading the test never runs with the new value before teardown`, async () => {
          const user = signal<{ name: string } | null>({ name: 'a' })
          const seen: unknown[] = []
          const name = (u: { name: string } | null) => {
            seen.push(u)
            return u === null ? 'NULL' : u.name
          }
          const { host } = await mountOrHydrate(compile, shape('<b>{S.name(S.user())}</b>'), { user, name }, mode)
          const runs = seen.length
          user.set({ name: 'c' }) // same truthiness: the binding updates, the branch stays
          expect(strip(host.innerHTML)).toContain('<b>c</b>')
          expect(seen.length).toBe(runs + 1)
          user.set(null)
          expect(seen).not.toContain(null)
          expect(seen.length).toBe(runs + 1)
          expect(strip(host.innerHTML)).toBe(none)
        })
      }
    }

    it('hydration mismatch (server rendered the other branch), then flips: same order', async () => {
      const user = signal<{ name: string } | null>(null)
      const src = SHAPES[1]![1]('<b>{S.user().name}</b>')
      const host = document.createElement('div')
      document.body.appendChild(host)
      host.innerHTML = await renderToString(core.h(evalApp(compile(src, true), { user }) as never, null) as never)
      user.set({ name: 'a' })
      const warn = console.warn
      console.warn = () => {}
      try {
        disposers.push(dom.hydrateRoot(host, core.h(evalApp(compile(src, false), { user }) as never, null)))
      } finally {
        console.warn = warn
      }
      expect(strip(host.innerHTML)).toBe('<div><u>x</u><b>a</b><u>y</u></div>')
      expect(errorsOf(() => user.set(null))).toEqual([])
      expect(strip(host.innerHTML)).toBe('<div><u>x</u><i>none</i><u>y</u></div>')
    })

    it('the direct signal tier subscribes before its first run (static arms, hydrated, flips)', async () => {
      const on = signal(true)
      const { host, out } = await mountOrHydrate(compile, `const App = () => <div>{S.on() ? <b>A</b> : <i>B</i>}</div>`, { on }, 'hydrate')
      expect(out).toContain('_cond(S.on,')
      on.set(false)
      expect(strip(host.innerHTML)).toBe('<div><i>B</i></div>')
      on.set(true)
      expect(strip(host.innerHTML)).toBe('<div><b>A</b></div>')
    })
  })
}

// Main's emit for the sole ternary shape (3576a949ab's compiler, recorded):
// `_mountSlot`'s accessor builds the branch inside its own run, so the inner
// binding subscribes to `user` too, runs first on the flip, and throws. This
// pins what #5041 fixes on the CLIENT mount; `mountReactive` is unchanged.
const MAIN_EMIT = `const App = () => _tpl("<div><!></div>", (__root) => {
  const __p0 = __root.firstChild;
  const __d0 = _mountSlot(() => (S.user() ? _tpl("<b> </b>", (__root) => {
  const __t0 = __root.firstChild;
  const __d0 = bindPolymorphicText(() => (S.user().name), __t0, __root);
  return __d0
}) : _tpl("<i>none</i>", () => null)), __root, __p0, true);
  return __d0
})`

describe("main's _mountSlot emit of the same shape (the client-mount order this fixes)", () => {
  it('still runs the inner binding first on the flip; its error is dropped because the boundary removes it', () => {
    // The order is unchanged (the inner binding reads `null.name` before the
    // boundary runs), but the flush now goes on, the boundary removes the
    // binding in its teardown, and the error of a watcher its owner removed
    // in the same flush is not reported (see owner-removes-throwing-child).
    const user = signal<{ name: string } | null>({ name: 'a' })
    const host = document.createElement('div')
    document.body.appendChild(host)
    let reads = 0
    const S = { user: () => (reads++, user()) }
    disposers.push(dom.mount(core.h(evalApp(MAIN_EMIT, S) as never, null), host))
    reads = 0
    const errs = errorsOf(() => user.set(null))
    expect(errs).toEqual([])
    // The binding's read (which threw) and the boundary's read both happened.
    expect(reads).toBeGreaterThanOrEqual(2)
    expect(host.innerHTML.replace(/<!--[^>]*-->/g, '')).toBe('<div><i>none</i></div>')
  })
})
