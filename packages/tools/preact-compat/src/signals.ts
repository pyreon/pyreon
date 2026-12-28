/**
 * @pyreon/preact-compat/signals
 *
 * Preact Signals compatibility layer (`@preact/signals` style).
 * Wraps Pyreon's signal/computed in `{ value }` accessor objects.
 */

import type { VNode, VNodeChild, VNodeChildAtom } from '@pyreon/core'
import { h, nativeCompat } from '@pyreon/core'
import type { Effect, Signal as PyreonSignal } from '@pyreon/reactivity'
import { noteHook } from '@pyreon/runtime-dom/compat'
import { useEffect, useMemo, useRef } from './hooks'
import {
  batch as pyreonBatch,
  computed as pyreonComputed,
  effect as pyreonEffect,
  runUntracked as pyreonRunUntracked,
  signal as pyreonSignal,
} from '@pyreon/reactivity'
import { SIGNAL_BRAND } from './signal-brand'

// ─── Signal ──────────────────────────────────────────────────────────────────

/** A signal that code can read and not write: what `computed` returns. */
export interface ReadonlySignal<T = unknown> extends VNode {
  readonly value: T
  peek(): T
  subscribe(fn: (value: T) => void): () => void
  valueOf(): T
  toString(): string
  toJSON(): T
}

export type WritableSignal<T = unknown> = Signal<T>

// The VNode members of a signal are on its prototype, see the end of this section.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export interface Signal<T = unknown> extends VNode, Pick<ReadonlySignal<T>, 'peek'> {}

/**
 * The class of every signal and computed, for `instanceof` checks.
 *
 * A signal is also a JSX child and a DOM attribute, as in `@preact/signals`:
 * `<p>{count}</p>` shows its value and updates only that text, and
 * `<input value={name} />` updates only that attribute. The component does not
 * render again for either.
 */
export class Signal<T = unknown> {
  protected readonly _source: () => T

  constructor(value: T) {
    this._source = this._create(value)
  }

  protected _create(value: T): () => T {
    return pyreonSignal<T>(value)
  }

  get value(): T {
    noteHook()

    return this._source()
  }

  set value(value: T) {
    ;(this._source as PyreonSignal<T>).set(value)
  }

  peek(): T {
    return pyreonRunUntracked(this._source)
  }

  /** Calls `fn` with the value now and after every change. Returns the function that stops it. */
  subscribe(fn: (value: T) => void): () => void {
    return effect(() => {
      const { value } = this
      pyreonRunUntracked(() => fn(value))
    })
  }

  valueOf(): T {
    return this.value
  }

  toString(): string {
    return String(this.value)
  }

  toJSON(): T {
    return this.value
  }
}

/** Shows a signal in the DOM: an accessor, so a new value replaces only this text. */
const SignalValue = /* @__PURE__ */ nativeCompat(
  (props: { signal: ReadonlySignal }): VNodeChild =>
    () =>
      props.signal.value as VNodeChildAtom,
)

// Every signal is a VNode of `SignalValue`, which is how `@preact/signals` does
// it: so it renders wherever a VNode does (a child, an array, the result of a
// component, on the server) and no renderer has to know signals. `h` makes the
// VNode, so whatever marks one is taken from there.
Object.defineProperties(Signal.prototype, {
  ...Object.getOwnPropertyDescriptors(h(SignalValue, null as never)),
  props: {
    get(this: Signal) {
      return { signal: this }
    },
  },
  [SIGNAL_BRAND]: {
    get(this: Signal) {
      return this._source
    },
  },
})

/**
 * Create a Preact-style signal with `.value` accessor.
 *
 * @example
 * const count = signal(0)
 * count.value++       // write
 * console.log(count.value)  // read (tracked)
 */
export function signal<T>(initial: T): Signal<T>
export function signal<T = undefined>(): Signal<T | undefined>
export function signal<T>(initial?: T): Signal<T | undefined> {
  return new Signal(initial)
}

// ─── Computed ────────────────────────────────────────────────────────────────

/** What a computed holds after its function threw: reading it throws that error again. */
class Failure {
  constructor(readonly error: unknown) {}
}

class Computed<T> extends Signal<T> {
  protected override _create(fn: unknown): () => T {
    const result = pyreonComputed((): T | Failure => {
      try {
        return (fn as () => T)()
      } catch (error) {
        return new Failure(error)
      }
    })

    return () => {
      const value = result()
      if (value instanceof Failure) throw value.error

      return value
    }
  }

  // Without a setter, so writing to a computed throws, as in Preact.
  override get value(): T {
    noteHook()

    return this._source()
  }
}

/**
 * Create a Preact-style computed with `.value` accessor.
 *
 * @example
 * const doubled = computed(() => count.value * 2)
 * console.log(doubled.value)
 */
export function computed<T>(fn: () => T): ReadonlySignal<T> {
  return new Computed<T>(fn as never)
}

// ─── Effect ──────────────────────────────────────────────────────────────────

/**
 * Run a side-effect that auto-tracks signal reads.
 * Returns a dispose function.
 */
export function effect(fn: () => void | (() => void)): () => void {
  // Pyreon's effect() natively supports cleanup return values
  const e: Effect = pyreonEffect(fn)
  return () => {
    e.dispose()
  }
}

// ─── Batch ───────────────────────────────────────────────────────────────────

/**
 * Batch multiple signal writes into a single update. Returns what `fn` returns.
 */
export function batch<T>(fn: () => T): T {
  let result!: T
  pyreonBatch(() => {
    result = fn()
  })

  return result
}

/** Reads signals in `fn` without following them. */
export { pyreonRunUntracked as untracked }

// ─── Component hooks: useSignal / useComputed / useSignalEffect ─────────────
//
// `@preact/signals` also exports these three hooks, and the compat alias
// points `@preact/signals` here, so `import { useSignal } from
// '@preact/signals'` under `compat: 'preact'` failed at import (#4366). They
// follow `@preact/signals`' own implementation: one signal / computed / effect
// per component instance, created on the first render, the computed and the
// effect always calling the LATEST callback, and the effect disposed on
// unmount.

/**
 * A signal owned by the component: created once, on the first render, from
 * `initial`; later renders return the same signal.
 *
 * @example
 * const count = useSignal(0)
 * return <button onClick={() => count.value++}>{count.value}</button>
 */
export function useSignal<T>(initial: T): Signal<T>
export function useSignal<T = undefined>(): Signal<T | undefined>
export function useSignal<T>(initial?: T): Signal<T | undefined> {
  return useMemo(() => signal(initial), [])
}

/**
 * A computed owned by the component. It is created once and always runs the
 * callback from the latest render, so it can read props through the closure.
 */
export function useComputed<T>(fn: () => T): ReadonlySignal<T> {
  const latest = useRef(fn)
  latest.current = fn
  return useMemo(() => computed(() => latest.current()), [])
}

/**
 * An effect owned by the component: it tracks the signals the callback reads,
 * re-runs when they change, runs the callback from the latest render, and is
 * disposed on unmount. A returned function is its cleanup.
 */
export function useSignalEffect(fn: () => void | (() => void)): void {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => effect(() => latest.current()), [])
}
