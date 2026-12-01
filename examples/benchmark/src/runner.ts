/**
 * Benchmark harness.
 *
 * Each test runs WARMUP + RUNS times; warmup samples are discarded.
 * We report median + p90 (not mean + stddev) — outlier-robust under
 * multi-process load and matches what krausest/js-framework-benchmark
 * publishes.
 *
 * A forced layout (`getBoundingClientRect`) before timing ends ensures
 * the browser has flushed style/layout — same method used by
 * js-framework-benchmark.
 *
 * Test data is generated from a seeded mulberry32 RNG so two runs
 * across different commits compare like-for-like data shapes. Reset
 * the RNG at the start of each framework via `resetRng()`.
 */

import { captureDomShape, type DomShape } from '../dom-shape'

export interface BenchResult {
  name: string
  /** Median in ms across `runs` timed samples (warmup excluded). */
  median: number
  /** 90th percentile in ms — surfaces tail latency. */
  p90: number
  min: number
  max: number
  runs: number
  /**
   * 95% bootstrap confidence interval on the median, in ms.
   * `[lower, upper]`. Narrower interval = more stable measurement.
   * Reported next to the median so a reader can tell a 5% delta apart
   * from noise. Computed via 1000-resample percentile bootstrap.
   */
  ci95: [number, number]
  /**
   * Coefficient of variation (stddev / mean) on the timed samples,
   * unitless. Lower = more stable. Common rule of thumb: <0.1 is
   * tight, 0.1-0.3 is fine, >0.3 means the framework is jittery on
   * this test and the median should be read with caution.
   */
  cv: number
  /** Warmup iterations actually performed (≥ WARMUP_MIN, ≤ WARMUP_MAX). */
  warmupUsed: number
  /**
   * Raw timed samples in ms (length === `runs`). Surfaced so external
   * orchestrators (e.g. `bench-fair.ts --repeat N`) can POOL samples
   * across multiple independent runs to compute a tighter CI95 over
   * 20×N samples instead of N point-medians. Internally unused; safe
   * to drop from JSON output if size matters.
   */
  samples: number[]
}

export interface BenchSuite {
  framework: string
  container: HTMLElement
  results: BenchResult[]
  /**
   * Ops this arm FAILED in a scenario's pre-timing correctness gate, so they
   * were not timed. Only scenarios with an explicit gate phase fill it
   * (`gateThenTime` in `scenario-gated.ts`); `bench-scenarios.ts` prints
   * each one in place of a number.
   */
  gateFailures?: { name: string; error: string }[]
  /**
   * The DOM each op left behind, captured after its FIRST iteration when
   * `configureScenarioRun` enabled capture. That state is the same for every
   * arm only if the op's input data is: a scenario that draws rows from the
   * shared generator must seed it per op (`seedOpData`, done by
   * `gateThenTime`), because adaptive warmup runs earlier ops a different
   * number of times per arm. `bench-scenarios.ts` compares these across arms and fails the
   * run when two arms built different DOMs (`dom-shape.ts`).
   */
  domShapes?: { name: string; shape: DomShape }[]
}

/**
 * Per-page run options, set once by `main.ts` before a scenario runs.
 *  - `captureDomShapes`: record `suite.domShapes` (one walk per op, untimed).
 *  - `gateOnly`: run every op exactly ONCE (reset → op → commit → verify, or
 *    one batch cycle with its probes), capture its DOM shape, and report that
 *    single untimed-quality sample. For `bench-scenarios.ts --gate-only`,
 *    which checks correctness and DOM equality without timing anything.
 */
let captureShapes = false
let gateOnly = false
export function configureScenarioRun(opts: { captureDomShapes: boolean; gateOnly: boolean }): void {
  captureShapes = opts.captureDomShapes || opts.gateOnly
  gateOnly = opts.gateOnly
}

function recordShape(name: string, suite: BenchSuite): void {
  if (!captureShapes) return
  ;(suite.domShapes ??= []).push({ name, shape: captureDomShape(suite.container) })
}

/** `--gate-only`: run the op once (or one batch cycle), verify, record its DOM. */
async function gateOnlyBench(
  name: string,
  suite: BenchSuite,
  fn: () => void | Promise<void>,
  options: BenchOptions,
  K: number,
): Promise<BenchResult> {
  let elapsed: number
  if (K > 1) {
    // One cycle with the batch's own pre/post probes (K = 1).
    elapsed = await batchSample(suite, fn, options, 1)
  } else {
    if (options.reset) await options.reset()
    const gate = OP_GATES[name]
    const gatePre = gate ? gate.pre(suite.container) : undefined
    const t0 = performance.now()
    await fn()
    if (options.commit) await options.commit()
    suite.container.getBoundingClientRect()
    elapsed = performance.now() - t0
    await runVerify(name, suite, options, gate, gatePre)
  }
  recordShape(name, suite)
  const result = singleSampleResult(name, elapsed)
  suite.results.push(result)
  return result
}

function singleSampleResult(name: string, elapsed: number): BenchResult {
  return {
    name,
    median: elapsed,
    p90: elapsed,
    min: elapsed,
    max: elapsed,
    runs: 1,
    ci95: [elapsed, elapsed],
    cv: 0,
    warmupUsed: 0,
    samples: [elapsed],
  }
}

/**
 * Warmup is now adaptive — we keep warming until the JS engine reaches
 * steady state (rolling p90 over the last `STABILIZE_WINDOW` samples is
 * within `STABILIZE_TOLERANCE` of the prior window). Bounded by
 * `WARMUP_MIN`/`WARMUP_MAX` so a never-stabilizing framework can't
 * deadlock the harness.
 *
 * Pre-fix `WARMUP = 5` was arbitrary — some frameworks reach steady
 * state in 2-3 runs, others (React's MessageChannel scheduler) need
 * 8-10. A fixed warmup either over-warms (wastes time on stable
 * frameworks) or under-warms (penalises frameworks with longer
 * stabilisation). Adaptive warmup is strictly more objective.
 */
export const WARMUP_MIN = 5
export const WARMUP_MAX = 15
export const STABILIZE_WINDOW = 3
export const STABILIZE_TOLERANCE = 0.10 // 10% — rolling-window p90 deltas
export const RUNS = 20
export const BOOTSTRAP_RESAMPLES = 1000

/**
 * Batch mode (see `BenchOptions.batchK`) runs K cycles per sample, so each
 * sample already costs K× a normal one. Fewer samples keep the wall-clock
 * comparable while the per-sample precision is far higher — a K=200 region is
 * ~2ms-20ms wide, i.e. 20-200 clock quanta even on the CLAMPED 100µs clock.
 */
export const BATCH_WARMUP = 3
export const BATCH_RUNS = 12

/**
 * Cycles per batch region, chosen so the region is ≫ the 100µs clamp even for
 * the fastest framework. `clear` cycles include a ~8ms rebuild, so K=40 is
 * already a ~350ms region; `select` cycles are ~1-100µs, so they need far more.
 */
function kOverride(param: string): number | null {
  if (typeof location === 'undefined') return null
  const v = Number(new URL(location.href).searchParams.get(param))
  return Number.isFinite(v) && v >= 1 ? v : null
}

/**
 * `?batchKClear=N` / `?batchKSelect=N` sweep them INDEPENDENTLY, so a reader can
 * check the instrument against its own soundness condition: **a batch
 * instrument is only valid if the per-cycle cost is independent of K.** If cost
 * falls as K grows, the batching is amortising something the per-op path pays
 * per iteration (GC, allocator state, layout coalescing) — a finding about the
 * harness, not the framework, that must be resolved before reporting.
 *
 * They must be swept separately because the two ops differ by ~4 orders of
 * magnitude in cycle cost. A shared K is wrong at both ends: K=40 leaves a
 * `select` region at ~13 quanta (still quantization-dominated, and biased HIGH
 * — which is exactly why an early shared sweep showed select "falling" with K
 * and looked like an amortisation artifact), while K=2000 would make a `clear`
 * region ~17 SECONDS per sample.
 */
export const BATCH_K_CLEAR = kOverride('batchKClear') ?? 40
export const BATCH_K_SELECT = kOverride('batchKSelect') ?? 2000

export interface BenchOptions {
  /** Reset hook fired before each (warmup + timed) iteration. */
  reset?: () => void | Promise<void>
  /**
   * Verify the DOM after EACH iteration. Called with the container.
   * Throw (or return a rejecting Promise) to fail the iteration. Use
   * `expectRows(container, N)` for the common case. Without verification,
   * frameworks that fail to commit a render before the bench timer ends
   * produce deceptively-fast numbers — the whole point of the fair-bench
   * methodology. Async verifiers are AWAITED (outside the timed region):
   * an unawaited rejection would otherwise vanish as an unhandled-promise
   * console line that never fails the run — a framework whose handlers
   * never attach would still post a number.
   */
  verify?: (container: HTMLElement) => void | Promise<void>
  /**
   * Per-framework commit-boundary hook. Called INSIDE the timed region,
   * AFTER the user's `fn()` returns but BEFORE `getBoundingClientRect()`
   * forces the layout flush. Use this to wait for the framework's
   * scheduler to commit pending DOM updates.
   *
   * Each impl uses the TIGHTEST commit that still passes DOM verification,
   * so the timed region isolates framework work and minimises scheduler
   * latency (objectivity pass — see `BENCHMARKS.md`):
   * - **React, Svelte 5**: `flushSync()` — commits SYNCHRONOUSLY, zero
   *   scheduler wait, measures pure reconcile+commit CPU.
   * - **Vue**: `await nextTick()` — one microtask (Vue's real flush
   *   boundary), no rAF.
   * - **Preact**: `await Promise.resolve()` — one microtask (Preact's real
   *   batch-flush boundary), no rAF.
   * - **Vanilla / Pyreon (raw + compiled) / Solid**: nothing — signal/DOM
   *   writes are synchronous; the DOM is committed when `fn()` returns.
   *
   * The earlier methodology used `rAF + setTimeout(0)` for React/Preact,
   * which folded a full animation-frame of browser scheduling latency into
   * their timed region and inflated their small-list numbers. `flushSync`
   * (React/Svelte) and a single microtask (Vue/Preact) are the tightest
   * waits that still commit the DOM, so the comparison is closer to pure
   * framework CPU. Trade-off: `flushSync` is not React's default async path,
   * so these numbers are CPU-objective, not real-world-async-latency.
   */
  commit?: () => void | Promise<void>
  /**
   * BATCH MODE — the clock-independent instrument.
   *
   * When set to K > 1, one timed sample covers K consecutive
   * `[reset(); fn(); commit()]` CYCLES inside a SINGLE timed region, and the
   * reported sample is the region total divided by K.
   *
   * Why this exists: Chromium clamps `performance.now()` to 100µs on a
   * non-isolated page, and ops like `clear rows` (~100-200µs) are ONE OR TWO
   * TICKS. Timing them individually measures which side of a tick boundary
   * the op landed on. Timing K=200 of them makes the region tens of
   * milliseconds — 100-1000× the quantum — so the quantization error is
   * diluted by K and the result no longer depends on the clock's resolution
   * at all. This is sound at 100µs AND at 5µs, which is what makes it the
   * independent cross-check on the cross-origin-isolation fix.
   *
   * WHAT IT MEASURES — read carefully, this is the honest caveat:
   * the quantity is the **cycle** (`reset` + `op`), NOT the op alone,
   * because `reset` has to run inside the region to restore the precondition
   * (you cannot clear a list twice without rebuilding it in between).
   *   - `clear rows`  → cycle = build-1000 + clear-1000
   *   - `select row`  → cycle = deselect + select = 2 selection changes
   * For `clear`, isolating the op needs the build subtracted, and that
   * subtrahend CANNOT come from a "build only" batch: to build from empty
   * twice you must clear in between, so a build-only loop degenerates into
   * REPLACE (= teardown + build) and the teardown it contains is exactly the
   * quantity being solved for. The subtraction cancels. The build therefore
   * has to come from the separately-measured `create 1,000 rows` op, and the
   * agreement between (cycle − create) and the directly-timed `clear` is the
   * corroboration between the two instruments.
   *
   * PER-CYCLE STATE VERIFICATION. The normal `verify` walks the tree
   * (`querySelectorAll('tr')`), which on a 1000-row table costs far more than
   * the ~100µs op — running it inside the region would measure the verifier.
   * Instead batch mode accumulates an O(1) CHECKSUM: it reads the row
   * container's `childElementCount` after every `fn()` and sums it. After the
   * region the sum must equal `batchExpect × K`. A cycle whose op silently
   * no-op'd (e.g. a `clear` of an already-empty list, the exact way this op
   * once measured 0µs) lands a different count and fails the whole sample.
   * The read is one cached property access, identical for every framework, so
   * it cannot bias a comparison.
   *
   * `batchProbe` returns that O(1) number and MUST assert the effect the op
   * claims — not a proxy for it. `clear` probes the row count (0); `select`
   * probes whether row 500 actually carries the selected class (1), because a
   * row COUNT is unchanged by a selection and would happily pass while no
   * selection occurred. Defaults to the row count when omitted.
   * `batchExpect` is that probe's expected value after each `fn()`.
   *
   * `batchPreExpect` is the probe value expected after `reset()` but BEFORE
   * `fn()` — the PRECONDITION. It is not optional rigour: checking only the
   * post-op state passes a cycle in which the reset silently did nothing,
   * because "0 rows after clear" is indistinguishable from "0 rows because
   * the rebuild never happened". That exact hole made a build+clear cycle
   * measure 145µs (clear alone) while reporting a clean checksum.
   */
  batchK?: number
  batchProbe?: (container: HTMLElement) => number
  batchExpect?: number
  /** Probe value expected after `reset()`, before `fn()`. See above. */
  batchPreExpect?: number
}

/**
 * Force a GC pause between iterations when Chromium was launched with
 * `--js-flags=--expose-gc`. Removes the dominant source of inter-run
 * variance: heap growth from the previous iteration's allocations
 * running an unsynchronised collection cycle DURING the next timed
 * region. Bench-fair launches Chromium with the flag; in-page button
 * runs without it (the optional chain short-circuits).
 */
function forceGc(): void {
  const g = globalThis as { gc?: () => void }
  g.gc?.()
}

/**
 * Resolve the element whose `childElementCount` tracks the rendered row count.
 * Cached once per batch sample — `querySelector` itself is never in the region.
 */
function rowParent(container: HTMLElement): Element | null {
  return container.querySelector('tbody') ?? container.querySelector('table') ?? container
}

/**
 * Row-parent accessor that survives a framework REPLACING the container node.
 *
 * Caching the `<tbody>` once per sample is wrong for any impl that rebuilds it
 * rather than mutating it — Vanilla's `renderAll` creates a fresh `<tbody>`
 * every call, so the cached handle becomes a DETACHED node reporting 0
 * children. (The precondition gate caught exactly this: `expected 40000, got
 * 0`. Without that gate it would have silently posted a very fast `clear`.)
 *
 * Re-running `querySelector` on every probe would fix it but costs ~0.1-0.5µs
 * per call — material against a ~1µs `select` cycle. `isConnected` is an O(1)
 * property, so this re-resolves ONLY after an actual replacement.
 */
function makeParentGetter(container: HTMLElement): () => Element | null {
  let cached = rowParent(container)
  return () => {
    if (!cached || !cached.isConnected) cached = rowParent(container)
    return cached
  }
}

/**
 * O(1) probe asserting that the row at `index` currently carries the selected
 * class. This is the `select row` batch guard: a row-count probe cannot see a
 * selection at all, so it would pass a batch in which no selection happened —
 * the gate has to assert the effect the op claims, not a proxy for it.
 */
export function selectedProbe(index = 500) {
  let getParent: (() => Element | null) | null = null
  let boundTo: HTMLElement | null = null
  return (container: HTMLElement): number => {
    if (!getParent || boundTo !== container) {
      getParent = makeParentGetter(container)
      boundTo = container
    }
    const el = getParent()?.children[index]
    return el && el.className.includes('selected') ? 1 : 0
  }
}

/**
 * One BATCH sample: K cycles of `[reset; fn; commit]` inside ONE timed region,
 * returning the per-cycle mean. See `BenchOptions.batchK` for why this is the
 * clock-independent instrument and what "cycle" means per op.
 */
async function batchSample(
  suite: BenchSuite,
  fn: () => void | Promise<void>,
  options: BenchOptions,
  K: number,
): Promise<number> {
  const getParent = makeParentGetter(suite.container)
  const probe = options.batchProbe ?? (() => getParent()?.childElementCount ?? -1)
  const expect = options.batchExpect
  let checksum = 0

  // Pre-roll one cycle OUTSIDE the region so the first in-region cycle starts
  // from the same steady state as the rest (the very first reset after a
  // previous op leaves a different precondition).
  if (options.reset) await options.reset()
  await fn()
  if (options.commit) await options.commit()

  const preExpect = options.batchPreExpect
  let preChecksum = 0

  const t0 = performance.now()
  for (let k = 0; k < K; k++) {
    if (options.reset) await options.reset()
    if (preExpect !== undefined) {
      // PRECONDITION probe — must be inside the region (it is a real read of
      // the state the op is about to act on) and must force layout, or the
      // reset's DOM work can be coalesced away by the browser and never happen.
      suite.container.getBoundingClientRect()
      preChecksum += probe(suite.container)
    }
    await fn()
    if (options.commit) await options.commit()
    // Force the layout flush ONCE PER CYCLE, not once per region.
    // Without this the browser coalesces 40 cycles' worth of style/layout into
    // a single flush at the end, so the batch measures DOM MUTATION ONLY while
    // the per-op path measures mutation + layout — different quantities, and
    // the batch reads ~7× too fast (measured: 1.19ms/cycle vs the ~8.6ms the
    // per-op instrument reports for the same build+clear work). Flushing per
    // cycle costs what the per-op path already pays, so the two agree.
    suite.container.getBoundingClientRect()
    checksum += probe(suite.container)
  }
  const elapsed = performance.now() - t0

  if (preExpect !== undefined && preChecksum !== preExpect * K) {
    throw new Error(
      `[bench] ${suite.framework}: batch PRECONDITION check failed — expected ` +
        `${preExpect * K} (${K} × ${preExpect}), got ${preChecksum}. The reset did not ` +
        `restore the state the op is supposed to act on, so the cycle did not measure it.`,
    )
  }
  if (expect !== undefined && checksum !== expect * K) {
    throw new Error(
      `[bench] ${suite.framework}: batch state check failed — expected ` +
        `checksum ${expect * K} (${K} cycles × ${expect} rows), got ${checksum}. ` +
        `At least one cycle did not reach the expected DOM state, so its timing ` +
        `is not a measurement of the op.`,
    )
  }
  return elapsed / K
}

/**
 * Drain the JS-heap collection backlog a batch bench leaves behind.
 *
 * GC-then-YIELD-until-stable, the same recipe `bench-fair.ts` uses for the
 * retained-heap metric: a synchronous `gc()` does not settle a heap, because
 * some reclamation only completes on a LATER event-loop turn.
 *
 * HONEST SCOPE — this is hygiene, NOT the fix for cross-op contamination.
 * It was tried as that fix and MEASURABLY FAILED: with the `clear` batch still
 * sited mid-suite, Vanilla's following `append` stayed at 50.3ms against a true
 * ~17ms (4/20 samples in the fast mode) even with this settle in place. The
 * backlog that biases the next op is Blink-side (DOM/layout engine state from
 * ~600k row create/destroy cycles), which a JS `gc()` cannot touch. The actual
 * fix is ORDERING — the clear batch now runs last in every impl. Kept because
 * draining the JS heap before returning is still correct, but do not rely on it
 * to isolate a churn-heavy bench from its neighbours.
 */
async function settleHeap(): Promise<void> {
  const g = globalThis as { gc?: () => void }
  if (!g.gc) return
  const perf = performance as Performance & { memory?: { usedJSHeapSize?: number } }
  const used = () => perf.memory?.usedJSHeapSize ?? null
  const STABLE_DELTA = 16 * 1024
  let prev = Number.POSITIVE_INFINITY
  for (let i = 0; i < 12; i++) {
    g.gc()
    await new Promise((r) => setTimeout(r, 50))
    const cur = used()
    if (cur === null) return
    if (prev - cur >= 0 && prev - cur < STABLE_DELTA) return
    prev = cur
  }
}

/**
 * Batched variant of `bench`. Same warmup/RUNS/statistics shape, except each
 * "sample" is a K-cycle region mean rather than one timed op, so the reported
 * median/CI95 are per-cycle costs that do not depend on clock resolution.
 */
async function benchBatched(
  name: string,
  suite: BenchSuite,
  fn: () => void | Promise<void>,
  options: BenchOptions,
  K: number,
): Promise<BenchResult> {
  for (let w = 0; w < BATCH_WARMUP; w++) {
    await batchSample(suite, fn, options, K)
    if (w === 0) recordShape(name, suite)
    forceGc()
    await tick()
  }

  const samples: number[] = []
  for (let i = 0; i < BATCH_RUNS; i++) {
    forceGc()
    samples.push(await batchSample(suite, fn, options, K))
    await tick()
  }

  await settleHeap()

  const sorted = [...samples].sort((a, b) => a - b)
  const mean = samples.reduce((s, x) => s + x, 0) / samples.length
  const stddev = Math.sqrt(
    samples.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(samples.length - 1, 1),
  )
  const result: BenchResult = {
    name,
    median: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    runs: BATCH_RUNS,
    ci95: bootstrapCI95(samples),
    cv: mean > 0 ? stddev / mean : 0,
    warmupUsed: BATCH_WARMUP,
    samples: samples.slice(),
  }
  suite.results.push(result)
  return result
}

// ─── Op-semantics correctness gates ──────────────────────────────────────────
//
// `verify` (supplied per impl) historically checked only the ROW COUNT for
// `create` / `replace all` / `partial update` / `swap rows`. A row count is
// unchanged by a swap or a label edit and is satisfied by a replace that
// re-rendered the OLD rows, so an arm could post a number for work it never
// did. These gates assert the EFFECT each op claims, framework-agnostically,
// from the DOM alone, keyed on the op's name so every arm is held to the same
// rule without each impl having to opt in.
//
// Timing discipline: `pre` runs AFTER `reset` and BEFORE `t0`; `post` runs
// after `verify`, i.e. after the timed region has closed. Both are plain DOM
// reads (`children[i]`, `textContent`) — no layout is forced, no framework API
// is called, and the work is identical for every arm, so they cannot bias a
// comparison. Batch-mode samples do not use them (those carry their own O(1)
// probe; see `BenchOptions.batchK`).

interface OpGate<S> {
  pre: (container: HTMLElement) => S
  post: (container: HTMLElement, pre: S) => void
}

type AnyOpGate = OpGate<unknown>

function defineGate<S>(gate: OpGate<S>): AnyOpGate {
  return gate as unknown as AnyOpGate
}

function gateRows(container: HTMLElement): HTMLCollection | null {
  return rowParent(container)?.children ?? null
}

function cellText(row: Element | undefined, cell: number): string | null {
  return row?.children[cell]?.textContent ?? null
}

function gateFail(op: string, detail: string): never {
  throw new Error(`[bench] ${op}: correctness gate failed — ${detail}`)
}

/**
 * `create` / `replace`: the first rendered row must be the first row of the
 * batch the op just built — id AND label — which is only true if the op
 * rendered the NEW data (not a stale list of the same length).
 */
function freshRowsGate(op: string, mustChange: boolean): AnyOpGate {
  return defineGate<{ expected: Row; prevId: string | null }>({
    pre: (container) => ({
      expected: peekNextRow(),
      prevId: cellText(gateRows(container)?.[0], 0),
    }),
    post: (container, pre) => {
      const first = gateRows(container)?.[0]
      const id = cellText(first, 0)
      const label = cellText(first, 1)
      if (id !== String(pre.expected.id) || label !== pre.expected.label) {
        gateFail(
          op,
          `first row is (${id}, ${JSON.stringify(label)}), expected ` +
            `(${pre.expected.id}, ${JSON.stringify(pre.expected.label)}) — the op did not render the rows it built`,
        )
      }
      if (mustChange && pre.prevId !== null && id === pre.prevId) {
        gateFail(op, `first row id ${id} unchanged — the rows were not replaced`)
      }
    },
  })
}

const PARTIAL_SUFFIX = ' !!!'

const OP_GATES: Record<string, AnyOpGate> = {
  'create 1,000 rows': freshRowsGate('create 1,000 rows', false),
  'create 10,000 rows': freshRowsGate('create 10,000 rows', false),
  'replace all rows': freshRowsGate('replace all rows', true),
  // Every 10th row starting at index 0 gets " !!!" appended. Assert the first
  // and LAST touched rows carry the suffix (a loop that stopped early or wrote
  // only row 0 fails), and that an untouched row (index 1) does NOT (a loop
  // that suffixed every row fails).
  'partial update (every 10th)': defineGate<null>({
    pre: () => null,
    post: (container) => {
      const rows = gateRows(container)
      const n = rows?.length ?? 0
      if (!rows || n === 0) gateFail('partial update (every 10th)', 'no rows rendered')
      const last = Math.floor((n - 1) / 10) * 10
      for (const i of last === 0 ? [0] : [0, last]) {
        const label = cellText(rows[i], 1)
        if (!label?.endsWith(PARTIAL_SUFFIX)) {
          gateFail(
            'partial update (every 10th)',
            `row ${i} label ${JSON.stringify(label)} does not end with "${PARTIAL_SUFFIX}"`,
          )
        }
      }
      if (n > 1 && cellText(rows[1], 1)?.endsWith(PARTIAL_SUFFIX)) {
        gateFail('partial update (every 10th)', 'row 1 (not a 10th row) was suffixed')
      }
    },
  }),
  // Rows at index 1 and n-2 exchange places (1 ↔ 998 at 1,000 rows; the
  // crossover suite uses the same `N - 2` rule). Compared against the ids read
  // just before the timed op, so it holds whether this run swaps "out" or
  // swaps "back".
  'swap rows': defineGate<{ n: number; a: string | null; b: string | null }>({
    pre: (container) => {
      const rows = gateRows(container)
      const n = rows?.length ?? 0
      return { n, a: cellText(rows?.[1], 0), b: cellText(rows?.[n - 2], 0) }
    },
    post: (container, pre) => {
      if (pre.n < 3 || pre.a === null || pre.b === null || pre.a === pre.b) {
        gateFail('swap rows', `precondition not met (n=${pre.n}, a=${pre.a}, b=${pre.b})`)
      }
      const rows = gateRows(container)
      const a = cellText(rows?.[1], 0)
      const b = cellText(rows?.[pre.n - 2], 0)
      if (a !== pre.b || b !== pre.a) {
        gateFail(
          'swap rows',
          `expected ids at [1, ${pre.n - 2}] to become [${pre.b}, ${pre.a}], got [${a}, ${b}]`,
        )
      }
    },
  }),
}

async function runVerify(
  name: string,
  suite: BenchSuite,
  options: BenchOptions,
  gate: AnyOpGate | undefined,
  gatePre: unknown,
): Promise<void> {
  if (options.verify) await options.verify(suite.container)
  if (gate) {
    try {
      gate.post(suite.container, gatePre)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(`${msg} [${suite.framework} / ${name}]`)
    }
  }
}

/**
 * Run `fn` RUNS times and report the median with a bootstrap CI.
 *
 * READ THIS BEFORE INTERPRETING A "create N rows" NUMBER. `bench()` does not
 * reset state between runs unless the caller passes `options.reset`, and the
 * `create` ops do not pass one — so only the FIRST of the 20 timed runs starts
 * from an empty list. The other 19 hand the framework N brand-new rows while N
 * live ones are still mounted (`buildRows`/`buildRowsWith` mint ids from a
 * monotonic counter, so no key is ever reused).
 *
 * For an unkeyed arm like `impl/vanilla.ts` that is the same work either way —
 * `innerHTML = ''` then rebuild. For a KEYED arm it is not: the reconciler sees
 * zero surviving keys and takes its replace path, so the median of "create N
 * rows" is dominated by teardown+remount, not by a first mount. That is why
 * `create` and `replace all` report nearly the same figure for the keyed
 * frameworks — they are measuring nearly the same thing.
 *
 * This is not a bug (replacing a list is a real operation worth timing), but a
 * reader who takes "create" to mean "first paint of a fresh list" will
 * mis-attribute the cost. `bench-createsplit.ts` measures the two separately.
 */
export async function bench(
  name: string,
  suite: BenchSuite,
  fn: () => void | Promise<void>,
  options: BenchOptions = {},
): Promise<BenchResult> {
  const K = options.batchK ?? 0
  if (gateOnly) return gateOnlyBench(name, suite, fn, options, K)
  if (K > 1) return benchBatched(name, suite, fn, options, K)
  // Adaptive warmup. Track p90 of a rolling STABILIZE_WINDOW.
  // Stop early when two consecutive windows agree within tolerance.
  const warmupSamples: number[] = []
  let warmupUsed = 0
  const gate = OP_GATES[name]
  while (warmupUsed < WARMUP_MAX) {
    if (options.reset) await options.reset()
    // Correctness-gate snapshot — outside the timed region (see OP_GATES).
    const gatePre = gate ? gate.pre(suite.container) : undefined
    const t0 = performance.now()
    await fn()
    // Per-framework commit boundary — inside the timed region, BEFORE
    // the layout flush. Async frameworks (React/Preact/Vue/Svelte) use
    // this to wait for their scheduler; synchronous frameworks (Vanilla,
    // Pyreon, Solid) omit `commit` entirely so they don't pay the
    // macrotask floor.
    if (options.commit) await options.commit()
    suite.container.getBoundingClientRect()
    const elapsed = performance.now() - t0
    warmupSamples.push(elapsed)
    warmupUsed++
    await runVerify(name, suite, options, gate, gatePre)
    // After the FIRST iteration only: later iterations depend on the adaptive
    // warmup count. (The op's input data must be per-op too — `seedOpData`.)
    if (warmupUsed === 1) recordShape(name, suite)
    forceGc()
    await tick()
    // Check stabilisation only after we have enough samples.
    if (warmupUsed >= WARMUP_MIN && warmupUsed >= STABILIZE_WINDOW * 2) {
      const recent = warmupSamples.slice(-STABILIZE_WINDOW)
      const prior = warmupSamples.slice(-(STABILIZE_WINDOW * 2), -STABILIZE_WINDOW)
      const recentP90 = quantile([...recent].sort((a, b) => a - b), 0.9)
      const priorP90 = quantile([...prior].sort((a, b) => a - b), 0.9)
      const delta = Math.abs(recentP90 - priorP90) / Math.max(priorP90, 1e-9)
      if (delta < STABILIZE_TOLERANCE) break
    }
  }

  // Timed run.
  const samples: number[] = []
  for (let i = 0; i < RUNS; i++) {
    if (options.reset) await options.reset()
    const gatePre = gate ? gate.pre(suite.container) : undefined
    forceGc()
    const t0 = performance.now()
    await fn()
    // Per-framework commit boundary (see warmup loop above for rationale).
    if (options.commit) await options.commit()
    // Force layout flush so DOM work is included in the measurement
    suite.container.getBoundingClientRect()
    const elapsed = performance.now() - t0
    samples.push(elapsed)
    await runVerify(name, suite, options, gate, gatePre)
    // Yield to browser between runs (not measured — runs outside the t0/elapsed region)
    await tick()
  }

  const sorted = [...samples].sort((a, b) => a - b)
  const median = quantile(sorted, 0.5)
  const p90 = quantile(sorted, 0.9)
  const min = sorted[0] ?? 0
  const max = sorted[sorted.length - 1] ?? 0
  const mean = samples.reduce((s, x) => s + x, 0) / samples.length
  const stddev = Math.sqrt(
    samples.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(samples.length - 1, 1),
  )
  const cv = mean > 0 ? stddev / mean : 0
  const ci95 = bootstrapCI95(samples)

  const result: BenchResult = {
    name,
    median,
    p90,
    min,
    max,
    runs: RUNS,
    ci95,
    cv,
    warmupUsed,
    samples: samples.slice(), // copy — caller may pool across runs
  }
  suite.results.push(result)
  return result
}

/** Linear-interpolated quantile on a pre-sorted array. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0
  if (sorted.length === 1) return sorted[0] ?? 0
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo] ?? 0
  const frac = pos - lo
  return (sorted[lo] ?? 0) * (1 - frac) + (sorted[hi] ?? 0) * frac
}

/**
 * 95% bootstrap CI on the median. Resamples `samples` with
 * replacement `BOOTSTRAP_RESAMPLES` times, computes the median of
 * each resample, takes the 2.5th and 97.5th percentiles of those
 * resampled medians. Outputs `[lower, upper]` in ms.
 *
 * This is the standard non-parametric way to put error bars on a
 * median that doesn't assume a normal distribution. Sample timing
 * data is heavily skewed (GC pauses cause right-tail outliers) so
 * normal-distribution CIs are wrong; bootstrap is appropriate.
 */
function bootstrapCI95(samples: number[]): [number, number] {
  if (samples.length === 0) return [0, 0]
  if (samples.length === 1) return [samples[0] ?? 0, samples[0] ?? 0]
  const n = samples.length
  const medians: number[] = []
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    const resample: number[] = []
    for (let i = 0; i < n; i++) {
      resample.push(samples[Math.floor(Math.random() * n)] ?? 0)
    }
    resample.sort((a, b2) => a - b2)
    medians.push(quantile(resample, 0.5))
  }
  medians.sort((a, b2) => a - b2)
  return [quantile(medians, 0.025), quantile(medians, 0.975)]
}

export function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0))
}

/** Build a row data array of N items */
export interface Row {
  id: number
  label: string
}

/**
 * ## Row-id rendering rule — every impl hands the framework the RAW number
 *
 * An impl must NOT stringify `row.id` itself. It passes the number to the
 * framework's own text-binding API and lets that framework render it. The
 * impl performs no presentation work on the framework's behalf; whatever a
 * framework does internally is that framework's own measured property.
 *
 * ### Why this is load-bearing, not style
 *
 * Any JS-side Number→String of many DISTINCT integers grows a V8 engine
 * cache (the Number→String / `smi_string_cache`) that is held from the GC
 * root set and never shrinks. It therefore lands in
 * `performance.memory.usedJSHeapSize` and is reported by this suite's
 * retained-heap metric — as if it were the framework's own retention.
 *
 * Measured in Chromium (200,000 distinct integers, 3 passes, byte-identical
 * each pass, same GC-settle recipe `bench-fair.ts` uses):
 *
 * | assignment shape        | retained vs control |
 * | ----------------------- | ------------------- |
 * | `node.data = i`         | −0.8 KB             |
 * | `el.textContent = i`    | −2.8 KB             |
 * | `String(i)`             | **+62.2 KB**        |
 * | `i + ''`                | **+62.2 KB**        |
 * | `i.toString()`          | **+62.3 KB**        |
 *
 * Assigning the NUMBER lets the WebIDL binding coerce it outside JS, so the
 * cache never grows. All three JS shapes cost the same ~62 KB.
 *
 * Before this rule, five impls (Pyreon, Solid, Vanilla, Vue, Octane) called
 * `String(row.id)` while three (React, Preact, Svelte) passed the number —
 * so ~62 KB of engine cache was charged to five entries and not the other
 * three, purely from how the bench was written. That is a harness artifact,
 * not a framework difference, and it distorted the retained-heap ranking.
 *
 * ### Consequence to keep in mind when reading results
 *
 * Normalising the INPUT does not make every framework equal downstream: a
 * framework whose own text path stringifies in JS (Vue's `toDisplayString`,
 * Svelte's `set_text` doing `value + ''`) still grows the cache. That is a
 * real, honestly-attributable property of the framework — not something the
 * benchmark should hide, and not something it should manufacture either.
 *
 * `NumericText` exists only so an impl can express "assign the raw number"
 * against DOM typings that declare `textContent: string | null`. It is a
 * type-level view; there is no runtime cost and no wrapper call.
 */
export type NumericText = { textContent: number }

let _nextId = 1

// ─── Seeded RNG (mulberry32) ─────────────────────────────────────────────────
//
// Deterministic PRNG so runs across commits compare on identical data.
// Reset before each framework via `resetRng()` so Pyreon and React see
// the same row labels in the same order.
const RNG_SEED = 0x9e3779b9
let _rngState = RNG_SEED

function rng(): number {
  _rngState = (_rngState + 0x6d2b79f5) | 0
  let t = _rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function resetRng(): void {
  _rngState = RNG_SEED
  _nextId = 1
}

/**
 * Ids reserved for each op's data stream (`seedOpData`). An op mints at most
 * `(WARMUP_MAX + RUNS) × rows-per-iteration` ids (35,000 for a 1,000-row op
 * that rebuilds every iteration), well inside the stride.
 */
export const OP_DATA_STRIDE = 100_000

/**
 * Put the row generator (id counter + RNG) into the state reserved for op
 * number `opIndex` of a scenario, so the op's data does not depend on how many
 * iterations the ops before it ran.
 *
 * `resetRng()` at arm start is not enough on its own: `bench()` warms up
 * ADAPTIVELY (5–15 iterations, until the timings settle), so an op that builds
 * rows in its `reset` advances the shared counter by an arm-dependent amount,
 * and every later op of that arm renders different ids, labels and id-derived
 * branches. The arms then do different work and the DOM-shape gate's text hash
 * differs between them (2026-11-26, `maplist`: Vue 3 alone diverged on every op
 * after `replace all`, while `--gate-only`, one iteration per op, passed).
 *
 * Op `k` gets ids from `(k + 1) × OP_DATA_STRIDE + 1` and its own RNG seed:
 * identical for every arm and pass, never overlapping another op's ids (so a
 * keyed list never sees a reused key across an op boundary), and disjoint
 * from ids minted before the first op (`resetRng()` starts at 1). Call it
 * between ops, outside every timed region; it throws when the previous stream
 * ran into this one's ids rather than silently reusing keys.
 */
export function seedOpData(opIndex: number): void {
  const base = (opIndex + 1) * OP_DATA_STRIDE
  if (_nextId > base + 1) {
    throw new Error(
      `[bench] op ${opIndex}'s data stream starts at id ${base + 1}, but the generator is ` +
        `already at ${_nextId}: an earlier op minted more than OP_DATA_STRIDE (${OP_DATA_STRIDE}) ` +
        `ids. Raise OP_DATA_STRIDE.`,
    )
  }
  _nextId = base + 1
  _rngState = (RNG_SEED + Math.imul(opIndex + 1, 0x85ebca6b)) | 0
}

const ADJECTIVES = [
  'pretty',
  'large',
  'big',
  'small',
  'tall',
  'short',
  'long',
  'handsome',
  'plain',
  'quaint',
  'clean',
  'elegant',
  'easy',
  'angry',
  'crazy',
  'helpful',
  'mushy',
  'odd',
  'unsightly',
  'adorable',
  'important',
  'inexpensive',
  'cheap',
  'expensive',
  'fancy',
]
const COLOURS = [
  'red',
  'yellow',
  'blue',
  'green',
  'pink',
  'brown',
  'purple',
  'brown',
  'white',
  'black',
  'orange',
]
const NOUNS = [
  'table',
  'chair',
  'house',
  'bbq',
  'desk',
  'car',
  'pony',
  'cookie',
  'sandwich',
  'burger',
  'pizza',
  'mouse',
  'keyboard',
]

function pick<T>(arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)] as T
}

/**
 * Build `count` plain `{ id, label }` rows.
 *
 * Delegates to `buildRowsWith` so EVERY arm pays the identical data-building
 * cost inside its timed region. Before this, Pyreon + Solid built rows with
 * `buildRowsWith` (a preallocated `new Array(n)` + indexed `for` loop) while
 * Vanilla/React/Preact/Vue/Svelte/Octane went through `Array.from({ length },
 * fn)` — a measurably slower construction path charged to those arms only, a
 * harness asymmetry rather than a framework difference. The RNG draw order
 * (id, then adjective, colour, noun per row) is unchanged, so the label
 * sequence is byte-identical to the previous implementation.
 */
export function buildRows(count: number): Row[] {
  return buildRowsWith<Row>(count, makePlainRow)
}

function makePlainRow(id: number, label: string): Row {
  return { id, label }
}

/**
 * Peek the `{ id, label }` the NEXT `buildRows`/`buildRowsWith` call will
 * produce for its first row, WITHOUT advancing the id counter or the RNG.
 * Used by the `create` correctness gate (outside the timed region).
 */
export function peekNextRow(): Row {
  const savedRng = _rngState
  const label = `${pick(ADJECTIVES)} ${pick(COLOURS)} ${pick(NOUNS)}`
  _rngState = savedRng
  return { id: _nextId, label }
}

/**
 * Build `count` items using the shared ID counter, calling `factory(id, label)`
 * for each row. Avoids allocating an intermediate Row[] when the caller needs
 * a different shape (e.g. reactive rows with signals).
 */
export function buildRowsWith<T>(count: number, factory: (id: number, label: string) => T): T[] {
  const rows = new Array<T>(count)
  for (let i = 0; i < count; i++) {
    rows[i] = factory(_nextId++, `${pick(ADJECTIVES)} ${pick(COLOURS)} ${pick(NOUNS)}`) as T
  }
  return rows
}

/**
 * Verify the rendered DOM matches the expected row count. Throws with
 * a descriptive error if not — makes any framework that fails to commit
 * a render before the bench timer ends visible as a failed run rather
 * than a deceptively-fast number.
 *
 * Wrap into a `verify` callback for `bench()` via `expectRows(N)`.
 */
export function assertRowCount(container: HTMLElement, expected: number, label = 'rows'): void {
  const got = container.querySelectorAll('tr').length
  if (got !== expected) {
    throw new Error(
      `[bench] ${label}: expected ${expected} <tr>, got ${got}. ` +
        `Framework failed to commit DOM before timer ended.`,
    )
  }
}

/** Sugar for the most common verify case — N rows rendered. */
export function expectRows(expected: number) {
  return (container: HTMLElement) => assertRowCount(container, expected)
}

/**
 * Verify N rows AND M selected (for the select-row test). Throws if
 * either count is wrong.
 */
export function expectRowsWithSelected(rows: number, selected: number) {
  return (container: HTMLElement) => {
    assertRowCount(container, rows)
    const got = container.querySelectorAll('tr.selected').length
    if (got !== selected) {
      throw new Error(`[bench] expected ${selected} selected tr, got ${got}`)
    }
  }
}
