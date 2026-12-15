/**
 * Property: every conditional branch the compiler ACCEPTS for `_cond` is pure
 * to evaluate — building it inside a tracking frame records ZERO reads.
 *
 * `_cond` builds an arm once per flip, untracked, and keeps it while the test's
 * truthiness holds, so an arm that read a signal while it was built would go
 * stale (review of #5041: JSX inside an attribute value was evaluated eagerly
 * and never checked). Random branches mix reads into every position the emit
 * evaluates eagerly or defers — handlers, refs, keys, props, JSX in props, in
 * arrays and objects, children — through both backends; the `_cond` the
 * compiled code calls is replaced by a probe that builds each thunk arm inside
 * `_sampleReads`.
 *
 * The reads include the ones `isDynamic` cannot see (final review of #5041):
 * a `createStore` proxy property (`S.store.label`), an object getter that
 * reads a signal (`S.g.v`) and a constructor that reads one (`new S.Ctor()`),
 * so an eager-position rule that only asks "is this classified dynamic?" fails
 * here; the conservative rule (no member access, call or `new` in an eager
 * position) passes.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { createStore, signal } from '@pyreon/reactivity'
import { _sampleReads } from '@pyreon/reactivity/internal'
import { transformSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import * as dom from '../index'
import * as template from '../template'

type Backend = (source: string) => string

const backends: [string, Backend][] = [['JavaScript', (source) => transformJSX_JS(source, 'p.tsx').code]]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source) => native.transformJsx(source, 'p.tsx', false, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0

  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function branch(r: () => number, depth: number): string {
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)] as T
  // Components are where a JSX prop is evaluated as written (a DOM attribute
  // holding JSX is wrapped), so they are drawn most.
  const tag = pick(['i', 'Comp', 'Comp', 'S.Comp'])
  const nested = (): string => (depth < 2 ? branch(r, depth + 1) : '<u>u</u>')
  const attrs: string[] = []
  const n = Math.floor(r() * 3)
  for (let k = 0; k < n; k++) {
    attrs.push(
      pick([
        'onClick={S.mk(S.v())}',
        'onClick={() => S.v()}',
        'ref={S.mk(S.v())}',
        'key={S.v()}',
        'key="k"',
        'title={S.v()}',
        'title="t"',
        `icon={${nested()}}`,
        'icon={<i onClick={S.mk(S.v())}></i>}',
        'icon={<S.Comp onPick={S.mk(S.v())}></S.Comp>}',
        'icon={<i ref={S.mk(S.v())}></i>}',
        `items={[${nested()}]}`,
        `slot={{ a: ${nested()} }}`,
        `pick={S.flag ? ${nested()} : null}`,
        '{...S.attrs()}',
        'title={S.store.label}',
        'title={S.g.v}',
        'title={new S.Ctor().x}',
        'text={S.store.label}',
        'text={`${S.g.v}!`}',
        'title={local}',
        'title={`t${local}`}',
        'onClick={() => S.store.label}',
      ]),
    )
  }
  const kids: string[] = []
  const m = Math.floor(r() * 3)
  for (let k = 0; k < m; k++) {
    kids.push(
      pick(['text', '{S.v()}', nested(), `{[${nested()}]}`, `{() => ${nested()}}`, '{S.label}', '{S.store.label}', '{S.g.v}', '{local}']),
    )
  }

  return `<${tag} ${attrs.join(' ')}>${kids.join('')}</${tag}>`
}

function evaluate(code: string, S: Record<string, unknown>, cond: unknown, Comp: unknown): unknown {
  const body = transformSync(code.replace(/^import\s.*$/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const scope: Record<string, unknown> = {}
  for (const ns of [reactivity, core, template, dom] as Record<string, unknown>[]) {
    for (const [k, v] of Object.entries(ns)) if (IDENT.test(k)) scope[k] = v
  }
  scope._cond = cond
  scope.S = S
  scope.Comp = Comp

  return new Function(...Object.keys(scope), `${body}\nreturn App`)(...Object.values(scope))
}

const SEEDS = Math.max(1, Number((process.env as Record<string, string | undefined>).PYREON_FUZZ_SEEDS) || 300)

for (const [name, compile] of backends) {
  describe(`_cond arms the compiler accepts read nothing while built (${name})`, () => {
    it(`${SEEDS} generated branches`, () => {
      let accepted = 0
      const impure: string[] = []
      for (let seed = 1; seed <= SEEDS; seed++) {
        const r = rng(seed)
        const src = `const local = 'x'\nconst App = () => <div>{S.on() ? ${branch(r, 0)} : null}</div>`
        const out = compile(src)
        if (!out.includes('_cond(')) continue
        accepted++
        const v = signal(1)
        const S = {
          on: signal(true),
          v,
          store: createStore({ label: 'l' }),
          g: {
            get v() {
              return v()
            },
          },
          Ctor: class {
            x = v()
          },
          flag: true,
          label: 'l',
          mk: (x: unknown) => () => x,
          attrs: () => ({}),
          Comp: (p: { children?: unknown }) => core.h('em', null, p.children as never),
        }
        const Comp = S.Comp
        // The probe: build every thunk arm inside a collect frame.
        const probe = (_t: unknown, a: unknown, b: unknown): (() => void) => {
          for (const arm of [a, b]) {
            if (typeof arm !== 'function') continue
            const reads: reactivity.SubscriberHost[] = []
            const built = _sampleReads(arm as () => unknown, reads) as { cleanup?: (() => void) | null } | null
            built?.cleanup?.()
            if (reads.length > 0) impure.push(`seed=${seed} reads=${reads.length}\n  ${src}`)
          }

          return () => {}
        }
        const App = evaluate(out, S, probe, Comp) as () => { cleanup?: (() => void) | null }
        App().cleanup?.()
      }
      expect(impure, impure.slice(0, 3).join('\n')).toEqual([])
      // The generator must reach the accepted side, or the property is vacuous.
      expect(accepted).toBeGreaterThan(SEEDS / 10)
    })
  })
}
