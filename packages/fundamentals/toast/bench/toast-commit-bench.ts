#!/usr/bin/env bun
/**
 * Mounted-Toaster / commit benchmark — @pyreon/toast vs react-hot-toast vs sonner.
 *
 * The sibling `toast-bench.ts` measures the RAW store op (no Toaster). This file
 * measures the two paths a real app actually feels:
 *
 *  1. CREATE COLD-START INGEST (headless, all three) — how fast each library
 *     ingests a burst of toasts into its queue from a COLD process. This is the
 *     ONE op that is apples-to-apples across all three headless: sonner's
 *     `dismiss` and its update-by-id are Toaster-coupled (they only settle once
 *     a MOUNTED `<Toaster>` finishes its rAF/animation cycle — see sonner's
 *     `dismiss = (id)=> requestAnimationFrame(…)`), so a repeated dismiss /
 *     update loop accumulates sonner's store and degrades to O(N²) — NOT
 *     sonner's real per-op cost. Create is the fair common denominator,
 *     measured one burst per FRESH PROCESS so no library's module-level store
 *     carries across samples (sonner has no synchronous hard-reset).
 *     HONEST LABEL (2026-07): fresh-process + 10-call warmup means the timed
 *     burst runs JIT-UNTIRED code, so the row compares COLD-START cost (code
 *     size on the path), not steady-state throughput — measured Pyreon decay
 *     in this exact shape: ~3.5µs/create cold → ~0.62µs by call ~200 →
 *     ~0.22µs deep-warm. A warmed cross-lib burst is structurally impossible
 *     (sonner accumulation skew above), so Pyreon's steady-state number is
 *     printed as a DISCLOSURE line (`tp:pyreon-warm` worker), never a verdict.
 *
 *  2. COMMIT (mounted Toaster, @pyreon/toast vs react-hot-toast) — the
 *     create→DOM-commit, update-in-place→DOM-commit and create+REMOVE→DOM-commit
 *     path with a REAL Toaster rendering. WHAT THIS COMPARES: a React re-render
 *     (react-hot-toast's Toaster) against Pyreon's fine-grained DOM updates.
 *     That is a statement about the two rendering models more than about the
 *     two toast libraries, and it is HAPPY-DOM ONLY (no style, layout or
 *     paint). This is where the reactivity MODEL shows:
 *     Pyreon patches one toast's text node / className in place (fine-grained
 *     `<For by=id>` + `_toastMap`), react-hot-toast re-renders the toast list
 *     through React on every store change (React commit forced synchronous via
 *     `flushSync`, which is how a per-toast commit latency is measured — RHT
 *     commits per store change in a real app anyway). sonner is EXCLUDED from the
 *     commit rows: its layout-measurement Toaster (per-toast height probing,
 *     hover/swipe geometry) does not render under happy-dom (it emits an empty
 *     `<section>`), so a happy-dom commit number would be a harness artifact.
 *     A real-browser (Playwright) three-way commit bench is the honest follow-up.
 *     NOT DONE: that Chromium version (one page per arm, sonner included,
 *     trigger→paint timing, a soft dismiss through the exit transition).
 *
 *     The third row is a HARD REMOVE (`toast.remove` / `rht.remove`), not a
 *     dismiss: both libraries' `dismiss` is soft (an exit state, then a removal
 *     on a timer: 200 ms Pyreon, 1 s react-hot-toast), which a tight loop
 *     cannot time without toasts piling up unequally. Until the 2026-12 fairness
 *     audit the row was labelled "dismiss".
 *
 *     PROCESS ISOLATION PER ARM: each commit cell runs ONE library in its own
 *     fresh process (only that library's modules are loaded), and the arm
 *     order alternates per round. Until the 2026-12 fairness audit both
 *     Toasters were mounted in one process and Pyreon was always measured
 *     first, the layout `toast-bench.ts` documents as inflating a rival ~10×.
 *
 * Each measurement runs in its OWN fresh `bun` subprocess (worker) — this is
 * load-bearing: the Pyreon Toaster promotes `entering→visible` on a
 * `requestAnimationFrame`, and running create+update+dismiss phases back-to-back
 * in one process accumulates happy-dom's rAF/queue state and inflates the later
 * phases 100× (a pure harness artifact). One scenario per process = clean.
 *
 * Methodology mirrors the repo bench standard:
 *  - NODE_ENV=production BEFORE any import, and every arm runs from the
 *    PRODUCTION BUNDLE (`ensureFolded` → scripts/bench/folded.ts), so Pyreon's
 *    dev gates are constants as in a shipped app.
 *  - happy-dom registered (react-hot-toast / sonner touch `document` at eval).
 *  - Warmup to steady state; 9 timed windows per process; K fresh-process
 *    spawns per cell, interleaved across libraries with the order rotated per
 *    round; median + CLUSTER-bootstrap CI95 over processes
 *    (`examples/benchmark/cluster-bootstrap.ts`), a tie when the CIs overlap;
 *    correctness-gated (the toast text/node MUST be verified in the DOM on
 *    every timed call, or the worker throws).
 *  - duration 0 / Infinity so auto-dismiss never fires mid-measurement.
 *
 * Author-judge disclosed. The RATIO is the portable claim; absolute ns are
 * machine-dependent.
 *
 * Run: bun bench/toast-commit-bench.ts   (from packages/fundamentals/toast)
 *      BENCH_QUICK=1 — one process per cell, short windows: a smoke run of the DOM checks, NOT a result.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { cpus as benchCpus, loadavg as benchLoadavg } from 'node:os'
import { clusterBootstrapCI95, medianOf } from '../../../../examples/benchmark/cluster-bootstrap'
import { ensureFolded } from '../../../../scripts/bench/ensure-folded'

// Static imports are hoisted: every import above is evaluated before this line wherever it is written, so it is set here, after them.
process.env.NODE_ENV = 'production'

// Run from the production bundle (NODE_ENV folded, as an app bundler does), not from source: from source every
// Pyreon dev gate reads `process.env.NODE_ENV` per call, which the pre-built rivals do not pay. See ensure-folded.ts.
ensureFolded(import.meta.path)

// Runtime banner — which ENGINE produced these numbers (bun = JavaScriptCore,
// node = V8) plus CPU and load, so a result is never quoted engine-less.
function benchRuntimeBanner(): string {
  const bunRt = (globalThis as { Bun?: { version: string } }).Bun
  const engine = bunRt ? `bun ${bunRt.version} (JavaScriptCore)` : `node ${process.version} (V8)`
  const load = benchLoadavg()
    .map((l) => l.toFixed(2))
    .join(' ')
  return `${engine} · ${process.platform}/${process.arch} · ${benchCpus()[0]?.model ?? 'unknown cpu'} · loadavg ${load}`
}

GlobalRegistrator.register()

const now = () => Number(process.hrtime.bigint())
const median = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y)
  return s[Math.floor(s.length / 2)]!
}
const QUICK = process.env.BENCH_QUICK === '1'
/** The per-window samples of one process: the cluster the orchestrator bootstraps. */
const measure = (fn: () => void, { warmup = QUICK ? 20 : 200, iters = QUICK ? 20 : 500, runs = QUICK ? 3 : 9 } = {}): number[] => {
  for (let i = 0; i < warmup; i++) fn()
  const s: number[] = []
  for (let r = 0; r < runs; r++) {
    const t0 = now()
    for (let i = 0; i < iters; i++) fn()
    s.push((now() - t0) / iters)
  }
  return s
}

const N_BURST = 50 // ≤ Pyreon's MAX_TOASTS=50 → no eviction skew

// ── Create-throughput worker (headless, all three) ──────────────────────────
// NOTE this row is a COLD-START comparison BY CONSTRUCTION: a fresh process +
// 10-call warmup means the timed 50-burst runs JIT-UNTIRED code (measured
// decay for Pyreon on an idle M3 Max: ~3.5µs/create in this exact shape →
// ~0.62µs by call ~200 → ~0.22µs deep-warm). It cannot be warmed cross-lib
// fairly — sonner has no synchronous hard-reset, so any longer warmup
// accumulates its store and skews its own per-create cost O(N). The
// 'pyreon-warm' variant below reports Pyreon's steady-state number as a
// DISCLOSURE line (hard-reset per burst makes it measurable) — it is NOT
// cross-lib comparable and is never used in a verdict.
async function createThroughput(lib: 'pyreon' | 'pyreon-warm' | 'rht' | 'sonner'): Promise<number> {
  if (lib === 'pyreon' || lib === 'pyreon-warm') {
    const { toast, _reset } = await import('../src/toast')
    const warmCalls = lib === 'pyreon-warm' ? 200 : 10
    for (let w = 0; w < warmCalls; w++) {
      toast('w' + w, { duration: 0 })
      if ((w + 1) % N_BURST === 0) _reset() // stay under MAX_TOASTS during long warmup
    }
    _reset()
    const t0 = now()
    for (let i = 0; i < N_BURST; i++) toast('m' + i, { duration: 0 })
    const t1 = now()
    _reset()
    return (t1 - t0) / N_BURST
  }
  if (lib === 'rht') {
    const rht = (await import('react-hot-toast')).default
    for (let w = 0; w < 10; w++) {
      const id = rht('w' + w, { duration: Infinity })
      rht.remove(id)
    }
    const t0 = now()
    for (let i = 0; i < N_BURST; i++) rht('m' + i, { duration: Infinity })
    const t1 = now()
    for (const t of rht.getToasts?.() ?? []) rht.remove(t.id)
    return (t1 - t0) / N_BURST
  }
  await import('react')
  await import('react-dom')
  const sonner = await import('sonner')
  for (let w = 0; w < 10; w++) sonner.toast('w' + w, { duration: Infinity })
  const t0 = now()
  for (let i = 0; i < N_BURST; i++) sonner.toast('m' + i, { duration: Infinity })
  const t1 = now()
  return (t1 - t0) / N_BURST
}

// ── Mounted-commit worker: ONE library per process ──────────────────────────
// Only the measured library's modules are imported and only its Toaster is mounted, so neither arm runs after the
// other's JIT or heap debt.
type CommitLib = 'pyreon' | 'rht'
type Scenario = 'create' | 'update' | 'remove'

async function commit(scenario: Scenario, lib: CommitLib): Promise<number[]> {
  let n = 0
  if (lib === 'pyreon') {
    const { toast, _reset } = await import('../src/toast')
    const { Toaster } = await import('../src/toaster')
    const { mount } = await import('@pyreon/runtime-dom')
    const { h } = await import('@pyreon/core')
    _reset()
    const host = document.createElement('div')
    document.body.appendChild(host)
    mount(h(Toaster, { max: 200 }), host)
    // The Toaster portals its list to document.body, outside `host`.
    const count = () => document.querySelectorAll('.pyreon-toast').length
    if (scenario === 'create') {
      return measure(() => {
        const id = toast('m' + (n++ & 1023), { duration: 0 })
        if (count() < 1) throw new Error('pyreon create not committed')
        toast.remove(id)
      })
    }
    if (scenario === 'update') {
      const pid = toast.loading('start')
      if (count() < 1) throw new Error('pyreon update setup not committed')
      return measure(() => {
        const m = 'u' + (n++ & 1023)
        toast.update(pid, { message: m })
        if (!document.querySelector('.pyreon-toast__message')?.textContent?.includes(m))
          throw new Error('pyreon update not committed')
      })
    }
    // create, then HARD remove (not the soft dismiss): time the round trip to an empty Toaster.
    return measure(() => {
      const id = toast('d' + (n++ & 1023), { duration: 0 })
      toast.remove(id)
      if (count() !== 0) throw new Error('pyreon remove not committed')
    })
  }

  const React = (await import('react')).default
  const { createRoot } = await import('react-dom/client')
  const { flushSync } = await import('react-dom')
  const rht = (await import('react-hot-toast')).default
  const { Toaster: RhtToaster } = await import('react-hot-toast')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  flushSync(() => root.render(React.createElement(RhtToaster, { position: 'top-right' })))
  const count = () => host.querySelectorAll('[role="status"],[role="alert"]').length
  if (scenario === 'create') {
    return measure(() => {
      let id!: string
      flushSync(() => {
        id = rht('m' + (n++ & 1023), { duration: Infinity })
      })
      if (count() < 1) throw new Error('rht create not committed')
      flushSync(() => rht.remove(id))
    })
  }
  if (scenario === 'update') {
    let rid!: string
    flushSync(() => {
      rid = rht('start', { duration: Infinity })
    })
    return measure(() => {
      const m = 'u' + (n++ & 1023)
      flushSync(() => rht(m, { id: rid, duration: Infinity }))
      if (!host.textContent?.includes(m)) throw new Error('rht update not committed')
    })
  }
  return measure(() => {
    let id!: string
    flushSync(() => {
      id = rht('d' + (n++ & 1023), { duration: Infinity })
    })
    flushSync(() => rht.remove(id))
    if (count() !== 0) throw new Error('rht remove not committed')
  })
}

// ── Worker dispatch ─────────────────────────────────────────────────────────
const WORKER = process.env.PYREON_BENCH_WORKER
if (WORKER) {
  if (WORKER.startsWith('tp:')) {
    const ns = await createThroughput(WORKER.slice(3) as 'pyreon' | 'pyreon-warm' | 'rht' | 'sonner')
    process.stdout.write(JSON.stringify({ ns }))
  } else {
    const [scenario, lib] = WORKER.split(':') as [Scenario, CommitLib]
    process.stdout.write(JSON.stringify({ samples: await commit(scenario, lib) }))
  }
  process.exit(0)
}

// ── Orchestrator ────────────────────────────────────────────────────────────
const K = QUICK ? 1 : 7
function spawnWorker<T>(key: string): T {
  const proc = Bun.spawnSync(['bun', import.meta.path], {
    env: { ...process.env, PYREON_BENCH_WORKER: key },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  // A failed worker used to be SKIPPED silently ("worker failed → skip
  // sample"): a library whose worker throws its own correctness check then
  // contributes FEWER (or zero) samples than its peer, and an all-failed
  // cell printed as a crash in `fmt(undefined)` far from the cause. A worker
  // failure is a correctness-gate failure — surface it.
  if (proc.exitCode !== 0) {
    throw new Error(
      `[toast-commit-bench] worker "${key}" failed (exit ${proc.exitCode}):\n${proc.stderr.toString().slice(-600)}`,
    )
  }
  return JSON.parse(proc.stdout.toString().trim()) as T
}

/** Round r spawns one process per key, in an order rotated by r, so no library is always first after a spawn. */
function interleaved<T>(keys: readonly string[]): Record<string, T[]> {
  const out: Record<string, T[]> = Object.fromEntries(keys.map((k) => [k, [] as T[]]))
  for (let r = 0; r < K; r++) {
    const order = [...keys.slice(r % keys.length), ...keys.slice(0, r % keys.length)]
    for (const key of order) out[key]!.push(spawnWorker<T>(key))
  }
  return out
}

const tpRuns = interleaved<{ ns: number }>(['tp:pyreon', 'tp:rht', 'tp:sonner', 'tp:pyreon-warm'])
const tpOf = (key: string) => median(tpRuns[key]!.map((r) => r.ns))
const tp = {
  pyreon: tpOf('tp:pyreon'),
  pyreonWarm: tpOf('tp:pyreon-warm'),
  rht: tpOf('tp:rht'),
  sonner: tpOf('tp:sonner'),
}

interface Cell {
  median: number
  ci: [number, number]
}
type Pair = { pyreon: Cell; rht: Cell }
const SCENARIOS: readonly Scenario[] = ['create', 'update', 'remove']
const commitRuns = interleaved<{ samples: number[] }>(SCENARIOS.flatMap((sc) => [`${sc}:pyreon`, `${sc}:rht`]))
const cellOf = (key: string): Cell => {
  const clusters = commitRuns[key]!.map((r) => r.samples)
  return { median: medianOf(clusters.flat()), ci: clusterBootstrapCI95(clusters, { resamples: 1500 }) }
}
const commitMed = (sc: Scenario): Pair => ({ pyreon: cellOf(`${sc}:pyreon`), rht: cellOf(`${sc}:rht`) })

// ── output ──────────────────────────────────────────────────────────────
const fmt = (x: number) =>
  Number.isNaN(x) ? 'n/a' : x >= 1000 ? `${(x / 1000).toFixed(2)}µs` : `${x.toFixed(0)}ns`

console.log(`\nMounted/commit toast benchmark — @pyreon/toast vs react-hot-toast vs sonner`)
console.log(`${benchRuntimeBanner()}, NODE_ENV=production`)
console.log(
  '⚠ happy-dom (JS DOM) — not browser-representative: every WALL-CLOCK number below was timed against happy-dom, a JavaScript DOM implementation, not a browser engine (no real style/layout/paint; DOM-op costs differ from Chromium/WebKit/Gecko).',
)
console.log(
  `Median ns/op (lower = faster). Multiplier = vs fastest in row. K=${K} fresh spawns/cell, interleaved across libraries, order rotated per round.${QUICK ? ' BENCH_QUICK: TIMINGS MEANINGLESS.' : ''}\n`,
)

console.log(
  `CREATE COLD-START INGEST — burst of ${N_BURST}, fresh process per sample (all three equally JIT-cold)`,
)
{
  const vals = [tp.pyreon, tp.rht, tp.sonner].filter((x) => !Number.isNaN(x))
  const min = Math.min(...vals)
  const cell = (x: number) => (Number.isNaN(x) ? 'n/a' : `${fmt(x)}(${(x / min).toFixed(1)}x)`)
  console.log(['op', 'pyreon', 'react-hot-toast', 'sonner'].map((h) => h.padEnd(18)).join(''))
  console.log('─'.repeat(72))
  console.log(
    'create(cold)'.padEnd(18) +
      cell(tp.pyreon).padEnd(18) +
      cell(tp.rht).padEnd(18) +
      cell(tp.sonner).padEnd(18),
  )
  console.log(
    `\n(This row is a COLD-START comparison by construction: the 50-burst runs JIT-untired code — it cannot`,
  )
  console.log(
    ` be warmed cross-lib fairly because sonner has no synchronous hard-reset (a longer warmup accumulates`,
  )
  console.log(
    ` its store → O(N) skew of its own cost). Pyreon steady-state create, disclosure only, NOT cross-lib`,
  )
  console.log(
    ` comparable: ${fmt(tp.pyreonWarm)}/create post-tier (200-call warmup, hard-reset per burst).)`,
  )
}

console.log(
  `\nMOUNTED COMMIT — real Toaster, DOM-verified. Compares a React RE-RENDER (react-hot-toast) with Pyreon's FINE-GRAINED updates: the rendering models, more than the toast libraries. HAPPY-DOM ONLY.`,
)
console.log(`(one library per process · sonner omitted — its layout-measurement Toaster does not render under happy-dom · a Chromium page-per-arm version is not built)`)
{
  console.log(['op', 'pyreon [CI95]', 'react-hot-toast [CI95]', 'verdict'].map((h, i) => h.padEnd(i === 0 ? 26 : 30)).join(''))
  console.log('─'.repeat(110))
  const row = (name: string, r: Pair) => {
    const min = Math.min(r.pyreon.median, r.rht.median)
    const overlap = r.pyreon.ci[0] <= r.rht.ci[1] && r.rht.ci[0] <= r.pyreon.ci[1]
    const verdict = overlap ? 'tie (CI95 overlap)' : r.pyreon.median === min ? 'pyreon' : 'react-hot-toast'
    const cell = (c: Cell) => `${fmt(c.median)} [${fmt(c.ci[0])}–${fmt(c.ci[1])}] (${(c.median / min).toFixed(1)}x)`
    console.log(name.padEnd(26) + cell(r.pyreon).padEnd(30) + cell(r.rht).padEnd(30) + verdict)
  }
  row('create→commit', commitMed('create'))
  row('update→commit', commitMed('update'))
  row('create+remove→commit', commitMed('remove'))
  console.log('(create+remove is a HARD remove; neither library\'s soft dismiss is timed — see the file header.)')
}

console.log(
  '\n' +
    JSON.stringify(
      {
        meta: { runtime: benchRuntimeBanner(), platform: `${process.platform}/${process.arch}`, K },
        createThroughput: tp,
        commit: {
          create: commitMed('create'),
          update: commitMed('update'),
          createRemove: commitMed('remove'),
        },
      },
      null,
      0,
    ),
)
