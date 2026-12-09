/**
 * A generated ORACLE for the compiled conditional boundary (`_cond`): every
 * combination of
 *   {client mount, hydrate (server rendered the same arm), hydrate mismatch
 *    (server rendered the other arm)}
 *   × {sole, mid, last slot, mid slot followed by a sibling slot}
 *   × {ternary, arrow form, `&&` with each falsy value: false, 0, '', NaN, null}
 *   × {static arm (direct and effect tier), element arm with bindings,
 *      component arm, element arm whose binding reads the test with a guard,
 *      element arm holding a nested conditional}
 *   × {no write, the test written from a ref, a component's setup, its
 *      onMount, a binding's run, written twice (flip and flip back)}
 *   × {JS, Rust backend}
 * through the real transform. User code in the arm writes the test while the
 * arm is being mounted or adopted — the re-entrancy that broke hydration once
 * the client path was fixed, and the client path before that. After settling:
 *   (a) the DOM has the node structure of a fresh client mount of the final
 *       state (elements, attributes and text nodes, empty ones included);
 *   (b) it still does after three more flips and after updates to a binding,
 *       the nested conditional and the sibling slot;
 *   (a') CORRECTNESS where main is known correct (client mount, no write): the
 *       DOM also equals main's `_mountSlot` form of the same emit, throughout;
 *   (c) after dispose no node of the slot is left and no signal has a
 *       subscriber;
 *   (d) nothing throws or reports an error.
 * Inapplicable combinations are skipped (a static arm runs no user code; an
 * element has no setup or onMount).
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
import { describe, expect, it } from 'vitest'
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

type Write = 'none' | 'ref' | 'setup' | 'onMount' | 'bind' | 'twice'

/** One app instance's signals and its one-shot writer. */
function control(on0: unknown, write: Write, falsy: unknown = false) {
  const on = signal<unknown>(on0)
  const n = signal(1)
  const t = signal('t')
  const m = signal(true)
  const ctl = { on, n, t, m, armed: false, fired: false }
  const fire = (): void => {
    if (!ctl.armed || ctl.fired || write === 'none') return
    ctl.fired = true
    on.set(falsy)
    if (write === 'twice') on.set(true)
  }
  const fireRef = (): void => fire()
  const fireBind = (x: unknown): unknown => {
    fire()
    return x
  }
  // `twice` is driven from the component's setup.
  const mode = write === 'twice' ? 'setup' : write
  const W = (p: { n: number }) => {
    if (mode === 'setup') fire()
    if (mode === 'onMount') core.onMount(() => fire())
    const props = (mode === 'ref' ? { ref: fireRef } : null) as never

    return core.h('em', props, (() => (mode === 'bind' ? fireBind(p.n) : p.n)) as never)
  }

  // A binding that reads the TEST with a guard (`user() ? user().name : …`):
  // it must never run with the value that removes its arm.
  const guard = (v: unknown): string => {
    if (!v) throw new Error('guarded read ran with the value that removes its arm')
    return 'A'
  }

  return { ctl, scope: { S: { on, n, t, m }, fireRef, fireBind, W, guard } }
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

/**
 * MAIN'S semantics for the same emit: each `_cond` call is replaced by the
 * `_mountSlot(() => (test ? A : B))` accessor main compiled the conditional to
 * — the arm is built inside the accessor's run, the static arm is
 * `_tpl(html, () => null)`, the `&&` false side is the raw value. The
 * correctness oracle for the subset where main is known correct.
 */
function mainForm(...args: [() => unknown, unknown, unknown, Node, Node, (0 | 1)?, object?]) {
  const [test, a, b, parent, ph, sole, recv] = args
  const arm = (x: unknown, v: unknown): unknown =>
    typeof x === 'string' ? dom._tpl(x, () => null) : x === 0 ? v : typeof x === 'function' ? (x as () => unknown)() : x

  return dom._mountSlot(
    (() => {
      const v = test.call(recv)
      return v ? arm(a, v) : arm(b, v)
    }) as never,
    parent,
    ph,
    sole ? true : undefined,
  )
}

/** Node structure without comments (anchors and SSR markers differ by path). */
function shape(n: Node): string {
  const out: string[] = []
  for (const c of Array.from(n.childNodes)) {
    if (c.nodeType === 3) out.push(`t:${JSON.stringify(c.textContent)}`)
    else if (c.nodeType === 1) {
      const el = c as Element
      const attrs = Array.from(el.attributes)
        .map((a) => `${a.name}=${a.value}`)
        .sort()
        .join(' ')
      out.push(`${el.tagName.toLowerCase()}(${attrs})[${shape(el)}]`)
    }
  }

  return out.join(',')
}

function errorsOf(fn: () => void): unknown[] {
  const errs: unknown[] = []
  const pe = console.error
  console.error = (...a: unknown[]) => {
    errs.push(a.map(String).join(' '))
  }
  try {
    fn()
  } catch (e) {
    errs.push(e)
  } finally {
    console.error = pe
  }

  return errs
}

const SLOTS: [string, (x: string) => string][] = [
  ['sole', (x) => `<div>${x}</div>`],
  ['mid', (x) => `<div><u>x</u>${x}<u>y</u></div>`],
  ['last', (x) => `<div><u>x</u>${x}</div>`],
  // a sibling slot AFTER the written one: its nodes are compared too
  ['mid + sibling slot', (x) => `<div><u>x</u>${x}{S.t() ? <q>sib</q> : <s>none</s>}<u>y</u></div>`],
]

// [label, wrap, the falsy value the writer (and a mismatched server) uses]
const FORMS: [string, (test: string, arm: string) => string, unknown][] = [
  ['ternary', (test, arm) => `{${test} ? ${arm} : <i>B</i>}`, false],
  ['arrow', (test, arm) => `{() => (${test} ? ${arm} : <i>B</i>)}`, false],
  // `&&` renders its falsy value: a falsy NUMBER as text, the others nothing
  ...([false, 0, '', Number.NaN, null] as unknown[]).map(
    (f): [string, (test: string, arm: string) => string, unknown] => [`&& (falsy ${String(f) || "''"})`, (test, arm) => `{${test} && ${arm}}`, f],
  ),
]

// [label, arm source, test source, writes that can be attached to it]
const ARMS: [string, string, string, Write[]][] = [
  ['static arm, direct tier', '<b>A</b>', 'S.on()', ['none']],
  ['static arm, effect tier', '<b>A</b>', '!!S.on()', ['none']],
  ['element arm', '<b ref={fireRef} title={S.t()}>{S.n()}</b>', 'S.on()', ['none', 'ref', 'twice']],
  ['element arm, binding writes', '<b title={S.t()}>{fireBind(S.n())}</b>', 'S.on()', ['bind']],
  ['component arm', '<W n={S.n()}/>', 'S.on()', ['none', 'setup', 'onMount', 'ref', 'bind', 'twice']],
  ['element arm, guarded read of the test', '<b ref={fireRef}>{guard(S.on())}</b>', 'S.on()', ['none', 'ref']],
  ['element arm holding a nested _cond', '<b ref={fireRef}>{S.m() ? <i>m</i> : <s>n</s>}</b>', 'S.on()', ['none', 'ref']],
]

const MODES = ['mount', 'hydrate', 'hydrate-mismatch'] as const

let cases = 0

for (const [bname, compile] of backends) {
  describe(`_cond oracle (${bname})`, () => {
    for (const mode of MODES) {
      for (const [slot, wrapSlot] of SLOTS) {
        for (const [form, wrapForm, falsy] of FORMS) {
          for (const [armLabel, arm, test, writes] of ARMS) {
            for (const write of writes) {
              // `ref` on the element arm is always present; only "fires" differs.
              const src = `const App = () => ${wrapSlot(wrapForm(test, arm))}`
              cases++
              it(`${mode} · ${slot} · ${form} · ${armLabel} · write: ${write}`, async () => {
                const client = compile(src, false)
                expect(client).toContain('_cond(')
                const { ctl, scope } = control(true, write, falsy)
                const host = document.createElement('div')
                document.body.appendChild(host)
                const errs: unknown[] = []
                let dispose: () => void = () => {}
                if (mode === 'mount') {
                  ctl.armed = true
                  errs.push(...errorsOf(() => (dispose = dom.mount(core.h(evalApp(client, scope) as never, null), host))))
                } else {
                  ctl.on.set(mode === 'hydrate' ? true : falsy)
                  host.innerHTML = await renderToString(core.h(evalApp(compile(src, true), scope) as never, null) as never)
                  ctl.on.set(true)
                  ctl.armed = true
                  const pw = console.warn
                  console.warn = () => {}
                  try {
                    errs.push(...errorsOf(() => (dispose = dom.hydrateRoot(host, core.h(evalApp(client, scope) as never, null)))))
                  } finally {
                    console.warn = pw
                  }
                }
                // The oracle: a fresh client mount of the final state, no writer.
                const final = write === 'none' || write === 'twice' ? true : falsy
                expect(ctl.on()).toBe(final)
                const o = control(final, 'none')
                const oHost = document.createElement('div')
                document.body.appendChild(oHost)
                const oDispose = dom.mount(core.h(evalApp(client, o.scope) as never, null), oHost)
                // (a)
                expect(shape(host)).toBe(shape(oHost))
                // CORRECTNESS: where main is known correct (a client mount, no
                // re-entrant write, no binding that reads the test — main runs
                // that binding before its accessor and throws on the guarded
                // read, the bug this PR fixes) the result equals main's
                // `_mountSlot` form.
                let main: { ctl: ReturnType<typeof control>['ctl']; host: HTMLElement; dispose: () => void } | null = null
                if (mode === 'mount' && write === 'none' && !armLabel.includes('guarded')) {
                  const mc = control(true, 'none')
                  const mHost = document.createElement('div')
                  document.body.appendChild(mHost)
                  const mDispose = dom.mount(core.h(evalApp(client, { ...mc.scope, _cond: mainForm }) as never, null), mHost)
                  expect(shape(host), 'vs main').toBe(shape(mHost))
                  main = { ctl: mc.ctl, host: mHost, dispose: mDispose }
                }
                // (b)
                for (let i = 0; i < 3; i++) {
                  const v = !ctl.on()
                  errs.push(...errorsOf(() => ctl.on.set(v)))
                  o.ctl.on.set(v)
                  main?.ctl.on.set(v)
                  expect(shape(host), `after flip ${i + 1}`).toBe(shape(oHost))
                  if (main) expect(shape(host), `after flip ${i + 1}, vs main`).toBe(shape(main.host))
                }
                for (const step of [() => ctl.n.set(2), () => ctl.m.set(false), () => ctl.t.set(''), () => ctl.on.set(true)]) {
                  errs.push(...errorsOf(step))
                }
                o.ctl.n.set(2)
                o.ctl.m.set(false)
                o.ctl.t.set('')
                o.ctl.on.set(true)
                expect(shape(host), 'after binding, nested and sibling updates').toBe(shape(oHost))
                if (main) {
                  main.ctl.n.set(2)
                  main.ctl.m.set(false)
                  main.ctl.t.set('')
                  main.ctl.on.set(true)
                  expect(shape(host), 'after updates, vs main').toBe(shape(main.host))
                  main.dispose()
                  main.host.remove()
                }
                // (c)
                errs.push(...errorsOf(() => dispose()))
                oDispose()
                expect(host.querySelector('b, i, em, q, s'), host.innerHTML).toBeNull()
                for (const s of [ctl.on, ctl.n, ctl.t, ctl.m]) expect(_hasSubscribers(s as never)).toBe(false)
                // (d)
                expect(errs).toEqual([])
                host.remove()
                oHost.remove()
              })
            }
          }
        }
      }
    }
  })
}

it('the oracle covers the whole matrix', () => {
  // 3 modes × 4 slots × 7 form/falsy pairs × 16 arm/write pairs, per backend
  expect(cases).toBe(backends.length * 3 * 4 * 7 * 16)
})
