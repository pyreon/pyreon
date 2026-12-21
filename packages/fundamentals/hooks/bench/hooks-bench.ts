/**
 * @pyreon/hooks state-primitive micro-bench: what the three pure state hooks add over the signal they wrap.
 *
 * Run: `bun run bench:hooks` (from packages/fundamentals/hooks). Harness and measurement contract:
 * `scripts/bench/rivals-harness.ts` (one fresh process per op × arm × round, arm order rotated per round and per op,
 * cluster-bootstrap CI95 over processes, correctness gate before any timing, a printed sink, no forced GC,
 * NODE_ENV=production in every child). The Pyreon code is imported from SOURCE, so the file always runs from a production
 * bundle (`scripts/bench/folded.ts`), which folds the dev gates as an app's bundler does; a direct
 * `bun bench/hooks-bench.ts` re-launches itself through it.
 *
 * WHAT IS MEASURED. Most of @pyreon/hooks is browser glue (listeners, observers, timers, lifecycle) with no fair non-DOM
 * analog. The three pure state hooks (`useCounter`, `useToggle`, `useControllableState`) are thin wrappers over a
 * reactive signal, so each op times the hook against the raw `@pyreon/reactivity` signal doing the same work:
 *  - `hook` (the ranked Pyreon arm): the hook call.
 *  - `signal` (floor, non-ranking): the raw signal written and read the same way. The verdict against it is the
 *    wrapper's cost; a "SLOWER" there is the expected, honest result.
 *
 * There is no cross-library arm. An earlier version compared `useCounter` with a Preact and a Solid signal; that compares
 * signals, not the hook, and it read Preact through a tracked `.value` against Pyreon's untracked `.peek()`. The signal
 * comparison lives in `scripts/bench/core/reactivity.ts`, with process isolation and CIs.
 *
 * VERDICTS. The harness's rule is the only one: a win or a loss needs disjoint CI95s, overlap is a tie, and one run is
 * first-pass. (The old in-process version of this file said "treat sub-2× gaps as ties"; it no longer applies.)
 *
 * Correctness gate: for every op, each arm runs the same input sequence from a fresh fixture and must end on the value a
 * plain-JS model computes; a no-op arm ends elsewhere and fails it. Inputs rotate (`i & 3`) so JSC cannot hoist a
 * constant write out of the loop.
 */
import { ensureFolded } from '../../../../scripts/bench/ensure-folded'
import { signal as pyreonSignal } from '../../../core/reactivity/src/index'
import { runRivalBench, type Arm } from '../../../../scripts/bench/rivals-harness'
import { useControllableState } from '../src/useControllableState'
import { useCounter } from '../src/useCounter'
import { useToggle } from '../src/useToggle'

ensureFolded(process.argv[1] as string)

type Id = 'hook' | 'signal'

const ARMS: readonly Arm<Id>[] = [
  { id: 'hook', label: 'Pyreon hook' },
  { id: 'signal', label: 'raw @pyreon/reactivity signal', ranking: false },
]

let sink = 0

/** One op's fixture: `step(i)` is the timed call, `value()` reads the state (gate only). */
interface Fixture {
  step: (i: number) => void
  value: () => number
}

type OpName = 'counter' | 'toggle' | 'controllable'

function fixture(op: OpName, arm: Id): Fixture {
  switch (op) {
    case 'counter': {
      // No bounds: the hook's extra work is the clamp branch and the method dispatch.
      if (arm === 'hook') {
        const c = useCounter(0)

        return {
          step: (i) => {
            c.inc(i & 3)
            sink += c.count.peek()
          },
          value: () => c.count.peek(),
        }
      }
      const s = pyreonSignal(0)

      return {
        step: (i) => {
          s.set(s.peek() + (i & 3))
          sink += s.peek()
        },
        value: () => s.peek(),
      }
    }
    case 'toggle': {
      if (arm === 'hook') {
        const t = useToggle(false)

        return {
          step: () => {
            t.toggle()
            sink += t.value() ? 1 : 0
          },
          value: () => (t.value() ? 1 : 0),
        }
      }
      const s = pyreonSignal(false)

      return {
        step: () => {
          s.update((v) => !v)
          sink += s() ? 1 : 0
        },
        value: () => (s() ? 1 : 0),
      }
    }
    case 'controllable': {
      // Uncontrolled: the resolver checks the controlled accessor, then reads and writes its internal signal.
      if (arm === 'hook') {
        const [get, set] = useControllableState<number>({ value: () => undefined, defaultValue: 0 })

        return {
          step: (i) => {
            set(i & 1023)
            sink += get()
          },
          value: () => get(),
        }
      }
      const s = pyreonSignal(0)

      return {
        step: (i) => {
          s.set(i & 1023)
          sink += s()
        },
        value: () => s(),
      }
    }
  }
}

/** What a correct arm holds after `n` steps, from a plain-JS model. */
function expected(op: OpName, n: number): number {
  let v = 0

  for (let i = 0; i < n; i++) {
    if (op === 'counter') v += i & 3
    else if (op === 'toggle') v ^= 1
    else v = i & 1023
  }

  return v
}

function gate(): void {
  const ops: OpName[] = ['counter', 'toggle', 'controllable']
  const n = 1_001

  for (const op of ops) {
    for (const arm of ARMS.map((a) => a.id)) {
      const f = fixture(op, arm)

      for (let i = 0; i < n; i++) f.step(i)
      const want = expected(op, n)

      if (f.value() !== want) {
        throw new Error(
          `[Pyreon] bench correctness: ${op} / ${arm} holds ${f.value()} after ${n} steps, expected ${want}`,
        )
      }
    }
  }
  // The clamp the counter op leaves unused must still work, or the hook arm is not the shipped hook.
  const bounded = useCounter(0, { min: 0, max: 10 })

  for (let i = 0; i < 20; i++) bounded.inc(1)
  if (bounded.count() !== 10) {
    throw new Error(`[Pyreon] bench correctness: useCounter clamp broken (${bounded.count()})`)
  }
}

/** The harness passes no index; each arm keeps its own call counter so the rotating input is the same for both. */
function timed(op: OpName, arm: Id): () => void {
  const f = fixture(op, arm)
  let i = 0

  return () => f.step(i++)
}

await runRivalBench<Id>({
  title: '@pyreon/hooks state hooks vs the raw signal they wrap',
  pyreon: 'hook',
  arms: ARMS,
  sink: () => sink,
  gate,
  footnotes: [
    'The raw signal is a floor (non-ranking): the hook arm can only tie it or be slower. "vs best of all arms" is the wrapper cost; there is no rival arm (see the file header).',
    'Both arms read the same way in each op, outside any effect: `peek()` in the counter op (the hook exposes its signal); a call in the toggle and controllable ops (`useToggle` exposes only an accessor, so the raw signal is called too).',
  ],
  ops: {
    'useCounter.inc(delta) vs signal.set(peek() + delta)': { make: (arm) => timed('counter', arm) },
    'useToggle.toggle() vs signal.update(v => !v)': { make: (arm) => timed('toggle', arm) },
    'useControllableState set + get (uncontrolled) vs signal set + read': {
      make: (arm) => timed('controllable', arm),
    },
  },
})
