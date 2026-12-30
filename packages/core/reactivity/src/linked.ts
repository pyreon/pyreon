import { type Computed, computed, type StatefulFn } from './computed'
import { _resetState, type WithUsers } from './reset-registry'
import { type Signal, signal } from './signal'
import { runUntracked } from './tracking'

/**
 * A writable derived value: it follows its source like a `computed`, and can
 * be overwritten locally like a `signal` until the source changes again.
 */
export interface LinkedSignal<T> {
  /** Read the value (tracked). */
  (): T
  /** Read the value without subscribing. */
  peek(): T
  /** Override the value until the source next changes. */
  set(value: T): void
  /** Override the value from the current one until the source next changes. */
  update(fn: (current: T) => T): void
  /** Stop following the source. Only needed outside a component or effect scope. */
  dispose(): void
}

/** The value a linked signal held, and the source value it was computed from. */
export interface LinkedPrevious<S, T> {
  source: S
  value: T
}

export interface LinkedOptions<T> {
  /**
   * Gate for downstream notifications, as in `computed`. Defaults to
   * `Object.is`. Not asked about `undefined`, which equals no other value.
   * The SOURCE is always compared with `Object.is`.
   */
  equals?: (prev: T, next: T) => boolean
}

/** A value that was set, and the run of the scope it was set in (`runOfScope`). */
interface Written<T> {
  v: T
  run: number | undefined
}

/** How often the scope has started again. A previous value counts in its own run only. */
const runOfScope = (): number | undefined =>
  (globalThis as WithUsers).__PYREON_USERS__ === false ? undefined : _resetState().users

interface LinkedFn<T> extends LinkedSignal<T> {
  _c: Computed<T>
  _m: Signal<Written<T> | undefined>
  /** The computed that runs the source, when the source is a plain function. */
  _f: Computed<unknown> | undefined
}

// Shared methods (assigned, not per-instance closures), like `signal`.
function peek<T>(this: LinkedFn<T>): T {
  return runUntracked(this._c)
}

function set<T>(this: LinkedFn<T>, value: T): void {
  // Settle the source first: a pending source change must not later discard
  // this write, which is the newer of the two.
  runUntracked(this._c)
  this._m.set({ v: value, run: runOfScope() })
}

function update<T>(this: LinkedFn<T>, fn: (current: T) => T): void {
  this.set(fn(runUntracked(this._c)))
}

function dispose<T>(this: LinkedFn<T>): void {
  this._c.dispose()
  this._f?.dispose()
}

/**
 * A signal whose value is derived from a source and reset whenever the source
 * changes, but which can also be written locally in between (Angular
 * `linkedSignal`). The typical case: a selection that must reset when the list
 * it selects from changes, while the user can still change it.
 *
 * - `linked(() => expr)` — the value is `expr`; any signal it reads resets it.
 * - `linked(source, (s, prev) => value)` — `source` is tracked; `compute` runs
 *   untracked with the new source value and the previous `{ source, value }`
 *   (`undefined` the first time), so it can keep a previous choice when it is
 *   still valid.
 *
 * The source is compared with `Object.is`: a recomputation that yields the
 * same source value keeps a local override. A write is the newest value until
 * the source changes again, and it does not run the source: with one that builds
 * a new array or object each time a write stays until a signal that it reads,
 * directly or through a `computed`, changes.
 *
 * @example
 * const options = signal(['a', 'b'])
 * const selected = linked(() => options()[0])
 * selected.set('b')          // local override → 'b'
 * options.set(['c', 'd'])    // source changed → 'c'
 *
 * @example
 * // keep the previous choice when it is still in the new list
 * const selected = linked(options, (opts, prev) =>
 *   prev && opts.includes(prev.value) ? prev.value : opts[0])
 */
export function linked<T>(compute: () => T, options?: LinkedOptions<T>): LinkedSignal<T>
export function linked<S, T>(
  source: () => S,
  compute: (source: S, previous: LinkedPrevious<S, T> | undefined) => T,
  options?: LinkedOptions<T>,
): LinkedSignal<T>
export function linked<S, T>(
  source: () => S,
  computeOrOptions?: ((source: S, previous: LinkedPrevious<S, T> | undefined) => T) | LinkedOptions<T>,
  maybeOptions?: LinkedOptions<T>,
): LinkedSignal<T> {
  const compute = typeof computeOrOptions === 'function' ? computeOrOptions : undefined
  const options = compute ? maybeOptions : (computeOrOptions as LinkedOptions<T> | undefined)
  const manual = signal<Written<T> | undefined>(undefined)
  // A plain function runs in a computed of its own, so that a write does not run
  // it again: a new array each time would look like a changed source. A signal
  // or a computed keeps its value by itself. The box tells a source that is
  // `undefined` from one that has no value.
  const boxed = (): { v: S } => ({ v: source() })
  const own = 'direct' in source ? undefined : computed(boxed)
  const from: () => { v: S } | undefined = own ?? boxed
  // What the last evaluation saw, and `last`: the last value with the source it
  // belongs to. They differ after a `compute` that threw. `run` is that of `last`.
  let state:
    | { source: S; written: Written<T> | undefined; last: LinkedPrevious<S, T> | undefined; run: number | undefined }
    | undefined

  const evaluate: StatefulFn<T> = () => {
    const now = from()
    const written = manual()
    // The source threw, and that is reported already. It starts from nothing when it has a value.
    if (now === undefined) return (state = undefined) as T
    const s = now.v
    if (state === undefined) state = { source: s, written, last: undefined, run: undefined }
    // `set` settles the source before it writes, so a new write belongs to the
    // source of the last evaluation.
    else if (written !== state.written) {
      state.last = { source: state.source, value: written!.v }
      state.run = written!.run
    }
    state.source = s
    state.written = written
    if (state.last === undefined || !Object.is(s, state.last.source)) {
      const run = runOfScope()
      if (state.run !== run) state.last = undefined
      state.run = run
      const prev = state.last
      // When this throws, `last` stays as it is: the next evaluation runs it
      // again, unless a write came since.
      const value = compute ? runUntracked(() => compute(s, prev)) : (s as unknown as T)
      state.last = { source: s, value }
    }

    return state.last.value
  }
  evaluate._swap = (next) => {
    const held = state
    state = next as typeof state

    return held
  }

  const equals = options?.equals
  const c = computed<T>(
    evaluate,
    equals && { equals: (a, b) => (a === undefined || b === undefined ? a === b : equals(a, b)) },
  )

  const read = (() => c()) as LinkedFn<T>
  read._c = c
  read._m = manual
  read._f = own
  read.peek = peek
  read.set = set
  read.update = update
  read.dispose = dispose

  return read
}
