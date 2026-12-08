/**
 * A generated ORACLE for the compiled conditional boundary (`_cond`): every
 * combination of
 *   {client mount, hydrate (server rendered the same arm), hydrate mismatch
 *    (server rendered the other arm)}
 *   × {sole, mid, last slot} × {ternary, `&&`, arrow form}
 *   × {static arm (direct and effect tier), element arm with bindings,
 *      component arm, element arm whose binding reads the test with a guard}
 *   × {no write, the test written from a ref, a component's setup, its
 *      onMount, a binding's run, written twice (flip and flip back)}
 *   × {JS, Rust backend}
 * through the real transform. User code in the arm writes the test while the
 * arm is being mounted or adopted — the re-entrancy that broke hydration once
 * the client path was fixed, and the client path before that. After settling:
 *   (a) the DOM has the node structure of a fresh client mount of the final
 *       state (elements, attributes and text nodes, empty ones included);
 *   (b) it still does after three more flips;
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
function control(on0: boolean, write: Write) {
  const on = signal(on0)
  const n = signal(1)
  const t = signal('t')
  const ctl = { on, n, t, armed: false, fired: false }
  const fire = (): void => {
    if (!ctl.armed || ctl.fired || write === 'none') return
    ctl.fired = true
    on.set(false)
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

  return { ctl, scope: { S: { on, n, t }, fireRef, fireBind, W, guard } }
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
]

const FORMS: [string, (test: string, arm: string) => string][] = [
  ['ternary', (test, arm) => `{${test} ? ${arm} : <i>B</i>}`],
  ['&&', (test, arm) => `{${test} && ${arm}}`],
  ['arrow', (test, arm) => `{() => (${test} ? ${arm} : <i>B</i>)}`],
]

// [label, arm source, test source, writes that can be attached to it]
const ARMS: [string, string, string, Write[]][] = [
  ['static arm, direct tier', '<b>A</b>', 'S.on()', ['none']],
  ['static arm, effect tier', '<b>A</b>', '!!S.on()', ['none']],
  ['element arm', '<b ref={fireRef} title={S.t()}>{S.n()}</b>', 'S.on()', ['none', 'ref', 'twice']],
  ['element arm, binding writes', '<b title={S.t()}>{fireBind(S.n())}</b>', 'S.on()', ['bind']],
  ['component arm', '<W n={S.n()}/>', 'S.on()', ['none', 'setup', 'onMount', 'ref', 'bind', 'twice']],
  ['element arm, guarded read of the test', '<b ref={fireRef}>{guard(S.on())}</b>', 'S.on()', ['none', 'ref']],
]

const MODES = ['mount', 'hydrate', 'hydrate-mismatch'] as const

let cases = 0

for (const [bname, compile] of backends) {
  describe(`_cond oracle (${bname})`, () => {
    for (const mode of MODES) {
      for (const [slot, wrapSlot] of SLOTS) {
        for (const [form, wrapForm] of FORMS) {
          for (const [armLabel, arm, test, writes] of ARMS) {
            for (const write of writes) {
              // `ref` on the element arm is always present; only "fires" differs.
              const src = `const App = () => ${wrapSlot(wrapForm(test, arm))}`
              cases++
              it(`${mode} · ${slot} · ${form} · ${armLabel} · write: ${write}`, async () => {
                const client = compile(src, false)
                expect(client).toContain('_cond(')
                const { ctl, scope } = control(true, write)
                const host = document.createElement('div')
                document.body.appendChild(host)
                const errs: unknown[] = []
                let dispose: () => void = () => {}
                if (mode === 'mount') {
                  ctl.armed = true
                  errs.push(...errorsOf(() => (dispose = dom.mount(core.h(evalApp(client, scope) as never, null), host))))
                } else {
                  ctl.on.set(mode === 'hydrate')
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
                const final = write === 'none' || write === 'twice'
                expect(ctl.on()).toBe(final)
                const o = control(final, 'none')
                const oHost = document.createElement('div')
                document.body.appendChild(oHost)
                const oDispose = dom.mount(core.h(evalApp(client, o.scope) as never, null), oHost)
                // (a)
                expect(shape(host)).toBe(shape(oHost))
                // (b)
                for (let i = 0; i < 3; i++) {
                  const v = !ctl.on()
                  errs.push(...errorsOf(() => ctl.on.set(v)))
                  o.ctl.on.set(v)
                  expect(shape(host), `after flip ${i + 1}`).toBe(shape(oHost))
                }
                errs.push(...errorsOf(() => ctl.n.set(2)))
                o.ctl.n.set(2)
                expect(shape(host)).toBe(shape(oHost))
                // (c)
                errs.push(...errorsOf(() => dispose()))
                oDispose()
                expect(host.querySelector('b, i, em'), host.innerHTML).toBeNull()
                for (const s of [ctl.on, ctl.n, ctl.t]) expect(_hasSubscribers(s as never)).toBe(false)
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
  // 3 modes × 3 slots × 3 forms × 14 arm/write pairs, per backend
  expect(cases).toBe(backends.length * 3 * 3 * 3 * 14)
})
