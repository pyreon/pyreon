/**
 * SSR ↔ hydration parity fuzz — COMPILED path.
 *
 * `hydration-parity-fuzz.test.tsx` builds every seeded tree with `h()`, so it
 * covers the runtime hydration path only. Three shipped duplication bugs
 * (#3299's trailing text, the mid-slot family in #3307/#3310) lived on the
 * COMPILED path — `_tpl` adoption, mid-slot collapse, parking — which that gate
 * structurally cannot reach; its own record names a compiled-path gate as owed.
 * This is it.
 *
 * Same grammar, same seeds, same five oracles. The one difference is instance
 * A: its component is the seed's spec rendered as JSX SOURCE (`toSource`),
 * compiled through the REAL `transformJSX` (client emit) with the residual JSX
 * lowered exactly as the adoption specs do, and hydrated over the h()-form SSR
 * of the same spec — faithful, because the compile-to-string SSR emit is
 * fuzz-locked byte-identical to `h()`. Instances B and C are compiled too, so
 * O2/O3/O5 compare compiled-vs-compiled: a compiled shape that renders
 * differently from `h()` on a CLIENT mount is the other gate's job.
 *
 * Retention is reported per run (SSR element+text nodes surviving hydration
 * with identity) and asserted as a RATCHET floor: it can only rise. A shape that
 * legitimately rebuilds today lowers the average, not the verdict; a shape that
 * REGRESSES from adopt to rebuild moves the floor and fails.
 */
import { _dispose2, _dispose3, _dispose4, _disposeN } from '../dispose-helpers'
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import { _child, _fuse, _rp, _rpd, _wrapSpread, For, Fragment, h, Show } from '@pyreon/core'
import { _bind, signal, renderEffect } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import {
  _applyProps,
  _bindDirect,
  _bindText,
  _bindProp,
  _mountChild,
  trackSelectOptions,
  _setValue,
  _mountSlot,
  _cond,
  _setAttr,
  _setChild,
  _setChildAt,
  _setClass,
  _setHtml,
  _setStyle,
  _setStyleOnce,
  _textSlot,
  _tpl,
  disableHydrationWarnings,
  hydrateRoot,
  mount,
  onHydrationMismatch,
  trackVisitorChanges,
} from '../index'
import { bindPolymorphicText } from '../mount'
import { cmp, flip, genSpec, makeSignals, mulberry32, toSource, type SigInst, type SigSpec, type Spec } from './_hydration-fuzz-grammar'

const RUNTIME_DEPS = {
  _$trackVisitorChanges: trackVisitorChanges,
  _tpl, _dispose2, _dispose3, _dispose4, _disposeN,
  _bind,
  renderEffect,
  _bindText,
  _bindProp,
  _bindDirect,
  _applyProps,
  _setStyle,
  _setStyleOnce,
  _setAttr,
  _setClass,
  _mountSlot,
  _cond,
  _textSlot,
  _setChild,
  _setChildAt,
  _mountChild,
  _$trackSelectOptions: trackSelectOptions,
  _setValue,
  _setHtml,
  bindPolymorphicText,
  h,
  Fragment,
  For,
  Show,
  _fuse,
  _rp,
  _rpd,
  _child,
  _wrapSpread,
  signal,
}

const DEP_NAMES = Object.keys(RUNTIME_DEPS)
const DEP_VALUES = Object.values(RUNTIME_DEPS)

const lowerResidualJsx = (code: string) =>
  transformSync(code, { loader: 'jsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' }).code

/**
 * Compile ONCE per seed into a function of the signal array `S`. The SERVER arm
 * compiles the SAME source through the SSR emit — that is what production
 * renders, and it differs from the h() form in a way that matters here: the
 * compiler wraps a component's `{props.children}` in an accessor, so the SSR
 * emit brackets that slot with its own `$` range. Rendering the h() form
 * instead left that range out, and the compiled client then consumed the
 * child `<Show>`'s markers as its slot's range — a duplicated `<For>` that was
 * a harness artifact, not a runtime bug (found and confirmed at seed 167).
 */
type Backend = (source: string, ssr: boolean) => string

const BACKENDS: [string, Backend][] = [
  ['JavaScript', (source, ssr) => transformJSX_JS(source, 'fuzz.tsx', (ssr ? { ssr: true } : {}) as never).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  BACKENDS.push(['Rust', (source, ssr) => native.transformJsx(source, 'fuzz.tsx', ssr, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

/** The backend the running sweep compiles with (both are swept). */
let backend: Backend = BACKENDS[0]![1]

/** Node STRUCTURE (element / text, text data), comments excluded: two DOMs
 *  with the same HTML can differ by an empty text node (#5041 review). */
function nodeShape(el: Node): string {
  let out = ''
  for (let n = el.firstChild; n !== null; n = n.nextSibling) {
    if (n.nodeType === 8) continue
    out += n.nodeType === 3 ? `t${JSON.stringify((n as Text).data)}` : `<${(n as Element).localName}>${nodeShape(n)}</>`
  }

  return out
}

/**
 * The node-structure oracle applies to trees whose only slots are `_cond`:
 * a `_mountSlot` slot still differs between a hydrated and a client mount by
 * an empty text node in some shapes (pre-existing, tracked separately), so a
 * tree holding one is compared by HTML only and counted.
 */
let shapeScoped = true
let preexistingShapeDiffs = 0

function sameShape(a: Node, b: Node): boolean {
  if (nodeShape(a) === nodeShape(b)) return true
  if (!shapeScoped) preexistingShapeDiffs++
  return !shapeScoped
}

function compileSpec(spec: Spec, ssr = false): (S: SigInst[]) => () => unknown {
  const code = backend(toSource(spec), ssr)
  if (!ssr) shapeScoped = !code.includes('_mountSlot(')
  const body = lowerResidualJsx(code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, ''))
  const fn = new Function(...DEP_NAMES, 'S', `${body}\nreturn App`)

  return (S) => fn(...DEP_VALUES, S) as () => unknown
}

/** Every string signal to another non-empty string: no truthiness changes. */
function sameTruthiness(specs: SigSpec[], S: SigInst[]): void {
  for (let i = 0; i < specs.length; i++) if (specs[i]!.kind === 'string') S[i]!.set('same' + i)
}

/** Every signal back to its initial value. */
function flipBack(specs: SigSpec[], S: SigInst[]): void {
  for (let i = 0; i < specs.length; i++) S[i]!.set(specs[i]!.initial as never)
}

function snapshot(host: HTMLElement): Node[] {
  const out: Node[] = []
  const walk = document.createTreeWalker(host, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n)

  return out
}

describe('SSR ↔ hydration parity fuzz — COMPILED path', () => {
  const ENV = process.env as Record<string, string | undefined>
  const SEEDS = Math.max(1, Number(ENV.PYREON_FUZZ_SEEDS) || 300)
  // Stop after this many failures (diagnosis runs raise it to see the distribution).
  const MAXFAIL = Math.max(1, Number(ENV.PYREON_FUZZ_MAXFAIL) || 5)
  const TIMEOUT_MS = Math.max(60_000, SEEDS * 200) // a real compile per seed
  // Retention RATCHET — the measured floor on the run that set it. Raise it
  // when adoption improves; never lower it to absorb a regression.
  // Set at 300 seeds: 74.6% (1896/2543 SSR nodes kept, 78 root swaps). The
  // swaps are NOT `<For>` shapes (a component child lowers the root to h(),
  // which `hydrateElement` adopts): dumping them (`PYREON_FUZZ_DUMP_SWAPS=1`)
  // shows STATIC LITERAL EXPRESSION CHILDREN — `{"t"}`, `{54}`, `{null}` —
  // which the compiler emits as a `<!>` placeholder + `_setChildAt(...)` while
  // plain JSX text bakes into the template; the server emits plain text either
  // way, so the mid-slot verifier finds no `$` range and bails. Baking literal
  // expression children into the template HTML is the next adoption lever
  // (a compiler change, both backends). `<textarea value>` under the h() path
  // is the other, smaller class.
  // Raised to 0.98 when literal expression children started baking (#3318):
  // 98.8% (2513/2543), zero root swaps at 300 seeds.
  const RETENTION_FLOOR = 0.98

  for (const [backendName, compileWith] of BACKENDS) {
  it(`${SEEDS} seeded trees hold all five oracles on the compiled path (${backendName})`, { timeout: TIMEOUT_MS }, async () => {
    backend = compileWith
    preexistingShapeDiffs = 0
    disableHydrationWarnings()
    const failures: string[] = []
    let ssrNodes = 0
    let kept = 0
    let rootSwaps = 0
    const swapDump: string[] = []
    // Diagnosis aid: PYREON_FUZZ_ONLY=112,167 runs just those seeds with full output.
    const ONLY = ENV.PYREON_FUZZ_ONLY ? new Set(ENV.PYREON_FUZZ_ONLY.split(',').map(Number)) : null
    const CUT = ONLY ? 2000 : 160
    for (let seed = 1; seed <= SEEDS; seed++) {
      if (ONLY && !ONLY.has(seed)) continue
      const r = mulberry32(seed)
      const sigSpecs: SigSpec[] = []
      const spec: Spec = { k: 'el', tag: 'main', attrs: [], children: [genSpec(r, 0, sigSpecs), genSpec(r, 0, sigSpecs)] }
      let make: (S: SigInst[]) => () => unknown
      try {
        make = compileSpec(spec)
      } catch (e) {
        failures.push(`seed=${seed} COMPILE: ${(e as Error).message.split('\n')[0]}`)
        if (failures.length >= 5) break
        continue
      }

      const SA = makeSignals(sigSpecs)
      const html = await renderToString(h(compileSpec(spec, true)(SA) as never, null) as never)
      const cA = document.createElement('div')
      document.body.appendChild(cA)
      cA.innerHTML = html
      const before = snapshot(cA)
      const rootBefore = cA.firstElementChild
      const mismatches: string[] = []
      const off = onHydrationMismatch((ctx) => mismatches.push(`${ctx.type}@${ctx.path}`))
      let cleanupA: () => void
      try {
        cleanupA = hydrateRoot(cA, h(make(SA) as never, null))
      } catch (e) {
        off()
        failures.push(`seed=${seed} MOUNT-A: ${(e as Error).message.split('\n')[0]}\n  src: ${toSource(spec).split('\n')[1]?.slice(0, 220)}`)
        cA.remove()
        if (failures.length >= MAXFAIL) break
        continue
      }
      off()
      const after = new Set(snapshot(cA))
      ssrNodes += before.length
      kept += before.filter((n) => after.has(n)).length

      const SB = makeSignals(sigSpecs)
      const cB = document.createElement('div')
      document.body.appendChild(cB)
      let cleanupB: () => void
      try {
        cleanupB = mount(h(make(SB) as never, null), cB)
      } catch (e) {
        failures.push(`seed=${seed} MOUNT-B: ${(e as Error).message.split('\n')[0]}\n  src: ${toSource(spec).split('\n')[1]?.slice(0, 220)}`)
        cleanupA()
        cA.remove()
        cB.remove()
        if (failures.length >= MAXFAIL) break
        continue
      }
      // A thrown render inside a boundary surfaces as the dev error box rather
      // than an exception — treat that as a mount failure too, with its message.
      const errBox = cB.querySelector('pre')
      if (errBox && /border: 2px solid #e53e3e/.test(errBox.getAttribute('style') ?? '')) {
        failures.push(`seed=${seed} RENDER-B: ${((errBox.textContent ?? '').split('\n')[0] ?? '').slice(0, 200)}\n  src: ${toSource(spec).split('\n')[1]?.slice(0, 220)}`)
        cleanupA(); cleanupB(); cA.remove(); cB.remove()
        if (failures.length >= MAXFAIL) break
        continue
      }

      if (mismatches.length > 0) failures.push(`seed=${seed} O1: ${mismatches[0]}`)
      // O4 (root identity) is NOT a hard oracle on the compiled path: a root
      // template whose adoption bails takes the documented swap fallback, which
      // is correct DOM with lost identity — the retention ratchet measures it.
      if (cA.firstElementChild !== rootBefore) {
        rootSwaps++
        if (ENV.PYREON_FUZZ_DUMP_SWAPS) swapDump.push(`seed=${seed} ${toSource(spec).split('\n')[1]?.slice(0, 260)}`)
      }
      if (cmp(cA.innerHTML) !== cmp(cB.innerHTML) || !sameShape(cA, cB)) {
        failures.push(`seed=${seed} O2 divergence\n  A: ${cmp(cA.innerHTML).slice(0, CUT)}\n  B: ${cmp(cB.innerHTML).slice(0, CUT)}\n  src: ${toSource(spec).split('\n')[1]?.slice(0, CUT)}`)
      } else {
        flip(sigSpecs, SA)
        flip(sigSpecs, SB)
        if (cmp(cA.innerHTML) !== cmp(cB.innerHTML) || !sameShape(cA, cB)) {
          failures.push(`seed=${seed} O3 post-flip divergence\n  A: ${cmp(cA.innerHTML).slice(0, CUT)}\n  B: ${cmp(cB.innerHTML).slice(0, CUT)}\n  src: ${toSource(spec).split('\n')[1]?.slice(0, CUT)}`)
        } else {
          const SC = makeSignals(sigSpecs)
          flip(sigSpecs, SC)
          const cC = document.createElement('div')
          document.body.appendChild(cC)
          const cleanupC = mount(h(make(SC) as never, null), cC)
          if (cmp(cA.innerHTML) !== cmp(cC.innerHTML)) failures.push(`seed=${seed} O5 ground-truth divergence`)
          cleanupC()
          cC.remove()
          // O6: a write that keeps every truthiness (a string to another
          // non-empty string), then a flip BACK to the initial values: the
          // hydrated tree and the client tree stay equal, node for node.
          for (const step of [sameTruthiness, flipBack]) {
            step(sigSpecs, SA)
            step(sigSpecs, SB)
            if (cmp(cA.innerHTML) !== cmp(cB.innerHTML) || !sameShape(cA, cB)) {
              failures.push(`seed=${seed} O6 ${step.name} divergence\n  A: ${cmp(cA.innerHTML).slice(0, CUT)}\n  B: ${cmp(cB.innerHTML).slice(0, CUT)}\n  src: ${toSource(spec).split('\n')[1]?.slice(0, CUT)}`)
              break
            }
          }
        }
      }
      cleanupA()
      cleanupB()
      cA.remove()
      cB.remove()
      if (failures.length >= MAXFAIL) break
    }
    const retention = ssrNodes === 0 ? 0 : kept / ssrNodes
    // eslint-disable-next-line no-console
    if (swapDump.length) console.warn('[compiled-fuzz] root swaps:\n' + swapDump.join('\n'))
    console.warn(`[compiled-fuzz] ${backendName}: node-structure differences in trees with a _mountSlot slot (pre-existing, not asserted): ${preexistingShapeDiffs}`)
    console.warn(`[compiled-fuzz] seeds=${SEEDS} retention=${(retention * 100).toFixed(1)}% (${kept}/${ssrNodes} SSR nodes kept) rootSwaps=${rootSwaps}`)
    expect(failures, failures.join('\n')).toEqual([])
    expect(retention).toBeGreaterThanOrEqual(RETENTION_FLOOR)
  })
  }
})
