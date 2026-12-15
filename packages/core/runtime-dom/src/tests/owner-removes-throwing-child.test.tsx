/**
 * A child binding that throws on the value its boundary is about to remove it
 * for is not an error.
 *
 * One write (`user.set(null)`, a logout) reaches both a boundary on
 * `user() !== null` and a binding inside it that reads `user()!.email`. The
 * flush order is unchanged: when the boundary's test reads a module-level
 * computed, the binding runs first and throws on the null. The flush goes on,
 * the boundary removes the binding in its teardown (`_ownerTeardown`), and the
 * error of a watcher its owner removed in the same flush is dropped. Before,
 * the write threw and left the stale `<p>` in the DOM.
 *
 * 28 cells: `<Show>` / compiled ternary (`_cond`) / compiled `&&` (`_cond`) ×
 * `when` (signal accessor, module computed read earlier) × child (direct read,
 * shared computed + direct read) × runtime `h()` (Show only), compiled client,
 * compiled SSR + hydrate. Every cell must neither throw nor report, end with
 * the `<p>` removed, and remount for the next user.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

const { signal, computed, setErrorHandler } = reactivity
const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = { bindPolymorphicText }

for (const ns of [reactivity, core, server, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k) && !(k in RUNTIME)) RUNTIME[k] = v
}

function compileApp(source: string, S: Record<string, unknown>, ssr: boolean): () => unknown {
  const out = transformJSX(source, 'm.tsx', ssr ? { ssr: true } : {}).code
  const body = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const scope = { ...RUNTIME, ...S, S }

  return new Function(...Object.keys(scope), `${body}\nreturn App`)(...Object.values(scope))
}

const forms: Record<string, (w: string, c: string) => string> = {
  Show: (w, c) => `const App = () => <div><Show when={${w}}><p>{${c}}</p></Show></div>`,
  ternary: (w, c) => `const App = () => <div>{${w}() ? <p>{${c}}</p> : null}</div>`,
  and: (w, c) => `const App = () => <div>{${w}() && <p>{${c}}</p>}</div>`,
}

const whens: Record<string, string> = {
  'signal accessor': '(() => S.user() !== null)',
  'module computed': 'S.isIn',
}

const childs: Record<string, string> = {
  direct: 'S.user().email',
  'shared + direct': "S.displayName() + ' ' + S.user().email",
}

type User = { name: string; email: string } | null

const errors: unknown[] = []

afterEach(() => {
  setErrorHandler(() => {})
  errors.length = 0
})

describe('a boundary removing a child that threw on the removed value: no error', () => {
  for (const path of ['h', 'compiled', 'hydrate'] as const) {
    for (const [fname, form] of Object.entries(forms)) {
      if (path === 'h' && fname !== 'Show') continue
      for (const [wname, w] of Object.entries(whens)) {
        for (const [cname, c] of Object.entries(childs)) {
          it(`${path} · ${fname} · when: ${wname} · child: ${cname}`, async () => {
            setErrorHandler((e) => errors.push(e))
            const user = signal<User>({ name: 'ann', email: 'a@x' })
            const isIn = computed(() => user() !== null)
            const displayName = computed(() => user()?.name ?? '')
            // Read first by something else (a header, a guard): linked before the boundary.
            if (cname !== 'direct') displayName()
            if (wname === 'module computed') isIn()
            const S = { user, isIn, displayName }
            const host = document.createElement('div')
            document.body.appendChild(host)
            let dispose: () => void
            if (path === 'h') {
              const whenV = wname === 'module computed' ? isIn : () => user() !== null
              const child =
                cname === 'direct'
                  ? () => (user() as NonNullable<User>).email
                  : () => `${displayName()} ${(user() as NonNullable<User>).email}`
              dispose = dom.mount(
                core.h('div', null, core.h(core.Show, { when: whenV }, core.h('p', null, child))),
                host,
              )
            } else {
              const src = form(w, c)
              const App = compileApp(src, S, false)
              if (path === 'compiled') dispose = dom.mount(core.h(App as never, null), host)
              else {
                host.innerHTML = await server.renderToString(
                  core.h(compileApp(src, S, true) as never, null),
                )
                dispose = dom.hydrateRoot(host, core.h(App as never, null))
              }
            }
            expect(host.textContent).toContain('a@x')
            expect(() => user.set(null)).not.toThrow()
            expect(host.innerHTML.replace(/<!--[^>]*-->/g, '')).toBe('<div></div>')
            expect(errors).toEqual([])
            user.set({ name: 'bob', email: 'b@x' })
            expect(host.textContent).toContain('b@x')
            dispose()
            host.remove()
          })
        }
      }
    }
  }

  it('a compiled direct binding that evaluates code on the value (`n().toFixed(2)`)', () => {
    setErrorHandler((e) => errors.push(e))
    const n = signal<number | null>(1.5)
    const App = compileApp(
      'const App = () => <div><Show when={() => S.n() !== null}><p>{S.n().toFixed(2)}</p></Show></div>',
      { n },
      false,
    )
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = dom.mount(core.h(App as never, null), host)
    expect(host.textContent).toBe('1.50')
    expect(() => n.set(null)).not.toThrow()
    expect(host.innerHTML.replace(/<!--[^>]*-->/g, '')).toBe('<div></div>')
    expect(errors).toEqual([])
    n.set(2)
    expect(host.textContent).toBe('2.00')
    dispose()
    host.remove()
  })
})
