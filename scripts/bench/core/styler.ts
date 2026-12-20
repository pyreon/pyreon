/**
 * CSS-in-JS engine benchmark — measures the styler HOT PATHS against the
 * dominant runtime CSS-in-JS libraries.
 *
 * Compares:
 *   - @pyreon/styler   — Pyreon's engine (resolve → normalizeCSS → FNV-1a → insert)
 *   - @emotion/css     — framework-agnostic emotion (stylis serialize → hash → insert)
 *   - goober           — ~1.3KB agnostic engine (the tiny-bundle leader)
 *
 * Usage: bun scripts/bench/core/styler.ts   (`--quick`: 1 round, short windows — a smoke run, NOT a result;
 *        `BENCH_GATE_ONLY=1`: the correctness gate only)
 *
 * OBJECTIVITY CONTRACT (every past CSS-in-JS-bench footgun this guards against):
 *
 * 1. `NODE_ENV=production` is forced FIRST — Pyreon (and emotion/goober) gate
 *    dev-only instrumentation (styler's `validateDevCss` + perf-counter sinks,
 *    emotion's dev warnings) on it. Benching dev mode measures the instrumentation.
 *    The bench also runs from its PRODUCTION BUNDLE (`ensureFolded` →
 *    `scripts/bench/folded.ts`): from source, every Pyreon dev gate reads
 *    `process.env.NODE_ENV` per call, a cost no shipped app pays and the
 *    pre-built rivals do not pay either. Bundled, the gate is a constant on
 *    both sides.
 *
 * 2. IDIOMATIC per library. Each lib expresses the SAME goal (turn a CSS block
 *    into a class name + injected rule) the way ITS docs show:
 *      - styler:  `resolve(strings, values, props)` → `normalizeCSS` → `sheet.insert`
 *                 (exactly what a `styled()` dynamic render / `useCSS` does).
 *      - emotion: `css(strings, ...values)` (the `@emotion/css` tagged template).
 *      - goober:  `css(strings, ...values)` (goober's tagged template).
 *    A CORRECTNESS GATE asserts each lib produces a real class + extractable CSS
 *    for the expected declaration BEFORE timing — a lib that "wins" by not doing
 *    the work is caught.
 *
 * 3. The cold, dynamic and SSR ops build a FRESH instance per call (styler
 *    `createSheet()`, emotion `createInstance()`, goober `extractCss()` drains
 *    its buffer) and insert 100 rules into it, so cache growth never carries
 *    over and cold means cold; times are reported per rule (per page for SSR).
 *
 * 4. VARIED inputs rotate through the timed loop (a monotonic counter baked into
 *    each CSS block) — a constant input lets JSC hoist the whole call out of the
 *    loop and manufactures fake single-digit-ns readings.
 *
 * 5. HARNESS: `scripts/bench/rivals-harness.ts` — ONE library per fresh
 *    process per (op × round), arm order rotated, median + cluster-bootstrap
 *    CI95 over processes, a tie when the CIs overlap, the sink written by
 *    every child. Until the 2026-12 fairness audit all three libraries ran in
 *    one process in a fixed order with Pyreon first, with a bootstrap over
 *    pooled windows.
 *
 * 6. EMOTION'S PREFIXER is OFF (`stylisPlugins: []`): neither Pyreon nor
 *    goober vendor-prefixes, so Emotion's default prefixer would be extra work
 *    on one side only. Turning it off is the equalising choice; an app that
 *    keeps Emotion's default pays more than shown here.
 *
 * 7. NO styled-components ROW: its CSS cannot be collected without a React
 *    render, which no other arm pays, so an SSR row for it would time React's
 *    renderer against string building. It was dropped rather than shown
 *    unequal.
 *
 * HONEST LIMITS (author-judge disclosed — the framework author wrote + judges
 * this bench): this is a Node/JSC micro-bench of the STRING-GENERATION pipeline
 * (serialize → hash → dedup → SSR-collect). In Node there is no `document`, so
 * all three agnostic engines buffer rules instead of hitting a live CSSOM
 * `insertRule` — the fair, deterministic surface (real-DOM `insertRule` cost is
 * browser-uniform and dominated by the engine, not the library).
 * Emotion runs without its vendor prefixer. styled-components is absent: its CSS needs a React render to collect.
 */

import createEmotion from '@emotion/css/create-instance'
import { css as gooberCss, extractCss as gooberExtract } from 'goober'
import { normalizeCSS, resolve } from '../../../packages/ui-system/styler/src/resolve'
import { createSheet } from '../../../packages/ui-system/styler/src/sheet'
import { ensureFolded } from '../ensure-folded'
import { runRivalBench, type Arm } from '../rivals-harness'

// Static imports are hoisted: every import above is evaluated before this line wherever it is written, so it is set here, after them.
process.env.NODE_ENV = 'production'

// Run from the production bundle (NODE_ENV folded, as an app bundler does), not from source. See ensure-folded.ts.
ensureFolded(import.meta.path)

// ─── Tagged-template helper ────────────────────────────────────────────────────
// Build a real TemplateStringsArray so each engine's tagged-template entry point
// sees the shape it would from `css\`...\``.
const tt = (arr: string[]): TemplateStringsArray =>
  Object.assign(arr.slice(), { raw: arr.slice() }) as unknown as TemplateStringsArray

/** Every op's output length lands here and is written by every child, so no engine can drop unused work. */
let sink = 0
const consume = (out: unknown): void => {
  if (typeof out === 'string') sink = (sink + out.length) | 0
}

// ─── CSS input pools (idiomatic, realistic component CSS) ───────────────────────

// A static template whose ONLY varying piece is a numeric padding — the counter
// bakes a unique value per op so cold inserts stay genuinely cold.
const COLD_STRINGS = tt([
  'display: flex; align-items: center; justify-content: center; border-radius: 4px; padding: ',
  'px; margin: 8px; background: #f0f0f0; box-shadow: 0 2px 4px rgba(0,0,0,0.1);',
])
// A warm block — identical every time so the dedup fast path fires.
const WARM_STRINGS = tt([
  'display: inline-flex; gap: 8px; padding: 12px 16px; border-radius: 6px; background: #0d6efd; color: #fff;',
])
// A dynamic block resolved through a FUNCTION interpolation (styler's real
// dynamic-styled path) — the prop value is unique per op.
const DYN_STRINGS = tt(['color: ', '; background: ', '; padding: 10px; border-radius: 4px;'])

// ─── Per-library adapters ───────────────────────────────────────────────────────

type Emotion = ReturnType<typeof createEmotion>
/** `stylisPlugins: []` turns off Emotion's vendor prefixer (see header, point 6). */
const newEmotion = (key: string): Emotion => createEmotion({ key, stylisPlugins: [] })
type Sheet = ReturnType<typeof createSheet>

interface Engine<C> {
  fresh: () => C
  cold: (c: C, i: number) => string
  warm: (c: C) => string
  dyn: (c: C, i: number) => string
  /** The collected CSS text, as SSR would ship it. */
  collect: (c: C) => string
}

const styler: Engine<Sheet> = {
  fresh: () => createSheet(),
  cold: (s, i) => s.insert(normalizeCSS(resolve(COLD_STRINGS, [i], {}))),
  warm: (s) => s.insert(normalizeCSS(resolve(WARM_STRINGS, [], {}))),
  dyn: (s, i) =>
    s.insert(
      normalizeCSS(
        resolve(DYN_STRINGS, [(p: any) => p.color, (p: any) => p.bg], {
          color: `rgb(${i & 255},0,0)`,
          bg: `rgb(0,${i & 255},0)`,
        }),
      ),
    ),
  collect: (s) => s.getStyleTag(),
}

let emotionKey = 0
const emotion: Engine<Emotion> = {
  fresh: () => newEmotion(`e${(emotionKey++).toString(36)}`),
  cold: (e, i) => e.css(COLD_STRINGS, i),
  warm: (e) => e.css(WARM_STRINGS),
  dyn: (e, i) => e.css(DYN_STRINGS, `rgb(${i & 255},0,0)`, `rgb(0,${i & 255},0)`),
  collect: (e) => Object.values(e.cache.inserted).join(''),
}

// goober css() writes to a global buffer; extractCss() drains it, so "fresh" = drain.
const goober: Engine<null> = {
  fresh: () => {
    gooberExtract()
    return null
  },
  cold: (_, i) => gooberCss(COLD_STRINGS, i),
  warm: () => gooberCss(WARM_STRINGS),
  dyn: (_, i) => gooberCss(DYN_STRINGS, `rgb(${i & 255},0,0)`, `rgb(0,${i & 255},0)`),
  collect: () => gooberExtract(),
}

type Id = 'pyreon' | 'emotion' | 'goober'
const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: '@pyreon/styler' },
  { id: 'emotion', label: '@emotion/css (prefixer off)', pkg: '@emotion/css' },
  { id: 'goober', label: 'goober', pkg: 'goober' },
]
const ENGINES: Record<Id, Engine<any>> = { pyreon: styler, emotion, goober }

// ─── Correctness gate ───────────────────────────────────────────────────────────

function assertCorrect(): void {
  for (const arm of ARMS) {
    const eng = ENGINES[arm.id]
    const fail = (what: string) => {
      throw new Error(`[styler-bench] correctness FAIL: ${arm.label} ${what}`)
    }
    const c = eng.fresh()
    const cls = eng.cold(c, 42)
    const dynCls = eng.dyn(c, 7)
    const css = eng.collect(c).replace(/\s+/g, '')
    if (typeof cls !== 'string' || !cls) fail('cold: no class name')
    if (!css.includes('padding:42px') || !css.includes(cls)) fail(`cold: rule for ${cls} missing from the collected CSS`)
    if (!css.includes('color:rgb(7,0,0)') || !css.includes('background:rgb(0,7,0)') || !css.includes(dynCls))
      fail(`dynamic: rule for ${dynCls} missing from the collected CSS`)
    const c2 = eng.fresh()
    if (eng.warm(c2) !== eng.warm(c2)) fail('warm: the same CSS produced two class names')
    const k = eng.fresh()
    for (let i = 0; i < SSR_N; i++) eng.cold(k, 1000 + i)
    const page = eng.collect(k).replace(/\s+/g, '')
    if (!page.includes('padding:1000px') || !page.includes(`padding:${1000 + SSR_N - 1}px`))
      fail(`ssr: the collected page lacks its first or last rule`)
  }
}

const RULES = 100
const SSR_N = 100

await runRivalBench<Id>({
  title: 'CSS-in-JS engines: @pyreon/styler vs @emotion/css (prefixer off) vs goober',
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  unit: 'ns per rule (SSR: ns per page)',
  ops: {
    [`Cold insert — ${RULES} unique rules / fresh instance`]: {
      note: 'serialize → hash → insert, a fresh instance per call (time per rule)',
      iters: 300,
      warmup: 100,
      divide: RULES,
      make: (id) => {
        const eng = ENGINES[id]
        let i = 0
        return () => {
          const c = eng.fresh()
          for (let k = 0; k < RULES; k++) consume(eng.cold(c, i++))
        }
      },
    },
    'Warm dedup — repeat identical CSS': {
      note: 'the cache-hit fast path, one long-lived instance',
      make: (id) => {
        const eng = ENGINES[id]
        const c = eng.fresh()
        return () => consume(eng.warm(c))
      },
    },
    [`Dynamic resolve — ${RULES} function/prop interpolations / fresh instance`]: {
      note: 'a new prop value per rule, a fresh instance per call (time per rule)',
      iters: 300,
      warmup: 100,
      divide: RULES,
      make: (id) => {
        const eng = ENGINES[id]
        let i = 0
        return () => {
          const c = eng.fresh()
          for (let k = 0; k < RULES; k++) consume(eng.dyn(c, i++))
        }
      },
    },
    [`SSR collect — ${SSR_N} distinct rules → <style> string`]: {
      note: 'a fresh instance, 100 inserts, then the page CSS serialized once (time per page)',
      iters: 200,
      warmup: 50,
      make: (id) => {
        const eng = ENGINES[id]
        let i = 0
        return () => {
          const c = eng.fresh()
          for (let k = 0; k < SSR_N; k++) eng.cold(c, i++)
          consume(eng.collect(c))
        }
      },
    },
  },
  gate: assertCorrect,
  footnotes: [
    'Emotion runs with its vendor prefixer off (stylisPlugins: []), as neither Pyreon nor goober prefixes. styled-components is absent: its CSS needs a React render to collect, which no other arm pays (header, point 7).',
    'goober appends rules to one string buffer (O(n) per page); styler and Emotion keep a map. Page size changes the ordering; 100 rules per page is the size measured.',
  ],
})
