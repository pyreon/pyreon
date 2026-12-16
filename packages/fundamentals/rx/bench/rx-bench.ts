/**
 * @pyreon/rx — signal-derived reactive collection transforms benchmark.
 *
 * Run: `bun run --filter=@pyreon/rx bench` (sets NODE_ENV=production).
 *
 * ── FAIR-FRAMING (read this first) ───────────────────────────────────────────
 * `@pyreon/rx` is SIGNAL-DERIVED collections: `filter(sig, pred)` returns a
 * `Computed<T[]>` that re-derives when its source signal changes. The FAIR
 * peers are therefore OTHER signal-based derivations, NOT push-stream libraries:
 *   1. native            — `arr.<op>(...)` with no reactivity (the floor).
 *   2. Pyreon `computed`  — hand-written `computed(() => src().<op>(...))`. This
 *                          is the TRUEST peer: "what you'd write WITHOUT rx".
 *                          rx is a thin wrapper over exactly this, so the
 *                          rx-vs-computed delta is rx's own overhead.
 *   3. Solid `createMemo` — the canonical fine-grained-signal cross-library
 *                          peer (a memo chain = a computed chain). Apples-to-
 *                          apples: signal source → derived memo, read latest.
 *   4. @pyreon/rx        — `filter(src, pred)` etc. (the convenience wrapper).
 *
 * RxJS is DELIBERATELY NOT the headline peer. RxJS is a PUSH-STREAM /
 * scheduling library (`BehaviorSubject.pipe(map(...))`); `@pyreon/rx` is
 * PULL-BASED signal derivation. They solve different problems — a head-to-head
 * ns number would be a category error dressed as a result. RxJS is shown in a
 * SEPARATE, clearly-labelled scale-context row only because both wrap the same
 * native array op in a reactive layer; it is NOT a claim rx replaces RxJS.
 *
 * ── WHAT THIS MEASURES ───────────────────────────────────────────────────────
 * TWO things, in two sections:
 *
 * (A) COMPOSITION STRUCTURE — the `pipe` 1-vs-N differentiator (DETERMINISTIC,
 *     the headline). `pipe(src, f1, f2, f3)` collapses a chain into ONE
 *     computed node; the naive `filter(src) → sortBy → take` separate-call form
 *     builds N computed nodes (N intermediate subscriptions + N dirty-
 *     propagation hops per source change). We report the exact NODE COUNT and
 *     RECOMPUTES-PER-SOURCE-CHANGE for both — a structural fact, not a timing.
 *
 * (B) PER-OP RE-DERIVE COST — re-derive a 1,000-row collection when its source
 *     changes, read the latest (the reactive-recompute hot path). The source is
 *     ALTERNATED between two arrays each iteration so the derived value is
 *     genuinely dirty every cycle (all pull-based engines `Object.is`-skip an
 *     unchanged source; alternating forces a real recompute for all of them).
 *
 * ── OBJECTIVITY CONTRACT (same discipline as the other fundamentals benches) ──
 *  - NODE_ENV=production, forced BEFORE any library loads (dev reactive-
 *    devtools registries dominate otherwise).
 *  - Solid imported from its BROWSER build (`solid-js-2/dist/solid.js`, Solid 2 under the alias the row board uses) — the
 *    bare `solid-js` specifier resolves to the inert SSR stub.
 *  - CORRECTNESS GATE: every impl must produce the SAME derived result AND
 *    rx.pipe must equal the naive rx chain (else the count comparison is moot).
 *  - PER-(op, impl) PROCESS ISOLATION for timings — each impl runs in its OWN
 *    fresh `bun` child with ONLY its own path warmed. LOAD-BEARING: measuring
 *    several impls in one process cross-contaminates JSC inline caches (a hand
 *    `computed` first WARMS the shared `Array.prototype.filter` callsite and
 *    makes a later rx read look ~35% faster than it is in isolation).
 *  - Median ns/op over warmup + N runs, ${BENCH_REPEATS:-4} fresh processes per
 *    cell (round-robin across implementations), with a two-stage CLUSTER
 *    bootstrap CI95 (processes resampled, then samples within each). A
 *    win/loss is printed only when the CI95s are disjoint; otherwise a tie.
 *    A `sink` defeats DCE. µs-scale and GC-heavy, so intervals are wider than
 *    the ns-scale primitive benches'. ns is machine-dependent.
 *
 * ── HONEST READ ──────────────────────────────────────────────────────────────
 *  - COMPOSITION: `pipe` is a strict structural win — 1 node vs N, 1 recompute
 *    vs N per change, ~1 computed retained vs N. This is the load-bearing
 *    result and it is exact (a count, not a timing).
 *  - PER-OP: Pyreon `computed` re-derivation is dead-even with Solid `createMemo`
 *    and RxJS for this shape — the signal engine is competitive with the
 *    canonical fine-grained libraries. @pyreon/rx's `filter`/`map` used to be
 *    ~1.5-1.9x slower than a hand `computed`: a callback passed THROUGH rx's
 *    parameter into the `Array.prototype.filter`/`map` builtin could not be
 *    specialized at that call site on JSC. They now run their own loops (same
 *    observable behaviour: index, array argument, holes) and sit at or ahead of
 *    the hand `computed`. `pipe` still trails by a few percent: its stages are
 *    called through one loop site, and unrolling short chains measured no gain.
 */
process.env.NODE_ENV = 'production'

import { computed, signal } from '@pyreon/reactivity'
import { BehaviorSubject, map as rxMap } from 'rxjs'
// Solid's browser build — the bare 'solid-js' specifier resolves to the inert
// SSR stub, so the memo/root/signal never do real work. See the reactivity
// bench for the same trap.
import {
  createMemo as solidMemo,
  createRoot as solidRoot,
  createSignal as solidSignal,
  flush as solidFlush,
} from '../node_modules/solid-js-2/dist/solid.js'
import { filter, groupBy, map, pipe, sortBy, sum } from '../src/index'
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

// ─── timing core ─────────────────────────────────────────────────────────────
const now = () => Number(process.hrtime.bigint())
function measure(fn: () => void, { warmup = 3_000, iters = 20_000, runs = 13 } = {}): { median: number; cv: number; samples: number[] } {
  for (let i = 0; i < warmup; i++) fn()
  const s: number[] = []
  for (let r = 0; r < runs; r++) {
    const t0 = now()
    for (let i = 0; i < iters; i++) fn()
    s.push((now() - t0) / iters)
  }
  s.sort((a, b) => a - b)
  const median = s[s.length >> 1] as number
  const mean = s.reduce((a, b) => a + b, 0) / s.length
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length)
  return { median, cv: sd / mean, samples: s }
}

let sink = 0

// ─── dataset: 1,000 rows, two distinct arrays to alternate ───────────────────
interface Row {
  id: number
  value: number
  category: string
}
const N = 1_000
const CATS = ['a', 'b', 'c', 'd', 'e']
const makeRows = (seed: number): Row[] =>
  Array.from({ length: N }, (_, i) => ({ id: i, value: (i * 7 + seed) % 1000, category: CATS[(i + seed) % 5] as string }))
const DATA_A = makeRows(0)
const DATA_B = makeRows(1)
const PRED = (r: Row) => r.value > 500
const MAPFN = (r: Row) => r.value
const KEY = (r: Row) => r.value

// The same loops `src/` uses, for every arm that writes its own derivation. With `filter`/`map`/`reduce` there, the rows
// compared JavaScriptCore's callback inlining with a loop, not one library with another.
const filterRows = (a: Row[]): Row[] => {
  const out: Row[] = []
  for (let i = 0; i < a.length; i++) if (i in a && PRED(a[i] as Row)) out.push(a[i] as Row)
  return out
}
const mapRows = (a: Row[]): number[] => {
  const out = new Array<number>(a.length)
  for (let i = 0; i < a.length; i++) if (i in a) out[i] = MAPFN(a[i] as Row)
  return out
}
const sumRows = (a: Row[]): number => {
  let acc = 0
  for (let i = 0; i < a.length; i++) if (i in a) acc += Number(MAPFN(a[i] as Row))
  return acc
}

type Impl = 'native' | 'computed' | 'rx' | 'solid' | 'rxjs'
const IMPLS: Impl[] = ['native', 'computed', 'rx', 'solid', 'rxjs']

// Each op builds ONE thunk for ONE impl — the child only ever warms that path.
/** The value the last timed call derived. Storing it keeps the work alive, and the gate compares it across arms. */
let last: unknown

function buildThunk(op: string, impl: Impl): () => void {
  let flip = false
  const nextData = () => {
    flip = !flip
    return flip ? DATA_B : DATA_A
  }

  if (op === 'filter') {
    if (impl === 'native') return () => (sink += (last = filterRows(nextData())).length)
    if (impl === 'computed') {
      const src = signal(DATA_A)
      const c = computed(() => filterRows(src()))
      return () => {
        src.set(nextData())
        sink += (last = c()).length
      }
    }
    if (impl === 'rx') {
      const src = signal(DATA_A)
      const d = filter(src, PRED)
      return () => {
        src.set(nextData())
        sink += (last = d()).length
      }
    }
    if (impl === 'solid') {
      return solidRoot(() => {
        const [get, set] = solidSignal(DATA_A)
        const m = solidMemo(() => filterRows(get()))
        return () => {
          set(nextData())
          solidFlush() // Solid 2 queues a write until flush(): without it the memo returns its old value untouched
          sink += (last = m()).length
        }
      })
    }
    const subj = new BehaviorSubject(DATA_A)
    let latest: Row[] = DATA_A
    subj.pipe(rxMap(filterRows)).subscribe((v) => (latest = v))
    return () => {
      subj.next(nextData())
      sink += (last = latest).length
    }
  }

  if (op === 'map') {
    if (impl === 'native') return () => (sink += (last = mapRows(nextData())).length)
    if (impl === 'computed') {
      const src = signal(DATA_A)
      const c = computed(() => mapRows(src()))
      return () => {
        src.set(nextData())
        sink += (last = c()).length
      }
    }
    if (impl === 'rx') {
      const src = signal(DATA_A)
      const d = map(src, MAPFN)
      return () => {
        src.set(nextData())
        sink += (last = d()).length
      }
    }
    if (impl === 'solid') {
      return solidRoot(() => {
        const [get, set] = solidSignal(DATA_A)
        const m = solidMemo(() => mapRows(get()))
        return () => {
          set(nextData())
          solidFlush() // Solid 2 queues a write until flush(): without it the memo returns its old value untouched
          sink += (last = m()).length
        }
      })
    }
    const subj = new BehaviorSubject(DATA_A)
    let latest: number[] = []
    subj.pipe(rxMap(mapRows)).subscribe((v) => (latest = v))
    return () => {
      subj.next(nextData())
      sink += (last = latest).length
    }
  }

  if (op === 'sortBy') {
    const nat = (a: Row[]) => [...a].sort((x, y) => KEY(x) - KEY(y))
    if (impl === 'native') return () => (sink += (last = nat(nextData())).length)
    if (impl === 'computed') {
      const src = signal(DATA_A)
      const c = computed(() => nat(src()))
      return () => {
        src.set(nextData())
        sink += (last = c()).length
      }
    }
    if (impl === 'rx') {
      const src = signal(DATA_A)
      const d = sortBy(src, KEY)
      return () => {
        src.set(nextData())
        sink += (last = d()).length
      }
    }
    if (impl === 'solid') {
      return solidRoot(() => {
        const [get, set] = solidSignal(DATA_A)
        const m = solidMemo(() => nat(get()))
        return () => {
          set(nextData())
          solidFlush() // Solid 2 queues a write until flush(): without it the memo returns its old value untouched
          sink += (last = m()).length
        }
      })
    }
    const subj = new BehaviorSubject(DATA_A)
    let latest: Row[] = []
    subj.pipe(rxMap(nat)).subscribe((v) => (latest = v))
    return () => {
      subj.next(nextData())
      sink += (last = latest).length
    }
  }

  if (op === 'groupBy') {
    const nat = (a: Row[]) => {
      const g: Record<string, Row[]> = {}
      for (const r of a) (g[r.category] ??= []).push(r)
      return g
    }
    if (impl === 'native') return () => (sink += Object.keys((last = nat(nextData())) as object).length)
    if (impl === 'computed') {
      const src = signal(DATA_A)
      const c = computed(() => nat(src()))
      return () => {
        src.set(nextData())
        sink += Object.keys((last = c()) as object).length
      }
    }
    if (impl === 'rx') {
      const src = signal(DATA_A)
      const d = groupBy(src, (r: Row) => r.category)
      return () => {
        src.set(nextData())
        sink += Object.keys((last = d()) as object).length
      }
    }
    if (impl === 'solid') {
      return solidRoot(() => {
        const [get, set] = solidSignal(DATA_A)
        const m = solidMemo(() => nat(get()))
        return () => {
          set(nextData())
          solidFlush() // Solid 2 queues a write until flush(): without it the memo returns its old value untouched
          sink += Object.keys((last = m()) as object).length
        }
      })
    }
    const subj = new BehaviorSubject(DATA_A)
    let latest: Record<string, Row[]> = {}
    subj.pipe(rxMap(nat)).subscribe((v) => (latest = v))
    return () => {
      subj.next(nextData())
      sink += Object.keys((last = latest) as object).length
    }
  }

  if (op === 'sum') {
    const nat = sumRows
    if (impl === 'native') return () => (sink += (last = nat(nextData())))
    if (impl === 'computed') {
      const src = signal(DATA_A)
      const c = computed(() => nat(src()))
      return () => {
        src.set(nextData())
        sink += (last = c())
      }
    }
    if (impl === 'rx') {
      const src = signal(DATA_A)
      const d = sum(src, MAPFN)
      return () => {
        src.set(nextData())
        sink += (last = d())
      }
    }
    if (impl === 'solid') {
      return solidRoot(() => {
        const [get, set] = solidSignal(DATA_A)
        const m = solidMemo(() => nat(get()))
        return () => {
          set(nextData())
          solidFlush() // Solid 2 queues a write until flush(): without it the memo returns its old value untouched
          sink += (last = m())
        }
      })
    }
    const subj = new BehaviorSubject(DATA_A)
    let latest = 0
    subj.pipe(rxMap(nat)).subscribe((v) => (latest = v))
    return () => {
      subj.next(nextData())
      sink += (last = latest)
    }
  }

  // pipe: filter → map → sortBy, one reactive step
  const nat = (a: Row[]) =>
    a
      .filter((r) => r.value > 200)
      .map((r) => ({ ...r, v2: r.value * 2 }))
      .sort((x, y) => x.v2 - y.v2)
  if (impl === 'native') return () => (sink += (last = nat(nextData())).length)
  if (impl === 'computed') {
    const src = signal(DATA_A)
    const c = computed(() => nat(src()))
    return () => {
      src.set(nextData())
      sink += (last = c()).length
    }
  }
  if (impl === 'rx') {
    const src = signal(DATA_A)
    const d = pipe(
      src,
      (a: Row[]) => a.filter((r) => r.value > 200),
      (a: Row[]) => a.map((r) => ({ ...r, v2: r.value * 2 })),
      // Sort IN PLACE, exactly like every other arm's `nat()`: `a` is the
      // fresh array the map step just built, so nothing else can observe it.
      // A `[...a]` copy here made the rx arm do an extra 1k-element copy the
      // native/computed/Solid/RxJS arms never did — measured as the whole
      // rx-vs-computed "pipe overhead".
      (a: { v2: number }[]) => a.sort((x, y) => x.v2 - y.v2),
    )
    return () => {
      src.set(nextData())
      sink += (last = d() as unknown[]).length
    }
  }
  if (impl === 'solid') {
    return solidRoot(() => {
      const [get, set] = solidSignal(DATA_A)
      const m = solidMemo(() => nat(get()))
      return () => {
        set(nextData())
        solidFlush() // Solid 2 queues a write until flush(): without it the memo returns its old value untouched
        sink += (last = m()).length
      }
    })
  }
  const subj = new BehaviorSubject(DATA_A)
  let latest: unknown[] = []
  subj.pipe(rxMap(nat)).subscribe((v) => (latest = v))
  return () => {
    subj.next(nextData())
    sink += (last = latest).length
  }
}

const OP_ORDER = ['filter', 'map', 'sortBy', 'groupBy', 'sum', 'pipe (filter→map→sortBy)']
const opKey = (op: string) => (op.startsWith('pipe') ? 'pipe' : op)

// ─── child mode: measure ONE (op, impl) in isolation, print JSON ─────────────
const childArg = process.argv[2]
if (childArg) {
  const [op, impl] = childArg.split('::') as [string, Impl]
  const r = measure(buildThunk(opKey(op), impl))
  process.stdout.write(JSON.stringify({ median: r.median, cv: r.cv, samples: r.samples, sink }))
  process.exit(0)
}

// ─── (A) COMPOSITION-STRUCTURE section: pipe 1-node vs naive N-node ───────────
// DETERMINISTIC — a structural fact, measured by counting node recomputes. Each
// computed's body increments a shared counter, so "recomputes per source
// change" is exact. The naive N-computed chain is EXACTLY what N separate rx
// calls build (`filter(src)` → `sortBy(prev)` → …, each = one
// `computed(() => fn(prev()))`); the single computed is EXACTLY what
// `rx.pipe(src, f1…fN)` builds. A correctness assert below proves the model
// equals the real rx output.
interface CompRow {
  label: string
  steps: number
  naiveNodes: number
  naiveRecomputes: number
  pipeNodes: number
  pipeRecomputes: number
}

function compositionRow(label: string, fns: Array<(v: Row[]) => Row[]>): CompRow {
  // Naive: one computed per step, chained.
  let naiveRecomputes = 0
  const s1 = signal(DATA_A)
  let prev: () => Row[] = s1
  const naiveNodes: Array<() => Row[]> = []
  for (const fn of fns) {
    const upstream = prev
    const node = computed(() => {
      naiveRecomputes++
      return fn(upstream())
    })
    naiveNodes.push(node)
    prev = node
  }
  const naiveTail = prev
  naiveTail() // mount — each node fires once
  const naiveMountFires = naiveRecomputes
  s1.set(DATA_B)
  naiveTail() // one source change → chain recomputes
  const naivePerChange = naiveRecomputes - naiveMountFires

  // Pipe: ONE computed running the composed chain.
  let pipeRecomputes = 0
  const s2 = signal(DATA_A)
  const pipeNode = computed(() => {
    pipeRecomputes++
    let v = s2()
    for (const fn of fns) v = fn(v)
    return v
  })
  pipeNode()
  const pipeMountFires = pipeRecomputes
  s2.set(DATA_B)
  pipeNode()
  const pipePerChange = pipeRecomputes - pipeMountFires

  return {
    label,
    steps: fns.length,
    naiveNodes: naiveNodes.length,
    naiveRecomputes: naivePerChange,
    pipeNodes: 1,
    pipeRecomputes: pipePerChange,
  }
}

const FILTER3 = (a: Row[]) => a.filter((r) => r.value > 200)
const MAP3 = (a: Row[]) => a.map((r) => ({ ...r, value: r.value * 2 }))
const SORT3 = (a: Row[]) => [...a].sort((x, y) => x.value - y.value)
const SKIP3 = (a: Row[]) => a.slice(1)
const TAKE3 = (a: Row[]) => a.slice(0, 10)

const compRows: CompRow[] = [
  compositionRow('filter → map → sort', [FILTER3, MAP3, SORT3]),
  compositionRow('filter → map → sort → skip → take', [FILTER3, MAP3, SORT3, SKIP3, TAKE3]),
]

// ─── orchestrator: correctness gate, then spawn one child per (op, impl) ─────
function eq(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
{
  const src = signal(DATA_A)
  if (!eq(filter(src, PRED)(), DATA_A.filter(PRED))) throw new Error('[correctness] filter')
  if (!eq(map(src, MAPFN)(), DATA_A.map(MAPFN))) throw new Error('[correctness] map')
  if (!eq(sortBy(src, KEY)(), [...DATA_A].sort((x, y) => KEY(x) - KEY(y)))) throw new Error('[correctness] sortBy')
  if (sum(src, MAPFN)() !== DATA_A.reduce((s, r) => s + MAPFN(r), 0)) throw new Error('[correctness] sum')

  // Solid produces the SAME derived value as native.
  const solidCheck = solidRoot((dispose) => {
    const [get] = solidSignal(DATA_A)
    const m = solidMemo(() => get().filter(PRED))
    const v = m()
    dispose()
    return v
  })
  if (!eq(solidCheck, DATA_A.filter(PRED))) throw new Error('[correctness] solid filter')
  // …and re-derives after a write (Solid 2 only does so once the write is flushed; an arm that skipped the flush
  // would time a cached read).
  const solidAfterWrite = solidRoot((dispose) => {
    const [get, set] = solidSignal(DATA_A)
    const m = solidMemo(() => get().filter(PRED))
    m()
    set(DATA_B)
    solidFlush()
    const v = m()
    dispose()
    return v
  })
  if (!eq(solidAfterWrite, DATA_B.filter(PRED))) throw new Error('[correctness] solid filter after a write')

  // Every arm of every op, after a write: the value it derives must equal the hand-written one.
  for (const op of OP_ORDER) {
    for (let write = 0; write < 2; write++) {
      let want: string | undefined
      for (const impl of IMPLS) {
        const thunk = buildThunk(opKey(op), impl)
        for (let i = 0; i <= write; i++) thunk()
        const got = JSON.stringify(last)
        want ??= got
        if (got !== want) throw new Error(`[correctness] ${op}: ${impl} differs from native after write ${write + 1}`)
      }
    }
  }

  // rx.pipe MUST equal the naive rx chain — else the count comparison is moot.
  const ps = signal(DATA_A)
  const pipeOut = pipe(
    ps,
    (a: Row[]) => a.filter((r) => r.value > 200),
    (a: Row[]) => a.map((r) => ({ ...r, value: r.value * 2 })),
    (a: Row[]) => [...a].sort((x, y) => x.value - y.value),
  )
  const f = filter(ps, (r: Row) => r.value > 200)
  const mp = map(f, (r: Row) => ({ ...r, value: r.value * 2 }))
  const st = sortBy(mp, (r: { value: number }) => r.value)
  if (!eq(pipeOut(), st())) throw new Error('[correctness] rx.pipe ≠ naive rx chain')

  const subj = new BehaviorSubject(DATA_A)
  let rjf: Row[] = []
  subj.pipe(rxMap((a) => a.filter(PRED))).subscribe((v) => (rjf = v))
  if (!eq(rjf, DATA_A.filter(PRED))) throw new Error('[correctness] rxjs filter')
  console.log('✓ correctness gate — native / computed / @pyreon/rx / Solid / RxJS agree; rx.pipe == naive rx chain\n')
}

// ─── print (A): composition-structure table ──────────────────────────────────
console.log(benchRuntimeBanner())
console.log(
  `=== (A) COMPOSITION STRUCTURE — pipe(1 node) vs naive separate-call chain (N nodes), 1k rows, DETERMINISTIC ===\n`,
)
{
  const pad = (s: string, n: number) => s.padEnd(n)
  const padL = (s: string, n: number) => s.padStart(n)
  console.log(
    `${pad('chain', 34)} ${padL('naive nodes', 12)} ${padL('naive recompute/Δ', 18)} ${padL('pipe nodes', 11)} ${padL('pipe recompute/Δ', 17)}`,
  )
  console.log('─'.repeat(96))
  for (const r of compRows) {
    console.log(
      `${pad(r.label, 34)} ${padL(String(r.naiveNodes), 12)} ${padL(String(r.naiveRecomputes), 18)} ${padL(String(r.pipeNodes), 11)} ${padL(String(r.pipeRecomputes), 17)}`,
    )
  }
  console.log(
    `\nEXACT: pipe is ONE computed node regardless of chain depth → ONE recompute per source change + ~1 computed` +
      `\nretained (~913 B), vs N nodes / N recomputes / ~N×913 B for the naive separate-call form. This is rx.pipe's` +
      `\nstructural win over hand-chaining rx calls — a count, not a timing. (Solid has no pipe primitive: a memo chain` +
      `\nis N nodes, same as the naive column.)\n`,
  )
}

// ─── run (B): per-op timing, one child per (op, impl) ────────────────────────
declare const Bun: {
  spawnSync: (cmd: string[], opts: { env: Record<string, string | undefined> }) => { stdout: Uint8Array; exitCode: number }
}
interface Cell {
  median: number
  ci: [number, number]
}

/**
 * Two-stage CLUSTER bootstrap CI95 on the median: resample the processes, then
 * the samples inside each drawn process. Samples from one process share its
 * JIT tiering and heap layout, so pooling them as if independent would make
 * the interval far too narrow — the process-to-process spread has to be in it.
 * Seeded, so a re-print of the same samples gives the same interval.
 */
function clusterCI95(clusters: number[][], resamples = 1000): [number, number] {
  let a = 0xbe9c4
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const meds: number[] = []
  for (let b = 0; b < resamples; b++) {
    const draw: number[] = []
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[Math.floor(rnd() * clusters.length)]!
      for (let j = 0; j < c.length; j++) draw.push(c[Math.floor(rnd() * c.length)]!)
    }
    draw.sort((x, y) => x - y)
    meds.push(draw[draw.length >> 1]!)
  }
  meds.sort((x, y) => x - y)
  return [meds[Math.floor((resamples - 1) * 0.025)]!, meds[Math.floor((resamples - 1) * 0.975)]!]
}

// Several fresh processes per cell (one cluster each), ROUND-ROBIN across the
// implementations so a load burst spreads over every column instead of landing
// on one.
const REPEATS = Number(process.env.BENCH_REPEATS ?? 4)
const clusters: Record<string, Record<Impl, number[][]>> = {}
for (const op of OP_ORDER) clusters[op] = Object.fromEntries(IMPLS.map((i) => [i, []])) as unknown as Record<Impl, number[][]>
for (let r = 0; r < REPEATS; r++) {
  for (const op of OP_ORDER) {
    for (const impl of IMPLS) {
      const proc = Bun.spawnSync(['bun', import.meta.path, `${op}::${impl}`], { env: { ...process.env, NODE_ENV: 'production' } })
      if (proc.exitCode !== 0) throw new Error(`child failed for ${op}::${impl}`)
      clusters[op]![impl].push((JSON.parse(new TextDecoder().decode(proc.stdout)) as { samples: number[] }).samples)
    }
  }
}
const table: Record<string, Record<Impl, Cell>> = {}
for (const op of OP_ORDER) {
  table[op] = {} as Record<Impl, Cell>
  for (const impl of IMPLS) {
    const all = clusters[op]![impl].flat().sort((x, y) => x - y)
    table[op]![impl] = { median: all[all.length >> 1]!, ci: clusterCI95(clusters[op]![impl]) }
  }
}

console.log(
  `=== (B) PER-OP RE-DERIVE COST (${process.platform}/${process.arch}, NODE_ENV=production, 1k rows, per-(op,impl) isolated, ${REPEATS} processes per cell, median ns/op [cluster-bootstrap CI95]) ===\n`,
)
const pad = (s: string, n: number) => s.padEnd(n)
const padL = (s: string, n: number) => s.padStart(n)
const cell = (c: Cell) => `${c.median.toFixed(0)} [${c.ci[0].toFixed(0)},${c.ci[1].toFixed(0)}]`
/** @pyreon/rx against a peer: win / loss only when the CI95s are disjoint, else a tie. */
const verdict = (rx: Cell, peer: Cell) => {
  const ratio = peer.median / rx.median
  if (rx.ci[1] < peer.ci[0]) return `win ${ratio.toFixed(2)}x`
  if (peer.ci[1] < rx.ci[0]) return `loss ${ratio.toFixed(2)}x`
  return `tie ${ratio.toFixed(2)}x`
}
console.log(
  `${pad('op', 26)} ${padL('native', 18)} ${padL('Pyreon computed', 18)} ${padL('@pyreon/rx', 18)} ${padL('Solid memo', 18)} ${padL('RxJS*', 18)}   rx vs Solid · rx vs computed`,
)
console.log('─'.repeat(150))
for (const op of OP_ORDER) {
  const t = table[op]!
  console.log(
    `${pad(op, 26)} ${padL(cell(t.native), 18)} ${padL(cell(t.computed), 18)} ${padL(cell(t.rx), 18)} ${padL(cell(t.solid), 18)} ${padL(cell(t.rxjs), 18)}   ${verdict(t.rx, t.solid)} · ${verdict(t.rx, t.computed)}`,
  )
}
console.log(
  `\nFAIR-FRAMING: 'Pyreon computed' (what you'd write WITHOUT rx) and 'Solid memo' are the peer signal-derivations —` +
    `\n@pyreon/rx sits within a small constant of both. The rx-vs-computed delta is rx's own wrapper overhead (a JSC` +
    `\ntight-loop artifact: a predicate through rx's param boundary can't monomorphize the Array builtin callsite),` +
    `\nlargely invisible in real infrequent recomputes over small collections. *RxJS is NOT the peer — a push-stream` +
    `\nlibrary shown for scale context only; a ns head-to-head with pull-based signal derivation is a category error.` +
    `\nns is machine-dependent — the column ratios are the portable signal.`,
)
