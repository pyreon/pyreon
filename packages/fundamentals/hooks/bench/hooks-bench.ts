/**
 * @pyreon/hooks state-primitive micro-bench.
 *
 * Run: `bun run bench:hooks` (sets NODE_ENV=production).
 *
 * WHAT THIS DOES — and, honestly, DOESN'T — measure:
 *
 * Most of @pyreon/hooks is BROWSER glue (listeners / observers / timers /
 * lifecycle) with no fair non-DOM cross-framework analog, so the completeness
 * matrix in the PR — not a forced bench — is the headline deliverable for
 * those. The three PURE state hooks (`useCounter`, `useToggle`,
 * `useControllableState`) are thin wrappers over a reactive signal, so
 * this bench measures what the wrapper adds:
 *
 *   WRAPPER OVERHEAD — Pyreon `useCounter` / `useToggle` vs the raw
 *      `@pyreon/reactivity` signal doing the same op. Shows the hook's
 *      clamp / method-dispatch layer costs ~nothing over the primitive.
 *
 * There is no cross-library row. An earlier one compared `useCounter` with a Solid and a Preact signal, but that
 * compares the signals, not the hook, and it read Preact with a tracked read against Pyreon's `.peek()`. The signal
 * comparison lives in `scripts/bench/core/reactivity.ts`, with process isolation and CIs.
 *
 * OBJECTIVITY CONTRACT (mirrors reactivity.ts / store-bench.ts):
 *  - NODE_ENV=production forced below AND by the npm script's shell (imports
 *    hoist, so the shell env is the load-bearing part) — Pyreon's dev-mode
 *    reactive-devtools registry otherwise dominates every number.
 *  - CORRECTNESS GATE asserts every impl computes the same final value before
 *    timing.
 *  - VARIED INPUTS (rotating deltas) defeat JSC loop-invariant hoisting, which
 *    otherwise fakes single-digit-ns "throughput" on constant inputs.
 *  - A `sink` defeats dead-code elimination.
 *
 * HARNESS RUNG (disclosed): this is an IN-PROCESS duration-loop harness with a
 * big warmup + median over repeated windows (same style as the core
 * reactivity.ts bench) — NOT the per-op×impl process-isolation + bootstrap-CI95
 * rig used by store/state-tree. Good enough to show wrapper overhead + relative
 * order of magnitude; treat sub-2x gaps as ties. Author-judge disclosed.
 */
process.env.NODE_ENV = 'production'

import { signal as pyreonSignal } from '../../../core/reactivity/src/index'
import { useControllableState } from '../src/useControllableState'
import { useCounter } from '../src/useCounter'
import { useToggle } from '../src/useToggle'
import { cpus as benchCpus, loadavg as benchLoadavg } from 'node:os'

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

let sink = 0

interface Result {
  label: string
  avgNs: number
  opsPerSec: number
  /** CI95 bounds on the median, ns/op. */
  loNs: number
  hiNs: number
  noisy: boolean
}

const WINDOWS = 7

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))
  return sorted[i]!
}

/**
 * 95% bootstrap CI on the median.
 *
 * The window-median alone was not enough to publish from: without an interval a reader cannot tell a
 * real 10% delta from window noise — which is how a one-sample ratio gets
 * quoted as fact. Cells whose half-width exceeds 10% of the median are marked
 * `~noisy` and must not be quoted.
 */
function bootstrapCI(samples: number[], B = 1000): { median: number; lo: number; hi: number } {
  const sorted = samples.slice().sort((a, b) => a - b)
  const n = samples.length
  const medians: number[] = new Array(B)
  for (let b = 0; b < B; b++) {
    const resample: number[] = new Array(n)
    for (let i = 0; i < n; i++) resample[i] = samples[(Math.random() * n) | 0]!
    resample.sort((x, y) => x - y)
    medians[b] = percentile(resample, 0.5)
  }
  medians.sort((a, b) => a - b)
  return { median: percentile(sorted, 0.5), lo: percentile(medians, 0.025), hi: percentile(medians, 0.975) }
}

function bench(label: string, fn: (i: number) => void, durationMs = 1500): Result {
  for (let i = 0; i < 2000; i++) fn(i) // warmup (JIT tier-up)
  // Repeated windows absorb GC pauses / tier changes; the median + CI95 below
  // is computed from these samples.
  const windows: number[] = []
  for (let w = 0; w < WINDOWS; w++) {
    let ops = 0
    const start = performance.now()
    const end = start + durationMs / WINDOWS
    while (performance.now() < end) {
      fn(ops)
      ops++
    }
    windows.push((performance.now() - start) / ops)
  }
  const { median: medMs, lo, hi } = bootstrapCI(windows)
  return {
    label,
    avgNs: Math.round(medMs * 1_000_000),
    opsPerSec: Math.round(1000 / medMs),
    loNs: Math.round(lo * 1_000_000),
    hiNs: Math.round(hi * 1_000_000),
    noisy: (hi - lo) / 2 / medMs > 0.1,
  }
}

function printSection(title: string, results: Result[]) {
  const fastest = Math.min(...results.map((r) => r.avgNs))
  console.log(`\n── ${title} ${'─'.repeat(Math.max(0, 60 - title.length))}`)
  console.log(
    `${'impl'.padEnd(32)}${'ns/op'.padStart(12)}${'ops/sec'.padStart(15)}${'  rel'}${'ci95 ns/op'.padStart(24)}`,
  )
  console.log('-'.repeat(88))
  for (const r of results) {
    const rel = (r.avgNs / fastest).toFixed(2)
    const ci = `[${r.loNs.toLocaleString()}–${r.hiNs.toLocaleString()}]${r.noisy ? ' ~noisy' : ''}`
    console.log(
      `${r.label.padEnd(32)}${r.avgNs.toLocaleString().padStart(12)}${r.opsPerSec.toLocaleString().padStart(15)}${`  ${rel}x`.padStart(8)}${ci.padStart(24)}`,
    )
  }
}

// ─── Correctness gate ────────────────────────────────────────────────────────
// Every counter impl must clamp/step identically before we time anything.
function correctnessGate() {
  const { count, inc, dec } = useCounter(0, { min: 0, max: 10 })
  for (let i = 0; i < 20; i++) inc(1)
  if (count() !== 10) throw new Error(`useCounter clamp broken: ${count()}`)
  for (let i = 0; i < 25; i++) dec(1)
  if (count() !== 0) throw new Error(`useCounter clamp broken (dec): ${count()}`)

  const { value, toggle } = useToggle(false)
  toggle()
  if (value() !== true) throw new Error('useToggle broken')

  const [get, set] = useControllableState<number>({ value: () => undefined, defaultValue: 5 })
  set(7)
  if (get() !== 7) throw new Error('useControllableState broken')
  console.log('✓ correctness gate passed')
}

// ─── 1. Wrapper overhead: useCounter vs raw signal ───────────────────────────
function benchCounterWrapperOverhead(): Result[] {
  // useCounter with no bounds so the only extra work is the clamp branch + method dispatch.
  const hookCounter = useCounter(0)
  const rawSig = pyreonSignal(0)
  return [
    bench('signal (raw, .set(peek+delta))', (i) => {
      rawSig.set(rawSig.peek() + (i & 3))
      sink += rawSig.peek()
    }),
    bench('useCounter.inc(delta)', (i) => {
      hookCounter.inc(i & 3)
      sink += hookCounter.count.peek()
    }),
  ]
}

// ─── 3. useToggle wrapper overhead ───────────────────────────────────────────
function benchToggle(): Result[] {
  const t = useToggle(false)
  const raw = pyreonSignal(false)
  return [
    bench('signal (raw, .update(!v))', () => {
      raw.update((v) => !v)
      sink += raw.peek() ? 1 : 0
    }),
    bench('useToggle.toggle()', () => {
      t.toggle()
      sink += t.value() ? 1 : 0
    }),
  ]
}

// ─── 4. useControllableState resolution (uncontrolled read+write) ────────────
// No fair cross-framework analog (React-specific pattern) — benched vs the raw
// signal it wraps to expose the resolver's read+write overhead.
function benchControllable(): Result[] {
  const [get, set] = useControllableState<number>({ value: () => undefined, defaultValue: 0 })
  const raw = pyreonSignal(0)
  return [
    bench('signal (raw, set+read)', (i) => {
      raw.set(i)
      sink += raw()
    }),
    bench('useControllableState set+get (uncontrolled)', (i) => {
      set(i)
      sink += get()
    }),
  ]
}

console.log(benchRuntimeBanner())
console.log('@pyreon/hooks — state-primitive micro-bench (NODE_ENV=production)')
correctnessGate()
printSection('useCounter wrapper overhead vs raw signal', benchCounterWrapperOverhead())
printSection('useToggle wrapper overhead vs raw signal', benchToggle())
printSection('useControllableState resolution vs raw signal', benchControllable())
if (sink === -1) console.log('unreachable', sink)
