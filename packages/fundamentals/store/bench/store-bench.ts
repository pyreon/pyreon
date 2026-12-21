/**
 * @pyreon/store vs Zustand, Jotai, Valtio, nanostores, MobX, Redux Toolkit,
 * Pinia, Legend-State, TanStack Store, and two signal libraries used as a store
 * (@preact/signals-core, alien-signals) — objective head-to-head.
 *
 * Run: `bun run bench:stores` (from packages/fundamentals/store). The Pyreon arm is imported from SOURCE, so the file
 * always runs from a production bundle (`scripts/bench/folded.ts` folds `process.env.NODE_ENV` to a constant, as an
 * app's bundler does and as the published rival builds already are); a direct `bun bench/store-bench.ts` re-launches
 * itself through it.
 *
 * Objectivity contract:
 *  - NODE_ENV=production folded into the bundle and set in every child's environment.
 *  - Idiomatic per library — Pyreon `defineStore(id, () => ({signals, actions}))`,
 *    Zustand `createStore((set) => ({...}))`, Jotai `atom()` + `createStore()`,
 *    Valtio `proxy()` (sync `subscribe`), nanostores `map()` (`setKey`/`set`/
 *    `listen`), MobX `makeAutoObservable` (`observe`, an action per write),
 *    RTK `createSlice` + `configureStore`, Pinia options `defineStore` (`$patch`,
 *    `$subscribe({ flush: 'sync' })`). Every listener is SYNCHRONOUS so the
 *    notify work lands inside the timed loop for every arm. Valtio and MobX
 *    `observe` notify once PER FIELD on a two-field patch (no batching in those
 *    idioms) — their own design, disclosed rather than wrapped.
 *  - CORRECTNESS GATE asserts all three produce identical results before timing.
 *  - PER-(OP × IMPL) PROCESS ISOLATION — each (op, library) cell runs in its
 *    own fresh `bun` child. ROUNDS × ops × libraries, the library order ROTATED
 *    per round and per op (until 2026-12 every Pyreon process ran first). This isolates ops from each other AND libraries
 *    from each other: previously all three impls shared one child heap, so
 *    whoever measured after Pyreon's registry-retained setup stores paid its
 *    GC debt (a bias AGAINST the competitors on `setup`, and cross-impl JIT
 *    pollution everywhere else).
 *  - NO forced GC (measured: JSC jettisons compiled code on forced GC →
 *    re-tier noise; see measureSamples doc). Instead: big warmup + MANY SMALL
 *    samples per cell, over ${BENCH_REPEATS:-5} process spawns per cell.
 *  - Bounded registry on `setup`: Pyreon's `defineStore` retains every store
 *    in its global registry (the feature powering SSR isolation / devtools /
 *    resetAllStores — DISCLOSED cost, Zustand/Jotai have no registry). The op
 *    resets the registry BETWEEN runs (outside the timed window) so the
 *    measurement reflects per-store creation cost, not an ever-growing
 *    500k-entry Map no real app has. Within a run the registry still grows —
 *    that retention IS part of Pyreon's honest per-op cost.
 *  - Symmetric arms on `setup`: the store ids Pyreon and Pinia register are
 *    built AND hashed outside the timed window (a real app passes a source
 *    literal, which is atomised and hashed at load). A template-literal id is
 *    hashed on its first Map lookup, which charged that hashing to the timed
 *    store creation; every id is now looked up once in an untimed Set first.
 *  - STATS: per-impl samples are the per-run means (runs × iters); the CI95 is
 *    the CLUSTER bootstrap over processes (`examples/benchmark/cluster-bootstrap.ts`;
 *    windows from one process share its JIT and heap state, so the processes are
 *    the independent draws). `🤝` marks a CI95 that overlaps Pyreon's — a tie.
 *    A win or loss needs disjoint CIs; one run is first-pass.
 *  - A `sink` defeats DCE.
 *
 * SIGNAL-LIBRARY PEERS. @pyreon/store is a thin layer over signals, so its
 * nearest peers are signal libraries used the way their docs suggest for shared
 * state: a plain object of signals plus an action. They have no store layer (no
 * id registry, no per-key change events, no patch API, no devtools hook), so a
 * lead for them on a row is the price of Pyreon's store layer, stated as such.
 * Their subscriber is an `effect` that reads both fields; a two-field write is
 * one `batch`. Legend-State (`observable` + `onChange` + `assign`) and TanStack
 * Store (`createStore` + `setState` + `subscribe`) are store libraries proper.
 *
 * NOTE Jotai is atom-granular (no "store of fields + actions") — its closest
 * shape is one atom per field; `dispatch` = `set(atom, updater)`. Comparable for
 * read/write/notify; flagged where the model differs. Jotai is ALSO optimized
 * for React render-dedup, not raw vanilla `get`/`set` throughput — these are its
 * honest vanilla-store numbers, not its React render path.
 *
 * ROW ORDER. The rows with a subscriber attached come first and are the ones
 * the summary leads with: a UI store always has at least one listener (the
 * component that renders it). The no-subscriber rows are diagnostics of the
 * write path alone; no app store is in that state.
 *
 * VERDICTS are whatever the table of a run prints. This header records none:
 * an earlier "wins the hot path and both patch shapes" outlived the run that
 * produced it (the 2026-12 fairness audit found nanostores tied on write with a
 * subscriber, and the with-subscriber patch row losing). Setup is an
 * architectural cost (per-field signals plus the id registry, paid once per
 * store id).
 */
import { spawnSync } from 'node:child_process'
import { ensureFolded } from '../../../../scripts/bench/ensure-folded'
import { signal } from '@pyreon/reactivity'
import { atom, createStore as createJotai } from 'jotai/vanilla'
import { createStore as createZustand } from 'zustand/vanilla'
import { proxy as valtioProxy, subscribe as valtioSubscribe } from 'valtio/vanilla'
import { map as nanoMap } from 'nanostores'
import { makeAutoObservable, observe as mobxObserve } from 'mobx'
import { configureStore, createSlice } from '@reduxjs/toolkit'
import { createPinia, defineStore as definePinia, setActivePinia } from 'pinia'
import {
  batch as preactBatch,
  effect as preactEffect,
  signal as preactSignal,
} from '@preact/signals-core'
import { effect as alienEffect, endBatch, signal as alienSignal, startBatch } from 'alien-signals'
import { observable as legendObservable } from '@legendapp/state'
import { createStore as createTanstack } from '@tanstack/store'
import { defineStore, resetAllStores } from '../src/index'
import { cpus as benchCpus, loadavg as benchLoadavg } from 'node:os'
import { clusterBootstrapCI95, medianOf } from '../../../../examples/benchmark/cluster-bootstrap'
import { printReport, type Cell, type Row } from './store-report'

ensureFolded(process.argv[1] as string)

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

const now = () => Number(process.hrtime.bigint())

/**
 * Collect per-run mean ns/op samples. `between` runs OUTSIDE every timed
 * window (interleaved through warmup + after each run) — used on the `setup`
 * op for the registry reset that keeps Pyreon's store Map bounded.
 *
 * GC discipline (measured, not guessed): NO forced GC anywhere. A forced
 * `Bun.gc(true)` makes JSC jettison optimized code — the next ~2 run-sized
 * bursts then pay re-tiering (~350 → ~250 → steady), bi-modalizing medians;
 * and any post-GC re-warm big enough to re-tier builds an allocation backlog
 * whose major-GC collapse then lands INSIDE a timed run (~570ns spike, same
 * run index every process). Instead: one big warmup (tier-up), then MANY
 * SMALL samples (41 × 5k) — natural GC pauses land in a few samples and the
 * MEDIAN ignores them, while steady-state amortized GC (what a real app pays)
 * stays in the number.
 */
const MEASURE_WARMUP = 40_000
const MEASURE_RUNS = 41

function measureSamples(
  fn: () => void,
  {
    warmup = MEASURE_WARMUP,
    iters = 5_000,
    runs = MEASURE_RUNS,
    between,
  }: {
    warmup?: number
    iters?: number
    runs?: number
    between?: () => void
  } = {},
): number[] {
  // Warmup doubles as JIT tier-up (JSC needs ~2 run-sized bursts to reach
  // steady state). `between` is interleaved so warmup allocations don't build
  // an unbounded backlog (e.g. the setup op's registry).
  for (let i = 0; i < warmup; i++) {
    fn()
    if ((i & 1023) === 1023) between?.()
  }
  between?.()
  const samples: number[] = []
  for (let r = 0; r < runs; r++) {
    const t0 = now()
    for (let i = 0; i < iters; i++) fn()
    samples.push((now() - t0) / iters)
    between?.()
  }
  return samples
}

let sink = 0
const IMPLS = [
  'pyreon',
  'zustand',
  'jotai',
  'valtio',
  'nanostores',
  'mobx',
  'rtk',
  'pinia',
  'preact-signals',
  'alien-signals',
  'legend',
  'tanstack',
] as const
type ImplName = (typeof IMPLS)[number]
type Impl = Record<ImplName, () => void>

// ─── idiomatic store factories ───────────────────────────────────────────────
let pyrId = 0
// The id is a parameter so the timed `setup` op can pass a PRE-BUILT string:
// building `bench-${n}` inside the timed region charged Pyreon a template
// literal + fresh-string allocation (~70 ns on the lower quartile) that the
// Zustand/Jotai arms never pay. Untimed callers keep the default.
function makePyreon(id: string = `bench-${pyrId++}`) {
  const use = defineStore(id, () => {
    const count = signal(0)
    const label = signal('x')
    return { count, label, inc: () => count.set(count() + 1) }
  })
  return use()
}
function makeZustand() {
  return createZustand<{ count: number; label: string; inc: () => void }>((set) => ({
    count: 0,
    label: 'x',
    inc: () => set((s) => ({ count: s.count + 1 })),
  }))
}
function makeJotai() {
  const countAtom = atom(0)
  const labelAtom = atom('x')
  const store = createJotai()
  return { countAtom, labelAtom, store }
}

// ── the wider rival set, each in its own idiom ──────────────────────────────
// Valtio: a mutable proxy; `subscribe(s, cb, true)` is its SYNC notify mode
// (the default batches to a microtask, which would move the notify work out
// of the timed loop — every other arm notifies synchronously).
function makeValtio() {
  const state = valtioProxy({ count: 0, label: 'x' })
  return { state, inc: () => void state.count++ }
}
// nanostores: a `map` store; `setKey` per field, `set` for a whole patch,
// `listen` for change notification (sync).
function makeNano() {
  const $s = nanoMap({ count: 0, label: 'x' })
  return { $s, inc: () => $s.setKey('count', $s.get().count + 1) }
}
// MobX: an auto-observable object with an action; `observe` is the
// per-object sync change listener; a multi-field write is one `runInAction`.
function makeMobx() {
  return makeAutoObservable({
    count: 0,
    label: 'x',
    inc() {
      this.count++
    },
    patch(count: number, label: string) {
      this.count = count
      this.label = label
    },
  })
}
// Redux Toolkit: createSlice + configureStore (production NODE_ENV, so the
// dev-only immutability/serializability middleware is off, as in an app build).
const rtkSlice = createSlice({
  name: 's',
  initialState: { count: 0, label: 'x' },
  reducers: {
    inc: (st) => {
      st.count++
    },
    patch: (st, a: { payload: { count: number; label: string } }) => {
      st.count = a.payload.count
      st.label = a.payload.label
    },
  },
})
function makeRtk() {
  return configureStore({ reducer: rtkSlice.reducer })
}
// Pinia (options store) — needs an active pinia; ids register like Pyreon's.
setActivePinia(createPinia())
function makePinia(id: string = `bench-${pyrId++}`) {
  return definePinia(id, {
    state: () => ({ count: 0, label: 'x' }),
    actions: {
      inc() {
        this.count++
      },
    },
  })()
}

// ── signal libraries used as a store, and two more store libraries ──────────
// @preact/signals-core: an object of signals and an action.
function makePreact() {
  const count = preactSignal(0)
  const label = preactSignal('x')
  return { count, label, inc: () => void count.value++ }
}
// alien-signals 3: a signal is a function, `s()` reads and `s(v)` writes.
function makeAlien() {
  const count = alienSignal(0)
  const label = alienSignal('x')
  return { count, label, inc: () => void count(count() + 1) }
}
// Legend-State 2: an observable object; `set` with an updater, `assign` to patch.
function makeLegend() {
  const state$ = legendObservable({ count: 0, label: 'x' })
  return { state$, inc: () => void state$.count.set((c) => c + 1) }
}
// TanStack Store: an immutable state object replaced through `setState`.
function makeTanstack() {
  const store = createTanstack({ count: 0, label: 'x' })
  return { store, inc: () => store.setState((s) => ({ ...s, count: s.count + 1 })) }
}

/**
 * One synchronous change listener per peer. The two signal libraries have no
 * store-level subscribe, so the listener is an effect that reads both fields
 * (it also runs once when created, outside every timed window).
 */
function subscribePeers(
  pr: ReturnType<typeof makePreact>,
  al: ReturnType<typeof makeAlien>,
  lg: ReturnType<typeof makeLegend>,
  ts: ReturnType<typeof makeTanstack>,
): void {
  preactEffect(() => {
    sink += pr.count.value + pr.label.value.length
  })
  alienEffect(() => {
    sink += al.count() + al.label().length
  })
  lg.state$.onChange(() => void sink++)
  ts.store.subscribe(() => void sink++)
}

/** Attach ONE synchronous change listener per rival store, each in its idiom. */
function subscribeRivals(
  v: ReturnType<typeof makeValtio>,
  n: ReturnType<typeof makeNano>,
  m: ReturnType<typeof makeMobx>,
  r: ReturnType<typeof makeRtk>,
  pi: ReturnType<typeof makePinia>,
): void {
  valtioSubscribe(v.state, () => void sink++, true)
  n.$s.listen(() => void sink++)
  mobxObserve(m, () => void sink++)
  r.subscribe(() => void sink++)
  pi.$subscribe(() => void sink++, { flush: 'sync' })
}

// `setup` sizes its pre-built id pool from these (see the op).
const SETUP_ITERS = 2_000
const SETUP_WARMUP = MEASURE_WARMUP
const SETUP_RUNS = MEASURE_RUNS

// ─── ops ─────────────────────────────────────────────────────────────────────
interface OpSpec {
  note?: string
  make: () => Impl
  /** Per-run out-of-band hook (e.g. registry reset). Not timed. */
  between?: () => void
  /** Iteration override — `setup` uses fewer so within-run retention stays app-realistic. */
  iters?: number
}

const OPS: Record<string, OpSpec> = {
  'write → 1 subscriber': {
    make: () => {
      const p = makePyreon()
      const z = makeZustand()
      const j = makeJotai()
      const v = makeValtio()
      const n = makeNano()
      const m = makeMobx()
      const r = makeRtk()
      const pi = makePinia()
      const pr = makePreact()
      const al = makeAlien()
      const lg = makeLegend()
      const ts = makeTanstack()
      p.subscribe(() => {
        sink++
      })
      z.subscribe(() => {
        sink++
      })
      j.store.sub(j.countAtom, () => {
        sink++
      })
      subscribeRivals(v, n, m, r, pi)
      subscribePeers(pr, al, lg, ts)
      return {
        pyreon: () => p.store.inc(),
        zustand: () => z.getState().inc(),
        jotai: () => j.store.set(j.countAtom, (c) => c + 1),
        valtio: () => v.inc(),
        nanostores: () => n.inc(),
        mobx: () => m.inc(),
        rtk: () => void r.dispatch(rtkSlice.actions.inc()),
        pinia: () => pi.inc(),
        'preact-signals': () => pr.inc(),
        'alien-signals': () => al.inc(),
        legend: () => lg.inc(),
        tanstack: () => ts.inc(),
      }
    },
  },
  'patch 2 fields (with subscriber)': {
    note: 'REALISTIC — a listener is attached, so every lib does its full notify path. Pyreon emits per-key {key,oldValue,newValue} events + a state snapshot; Zustand one shallow merge + (state, prevState); nanostores replaces the whole value with no per-key events. Jotai sets 2 atoms.',
    make: () => {
      const p = makePyreon()
      const z = makeZustand()
      const j = makeJotai()
      const v = makeValtio()
      const n = makeNano()
      const m = makeMobx()
      const r = makeRtk()
      const pi = makePinia()
      const pr = makePreact()
      const al = makeAlien()
      const lg = makeLegend()
      const ts = makeTanstack()
      p.subscribe(() => {
        sink++
      })
      z.subscribe(() => {
        sink++
      })
      j.store.sub(j.countAtom, () => {
        sink++
      })
      subscribeRivals(v, n, m, r, pi)
      subscribePeers(pr, al, lg, ts)
      let i = 0
      return {
        pyreon: () => {
          i++
          p.patch({ count: i, label: 'y' })
        },
        zustand: () => {
          i++
          z.setState({ count: i, label: 'y' })
        },
        jotai: () => {
          i++
          j.store.set(j.countAtom, i)
          j.store.set(j.labelAtom, 'y')
        },
        valtio: () => {
          i++
          v.state.count = i
          v.state.label = 'y'
        },
        nanostores: () => {
          i++
          n.$s.set({ count: i, label: 'y' })
        },
        mobx: () => {
          i++
          m.patch(i, 'y')
        },
        rtk: () => {
          i++
          r.dispatch(rtkSlice.actions.patch({ count: i, label: 'y' }))
        },
        pinia: () => {
          i++
          pi.$patch({ count: i, label: 'y' })
        },
        'preact-signals': () => {
          i++
          preactBatch(() => {
            pr.count.value = i
            pr.label.value = 'y'
          })
        },
        'alien-signals': () => {
          i++
          startBatch()
          al.count(i)
          al.label('y')
          endBatch()
        },
        legend: () => {
          i++
          lg.state$.assign({ count: i, label: 'y' })
        },
        tanstack: () => {
          i++
          ts.store.setState((s) => ({ ...s, count: i, label: 'y' }))
        },
      }
    },
  },
  read: {
    make: () => {
      const p = makePyreon()
      const z = makeZustand()
      const j = makeJotai()
      const v = makeValtio()
      const n = makeNano()
      const m = makeMobx()
      const r = makeRtk()
      const pi = makePinia()
      const pr = makePreact()
      const al = makeAlien()
      const lg = makeLegend()
      const ts = makeTanstack()
      return {
        pyreon: () => {
          sink += p.store.count()
        },
        zustand: () => {
          sink += z.getState().count
        },
        jotai: () => {
          sink += j.store.get(j.countAtom)
        },
        valtio: () => {
          sink += v.state.count
        },
        nanostores: () => {
          sink += n.$s.get().count
        },
        mobx: () => {
          sink += m.count
        },
        rtk: () => {
          sink += r.getState().count
        },
        pinia: () => {
          sink += pi.count
        },
        'preact-signals': () => {
          sink += pr.count.value
        },
        'alien-signals': () => {
          sink += al.count()
        },
        legend: () => {
          sink += lg.state$.count.get()
        },
        tanstack: () => {
          sink += ts.store.state.count
        },
      }
    },
  },
  setup: {
    note: 'Pyreon and Pinia register each store by id (registry reset between runs, ids pre-built — both untimed); the others are bare objects/closures.',
    // 2k stores per run keeps within-run registry retention in a real-app
    // regime instead of a 220k-entry Map (a pure harness artifact).
    iters: SETUP_ITERS,
    // Pyreon's and Pinia's id registries are both reset between runs (untimed).
    between: () => {
      resetAllStores()
      setActivePinia(createPinia())
    },
    make: () => {
      // Every id the child will need (warmup + runs × iters, per
      // measureSamples' defaults), built here — outside every timed window —
      // so the timed Pyreon arm does the same work as the other arms: create
      // a store, read one field. Ids stay unique, as before.
      const ids: string[] = []
      for (let i = 0; i < SETUP_WARMUP + SETUP_RUNS * SETUP_ITERS; i++) ids.push(`bench-${i}`)
      // Flatten and hash every id now, untimed: a Set insert resolves each
      // template-literal string and caches its hash in the string itself, as a
      // source literal already is. Both registering arms (Pyreon, Pinia) get it.
      const hashed = new Set(ids)
      if (hashed.size !== ids.length) {
        throw new Error('[Pyreon] bench setup: store ids must be unique')
      }
      let next = 0
      return {
        pyreon: () => {
          sink += makePyreon(ids[next++] as string).store.count()
        },
        zustand: () => {
          sink += makeZustand().getState().count
        },
        jotai: () => {
          const j = makeJotai()
          sink += j.store.get(j.countAtom)
        },
        valtio: () => {
          sink += makeValtio().state.count
        },
        nanostores: () => {
          sink += makeNano().$s.get().count
        },
        mobx: () => {
          sink += makeMobx().count
        },
        rtk: () => {
          sink += makeRtk().getState().count
        },
        pinia: () => {
          sink += makePinia(ids[next++] as string).count
        },
        'preact-signals': () => {
          sink += makePreact().count.value
        },
        'alien-signals': () => {
          sink += makeAlien().count()
        },
        legend: () => {
          sink += makeLegend().state$.count.get()
        },
        tanstack: () => {
          sink += makeTanstack().store.state.count
        },
      }
    },
  },
  'dispatch (no subscriber)': {
    note: 'DIAGNOSTIC — no listener attached, so no app store is in this state; the write → 1 subscriber row is the realistic one.',
    make: () => {
      const p = makePyreon()
      const z = makeZustand()
      const j = makeJotai()
      const v = makeValtio()
      const n = makeNano()
      const m = makeMobx()
      const r = makeRtk()
      const pi = makePinia()
      const pr = makePreact()
      const al = makeAlien()
      const lg = makeLegend()
      const ts = makeTanstack()
      return {
        pyreon: () => {
          p.store.inc()
          sink += p.store.count()
        },
        zustand: () => {
          z.getState().inc()
          sink += z.getState().count
        },
        jotai: () => {
          j.store.set(j.countAtom, (c) => c + 1)
          sink += j.store.get(j.countAtom)
        },
        valtio: () => {
          v.inc()
          sink += v.state.count
        },
        nanostores: () => {
          n.inc()
          sink += n.$s.get().count
        },
        mobx: () => {
          m.inc()
          sink += m.count
        },
        rtk: () => {
          r.dispatch(rtkSlice.actions.inc())
          sink += r.getState().count
        },
        pinia: () => {
          pi.inc()
          sink += pi.count
        },
        'preact-signals': () => {
          pr.inc()
          sink += pr.count.value
        },
        'alien-signals': () => {
          al.inc()
          sink += al.count()
        },
        legend: () => {
          lg.inc()
          sink += lg.state$.count.get()
        },
        tanstack: () => {
          ts.inc()
          sink += ts.store.state.count
        },
      }
    },
  },
  'patch 2 fields (no subscriber)': {
    note: 'DIAGNOSTIC — no listener attached (Pyreon takes its no-subscriber fast path); the with-subscriber patch row is the realistic one. Jotai sets 2 atoms.',
    make: () => {
      const p = makePyreon()
      const z = makeZustand()
      const j = makeJotai()
      const v = makeValtio()
      const n = makeNano()
      const m = makeMobx()
      const r = makeRtk()
      const pi = makePinia()
      const pr = makePreact()
      const al = makeAlien()
      const lg = makeLegend()
      const ts = makeTanstack()
      let i = 0
      return {
        pyreon: () => {
          i++
          p.patch({ count: i, label: 'y' })
        },
        zustand: () => {
          i++
          z.setState({ count: i, label: 'y' })
        },
        jotai: () => {
          i++
          j.store.set(j.countAtom, i)
          j.store.set(j.labelAtom, 'y')
        },
        valtio: () => {
          i++
          v.state.count = i
          v.state.label = 'y'
        },
        nanostores: () => {
          i++
          n.$s.set({ count: i, label: 'y' })
        },
        mobx: () => {
          i++
          m.patch(i, 'y')
        },
        rtk: () => {
          i++
          r.dispatch(rtkSlice.actions.patch({ count: i, label: 'y' }))
        },
        pinia: () => {
          i++
          pi.$patch({ count: i, label: 'y' })
        },
        'preact-signals': () => {
          i++
          preactBatch(() => {
            pr.count.value = i
            pr.label.value = 'y'
          })
        },
        'alien-signals': () => {
          i++
          startBatch()
          al.count(i)
          al.label('y')
          endBatch()
        },
        legend: () => {
          i++
          lg.state$.assign({ count: i, label: 'y' })
        },
        tanstack: () => {
          i++
          ts.store.setState((s) => ({ ...s, count: i, label: 'y' }))
        },
      }
    },
  },
}
const OP_ORDER = Object.keys(OPS)

// ─── child mode: measure ONE (op × impl) cell, print JSON samples ────────────
const childOp = process.argv[2]
const childImpl = process.argv[3] as ImplName | undefined
if (childOp) {
  const spec = OPS[childOp]
  if (!spec) throw new Error(`unknown op: ${childOp}`)
  if (!childImpl || !IMPLS.includes(childImpl)) throw new Error(`unknown impl: ${childImpl}`)
  const impl = spec.make()
  const opts: Parameters<typeof measureSamples>[1] = {}
  if (spec.between) opts.between = spec.between
  if (spec.iters !== undefined) opts.iters = spec.iters
  const samples = measureSamples(impl[childImpl], opts)
  process.stdout.write(JSON.stringify({ samples, sink }))
  process.exit(0)
}

// ─── orchestrator: correctness gate, then spawn one child per (op × impl) ────
function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`[correctness] ${msg}`)
}
{
  const p = makePyreon()
  const z = makeZustand()
  const j = makeJotai()
  assert(
    p.store.count() === 0 && z.getState().count === 0 && j.store.get(j.countAtom) === 0,
    'read 0',
  )
  p.store.inc()
  z.getState().inc()
  j.store.set(j.countAtom, (c) => c + 1)
  assert(
    p.store.count() === 1 && z.getState().count === 1 && j.store.get(j.countAtom) === 1,
    'dispatch → 1',
  )
  let pf = 0
  let zf = 0
  let jf = 0
  const up = p.subscribe(() => pf++)
  const uz = z.subscribe(() => zf++)
  const uj = j.store.sub(j.countAtom, () => jf++)
  p.store.inc()
  z.getState().inc()
  j.store.set(j.countAtom, (c) => c + 1)
  assert(pf >= 1 && zf >= 1 && jf >= 1, `subscriber fire (p=${pf} z=${zf} j=${jf})`)
  up()
  uz()
  uj()
  p.patch({ count: 5, label: 'y' })
  z.setState({ count: 5, label: 'y' })
  assert(p.store.count() === 5 && z.getState().count === 5, 'patch')
  // The wider rival set: read 0 → dispatch → 1, a sync listener fires, and a
  // two-field patch lands both fields.
  const v = makeValtio()
  const n = makeNano()
  const m = makeMobx()
  const r = makeRtk()
  const pi = makePinia()
  const pr = makePreact()
  const al = makeAlien()
  const lg = makeLegend()
  const ts = makeTanstack()
  const reads = () => [
    v.state.count,
    n.$s.get().count,
    m.count,
    r.getState().count,
    pi.count,
    pr.count.value,
    al.count(),
    lg.state$.count.get(),
    ts.store.state.count,
  ]
  assert(
    reads().every((x) => x === 0),
    `rivals read 0 (${reads()})`,
  )
  v.inc()
  n.inc()
  m.inc()
  r.dispatch(rtkSlice.actions.inc())
  pi.inc()
  pr.inc()
  al.inc()
  lg.inc()
  ts.inc()
  assert(
    reads().every((x) => x === 1),
    `rivals dispatch → 1 (${reads()})`,
  )
  subscribeRivals(v, n, m, r, pi)
  subscribePeers(pr, al, lg, ts)
  // Taken after subscribing: the two effects run once when created.
  const before = sink
  v.inc()
  n.inc()
  m.inc()
  r.dispatch(rtkSlice.actions.inc())
  pi.inc()
  pr.inc()
  al.inc()
  lg.inc()
  ts.inc()
  // Seven listeners add 1 each; the two effects add the count they read (2) plus
  // the label length (1). Fewer than 13 means a listener did not fire in time.
  assert(sink - before >= 13, `every rival listener fired synchronously (${sink - before} of 13)`)
  v.state.count = 5
  v.state.label = 'y'
  n.$s.set({ count: 5, label: 'y' })
  m.patch(5, 'y')
  r.dispatch(rtkSlice.actions.patch({ count: 5, label: 'y' }))
  pi.$patch({ count: 5, label: 'y' })
  preactBatch(() => {
    pr.count.value = 5
    pr.label.value = 'y'
  })
  startBatch()
  al.count(5)
  al.label('y')
  endBatch()
  lg.state$.assign({ count: 5, label: 'y' })
  ts.store.setState((s) => ({ ...s, count: 5, label: 'y' }))
  const labels = [
    v.state.label,
    n.$s.get().label,
    m.label,
    r.getState().label,
    pi.label,
    pr.label.value,
    al.label(),
    lg.state$.label.get(),
    ts.store.state.label,
  ]
  assert(
    reads().every((x) => x === 5) && labels.every((x) => x === 'y'),
    `rivals patch (${reads()} ${labels})`,
  )
  resetAllStores()
  console.log(`✓ correctness gate passed — all ${IMPLS.length} libraries agree\n`)
}
// `BENCH_GATE_ONLY=1` checks correctness without timing (usable on a loaded machine).
if (process.env.BENCH_GATE_ONLY) process.exit(0)

// Fresh child processes per cell; the processes are the bootstrap clusters.
const CELL_REPEATS = Number(process.env.BENCH_REPEATS ?? 5)

function runChild(op: string, impl: ImplName): number[] {
  const file = process.argv[1] as string
  const proc = spawnSync(process.execPath, [...process.execArgv, file, op, impl], {
    env: { ...process.env, NODE_ENV: 'production' },
    encoding: 'utf8',
    maxBuffer: 64 * 2 ** 20,
  })
  if (proc.status !== 0) {
    throw new Error(`child failed for (op "${op}", impl "${impl}"):\n${proc.stderr}`)
  }
  const out = JSON.parse(proc.stdout) as { samples: number[]; sink: number }
  sink += out.sink
  return out.samples
}

// Rounds × ops × libraries, the library order rotated per round and per op, so
// no library always runs first (or right after another's process).
const clusters: Record<string, Record<ImplName, number[][]>> = {}
for (const op of OP_ORDER) {
  clusters[op] = Object.fromEntries(IMPLS.map((i) => [i, []])) as unknown as Record<
    ImplName,
    number[][]
  >
}
for (let round = 0; round < CELL_REPEATS; round++) {
  OP_ORDER.forEach((op, opIndex) => {
    const k = (round + opIndex) % IMPLS.length
    for (const impl of [...IMPLS.slice(k), ...IMPLS.slice(0, k)]) {
      clusters[op]![impl].push(runChild(op, impl))
    }
  })
}

const rows: Row<ImplName>[] = []
for (const op of OP_ORDER) {
  const cells = {} as Record<ImplName, Cell>
  for (const impl of IMPLS) {
    const cl = clusters[op]![impl]
    cells[impl] = { med: medianOf(cl.flat()), ci: clusterBootstrapCI95(cl, { resamples: 1500 }) }
  }
  const row: Row<ImplName> = { op, cells }
  const note = OPS[op]?.note
  if (note !== undefined) row.note = note
  rows.push(row)
}

printReport({
  banner: benchRuntimeBanner(),
  impls: IMPLS,
  rows,
  processes: CELL_REPEATS,
  windows: MEASURE_RUNS,
  sink,
})
