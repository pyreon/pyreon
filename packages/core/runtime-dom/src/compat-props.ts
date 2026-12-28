/** What a Pyreon component in a compat layer reads of its props, and when two renders gave it the same: see `compat-instance.ts`. */
import type { Props } from '@pyreon/core'
import { _peekCurrentHooks } from '@pyreon/core/internal'
import { batch, type Signal, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _t } from '@pyreon/reactivity/internal'
import type { Hole } from './compat-instance'

export const EVENT_RE = /^on[A-Z]/

/** A prop as written. A live one (a getter) is its function: it must not be read once. */
export function raw(props: Props, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(props, key)

  return d && (d.get ?? d.value)
}

/** What tells accessors and Pyreon components about the values of a new render. */
const told = new Set<Signal<number>>()

/** Tell those who follow `changes`, once all components have rendered. */
export function tell(changes: Signal<number> | undefined): void {
  if (changes) told.add(changes)
}

export function tellAll(): void {
  const all = [...told]
  told.clear()
  batch(() => {
    for (const changes of all) changes.set(changes.peek() + 1)
  })
}

/** The live positions in the props of a Pyreon component, and how it reads its props. */
export class Holes {
  at: Record<string, Hole> = {}
  /** The children, once a provider has returned them. */
  own: Hole | null = null
  /** Whether it returned its children, and is no provider. */
  once = false
  /** The props a setup read. A callback reads anew the next time. */
  setup: Set<string> = new Set()
  /** Per prop, who reads it in an effect. */
  followers: Record<string, Signal<number>> = {}
  /** The functions that a setup called: the page shows what they gave, so a new one needs another setup. */
  called: Set<string> = new Set()
  /** Per prop that is a function, the one a setup gets: see {@link newest}. */
  calls: Record<string, unknown> = {}

  /** An effect that runs now follows the prop. */
  follow(key: string): void {
    if (_t.e) (this.followers[key] ??= signal(0))()
  }

  /** Tell those who follow the prop. */
  tell(key: string): void {
    tell(this.followers[key])
  }

  /** Whether the page shows what a setup read, and nothing reads it again. */
  stays(key: string): boolean {
    const read = this.followers[key]

    return this.setup.has(key) && !(read && _hasSubscribers(read))
  }
}

/** A function as the app writes it. A signal and a component with marks of its own are none. */
export const isPlainFunction = (v: unknown): v is (...args: unknown[]) => unknown =>
  typeof v === 'function' &&
  Object.getPrototypeOf(v) === Function.prototype &&
  !Object.keys(v).length &&
  !Object.getOwnPropertySymbols(v).length

/** One that a render makes anew: not the children. */
export const isPlain = (key: string, v: unknown): v is (...args: unknown[]) => unknown =>
  key !== 'children' && key !== 'ref' && isPlainFunction(v)

/**
 * The function for a setup, which reads it once: it calls that of the last render, and an effect that calls it follows.
 * It is not the function itself: `props.fn === fn` is false there. An accessor, `() => props.fn === fn`, compares the own one.
 */
export const newest = (s: { w: Props | null; h: Holes | null }, key: string, fn: (...args: unknown[]) => unknown): unknown =>
  // A proxy, because the function can be a component: the renderer asks for its name.
  new Proxy(fn, {
    apply(_, self, args) {
      const now = s.w?.[key]
      s.h?.follow(key)
      if (_peekCurrentHooks()) s.h?.called.add(key)

      return Reflect.apply(typeof now === 'function' ? now : fn, self, args)
    },
  })

/**
 * Whether two renders gave a prop the same value. A render makes its functions and objects anew: a function of the same
 * code is the same, as a setup got the one that calls the newest (see `newest`). So is an object with the same content,
 * but nobody can exchange a function in it, so that one has to be the function itself.
 */
export function isSame(key: string, a: unknown, b: unknown, level = 0): boolean {
  if (Object.is(a, b)) return true
  if (isPlain(key, a)) return !level && isPlain(key, b) && String(a) === String(b)
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || level > 5) return false
  const proto = Object.getPrototypeOf(a)
  if (proto !== Object.getPrototypeOf(b)) return false
  if (a instanceof Date) return +a === +(b as Date)
  if (proto && proto !== Object.prototype && !Array.isArray(a)) return false
  const keys = Object.keys(a)

  return (
    keys.length === Object.keys(b).length && keys.every((k) => k in b && isSame(k, (a as Props)[k], (b as Props)[k], level + 1))
  )
}
