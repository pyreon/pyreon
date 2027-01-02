/** Whose code runs: what `ref()`, `watch()` and the lifecycle hooks ask when they are called. */
import { runUntracked } from '@pyreon/reactivity'
import type { Instance } from './instance'
import type { Scope } from './scope'

interface Frame {
  /** The component whose setup, render function or hook runs. */
  instance: Instance | null
  /**
   * What the body of a component that has no render function made, by the order
   * of the calls: it runs again at each render, and gets the same objects back.
   */
  slots: unknown[] | null
  /** The next slot. */
  next: number
  /** A render function runs. As in Vue, it can register nothing for the component. */
  rendering: boolean
  /** The `effectScope()` that runs. */
  scope: Scope | null
}

/** In the slot of a lifecycle hook. */
const REGISTERED = Symbol()

let frame: Frame = { instance: null, slots: null, next: 0, rendering: false, scope: null }

export const currentInstance = (): Instance | null => frame.instance

/** What gets the watchers and cleanups made now: an `effectScope()`, or the component being set up. */
export const currentScope = (): Scope | null =>
  frame.scope ?? (frame.rendering ? null : (frame.instance?.scope ?? null))

function runIn<T>(inner: Partial<Frame>, fn: () => T): T {
  const outer = frame
  frame = { ...outer, slots: null, next: 0, ...inner }
  try {
    return fn()
  } finally {
    frame = outer
  }
}

/** Run the setup, a hook or the render function of a component, or its body with `slots`. */
export const runAs = <T>(instance: Instance, fn: () => T, slots: unknown[] | null = null, rendering = false): T =>
  runIn({ instance, slots, rendering, scope: null }, fn)

/** Run `fn` so that `scope` gets what it makes. A body that runs again finds its objects there as well. */
export function runInScope<T>(scope: Scope, fn: () => T): T {
  const outer = frame.scope
  frame.scope = scope
  try {
    return fn()
  } finally {
    frame.scope = outer
  }
}

/**
 * Run a watcher or the getter of a `computed`. It runs at other times than the
 * body of the component, so what it makes takes no slots there.
 */
export const runPart = <T>(fn: () => T): T => (frame.slots ? runIn({}, fn) : fn())

/** What `make` returns. A body that runs again gets what its first run made. */
export function hooked<T>(make: () => T): T {
  const { slots } = frame
  if (!slots) return make()
  const at = frame.next++
  if (at >= slots.length) slots[at] = runUntracked(make)

  return slots[at] as T
}

/** The component that a lifecycle hook is registered for now, if any: only its setup registers. */
export function registering(): Instance | null {
  const { instance, slots } = frame
  if (!instance || frame.rendering) return null
  if (!slots) return instance
  const at = frame.next++
  if (slots[at] === REGISTERED) return null
  slots[at] = REGISTERED

  return instance
}

/** The first run of a body has failed: the next one registers its hooks. The objects it made stay. */
export function registerAgain(slots: unknown[]): void {
  slots.forEach((slot, at) => {
    if (slot === REGISTERED) slots[at] = null
  })
}

/** Hand over what has to end with the scope or the component whose code runs. */
export function endWith(end: () => void, turn?: Parameters<Scope['add']>[1]): () => void {
  currentScope()?.add(end, turn)

  return end
}
