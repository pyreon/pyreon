import { effect, untrack } from '@pyreon/reactivity'
import { _noteHook } from './client'

// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Evaluate a hook's reactive `options()` builder ONCE per run and route it to
 * the observer: the first run CONSTRUCTS the observer from it, every later run
 * (a signal read inside the builder changed) updates it.
 *
 * The previous shape built the observer from one `options()` call and then ran
 * a tracking effect whose first run called `options()` AGAIN just to hand the
 * observer the same options — every mount paid for the builder twice (and any
 * allocation inside it: the key array, the inline `queryFn` closure, …).
 *
 * Gives back the observer, and what the effect does: a hook hands it to `_lastingOn`.
 *
 * The construction is `untrack`ed: only the builder's own reads are the
 * options' dependencies, not whatever the observer's constructor touches.
 */
export function observeOptions<TOptions, TObserver extends object>(
  read: () => TOptions | undefined,
  create: (options: TOptions) => TObserver,
  update: (observer: TObserver, options: TOptions) => void,
): readonly [observer: TObserver, follow: () => void] {
  let observer: TObserver | undefined
  const follow = (): void => {
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('query.setOptions')
    const options = read()
    if (options === undefined) return
    if (observer === undefined) {
      observer = untrack(() => create(options))
      _noteHook(observer)
    } else {
      update(observer, options)
    }
  }
  effect(follow)

  return [observer as unknown as TObserver, follow]
}
