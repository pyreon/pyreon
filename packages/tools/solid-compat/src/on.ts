import { runUntracked } from '@pyreon/reactivity'
import type { Accessor, EffectFunction } from './primitives'

export type AccessorArray<T> = [...Extract<{ [K in keyof T]: Accessor<T[K]> }, readonly unknown[]>]
export type OnEffectFunction<S, Prev, Next extends Prev = Prev> = (input: S, prevInput: S | undefined, prev: Prev) => Next

export interface OnOptions {
  /** Leaves the first run out: it only reads `deps`. */
  defer?: boolean
}

/** Solid's `on`: an effect that follows only `deps`, and gets their values with those of its last run. */
export function on<S, Next extends Prev, Prev = Next>(
  deps: AccessorArray<S> | Accessor<S>,
  fn: OnEffectFunction<S, undefined | NoInfer<Prev>, Next>,
  options?: OnOptions & { defer?: false },
): EffectFunction<undefined | NoInfer<Next>, NoInfer<Next>>
export function on<S, Next extends Prev, Prev = Next>(
  deps: AccessorArray<S> | Accessor<S>,
  fn: OnEffectFunction<S, undefined | NoInfer<Prev>, Next>,
  options: OnOptions | { defer: true },
): EffectFunction<undefined | NoInfer<Next>>
export function on(
  deps: readonly Accessor<unknown>[] | Accessor<unknown>,
  fn: OnEffectFunction<unknown, unknown>,
  { defer = false }: OnOptions = {},
): EffectFunction<unknown> {
  let isLeftOut = defer
  let before: unknown

  return (prev) => {
    const input = typeof deps === 'function' ? deps() : deps.map((read) => read())
    if (isLeftOut) {
      isLeftOut = false

      return prev
    }
    const result = runUntracked(() => fn(input, before, prev))
    before = input

    return result
  }
}
