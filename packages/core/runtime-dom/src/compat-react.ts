/** Functions of React that the React and the Preact layer have besides hooks and classes. */
import type { VNodeChild } from '@pyreon/core'
import { batch } from '@pyreon/reactivity'
import { flushCompat } from './compat-instance'

/** React's `StrictMode`: shows its children. Nothing runs twice here. */
export function StrictMode(props: { children?: VNodeChild }): VNodeChild {
  return props.children ?? null
}

/** React's `startTransition`: runs `fn` at once, as every update here is urgent. */
export function startTransition(fn: () => void): void {
  fn()
}

/** React's `flushSync`: what `fn` changed is on the page when it returns, so it can be measured. */
export function flushSync<T>(fn: () => T): T {
  const result = fn()
  flushCompat()

  return result
}

/** React's `unstable_batchedUpdates`: one update for everything `fn` writes. */
export function unstable_batchedUpdates<A, R>(fn: (a: A) => R, a?: A): R {
  let out!: R
  batch(() => {
    out = fn(a as A)
  })

  return out
}
