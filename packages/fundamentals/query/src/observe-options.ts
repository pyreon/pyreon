import { untrack } from '@pyreon/reactivity'
import { _noteHook } from './client'

// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Evaluate a hook's reactive `options()` builder ONCE per run and route it to
 * the observer: the first run CONSTRUCTS the observer from it, every later run
 * (a signal read inside the builder changed) updates it. `follow` comes from
 * `_lastingOn`, which runs the builder.
 *
 * The previous shape built the observer from one `options()` call and then ran
 * a tracking effect whose first run called `options()` AGAIN just to hand the
 * observer the same options — every mount paid for the builder twice (and any
 * allocation inside it: the key array, the inline `queryFn` closure, …).
 *
 * The construction is `untrack`ed: only the builder's own reads are the
 * options' dependencies, not whatever the observer's constructor touches.
 */
export function observeOptions<TOptions, TObserver extends object>(
  follow: (use: (options: TOptions) => void) => void,
  create: (options: TOptions) => TObserver,
  update: (observer: TObserver, options: TOptions) => void,
): TObserver {
  let observer: TObserver | undefined
  follow((options) => {
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('query.setOptions')
    if (observer === undefined) {
      observer = untrack(() => create(options))
      _noteHook(observer)
    } else {
      update(observer, options)
    }
  })

  return observer as unknown as TObserver
}
