import { effect, onCleanup } from './effect'
import { _t } from './tracking'

export interface WatchOptions {
  /** If true, call the callback immediately with the current value on setup. Default: false. */
  immediate?: boolean
}

/**
 * Watch a reactive source and run a callback whenever it changes.
 *
 * Returns a stop function that disposes the watcher.
 *
 * The callback receives (newValue, oldValue). On the first call (when
 * `immediate` is true) oldValue is `undefined`.
 *
 * Only `source` is tracked. The callback runs untracked: a signal it reads
 * does not re-fire it. Effects it creates and `onCleanup` calls it makes still
 * belong to the watcher's current run, so they are disposed before the next
 * change and on stop.
 *
 * The callback may return a cleanup function that is called before each
 * re-run and on stop — useful for cancelling async work.
 *
 * @example
 * const stop = watch(
 *   () => userId(),
 *   async (id, prev) => {
 *     const data = await fetch(`/api/user/${id}`)
 *     setUser(await data.json())
 *   },
 * )
 * // Later: stop()
 */
export function watch<T>(
  source: () => T,
  callback: (newVal: T, oldVal: T | undefined) => void | (() => void),
  opts: WatchOptions = {},
): () => void {
  let oldVal: T | undefined
  let isFirst = true

  // Runs the callback with dependency tracking suspended, so only `source`
  // subscribes the watcher (#5196). Only `_t.e` is suspended, the same inline
  // suspension `computed.ts` uses: `runUntracked` would also close the
  // inner-effect window, and an effect the callback creates would then outlive
  // the run instead of being disposed before the next change. The `onCleanup`
  // window is a separate frame and stays open. `oldVal` advances BEFORE the
  // callback runs: a callback that writes its own source re-enters `call`
  // synchronously, and that nested call must see this run's value as its
  // previous one. Advancing first also means a throwing callback still moves
  // `oldVal` on, so the next call receives the value it last saw.
  const call = (newVal: T, prev: T | undefined): void => {
    oldVal = newVal
    const active = _t.e
    _t.e = null
    let result: void | (() => void)
    try {
      result = callback(newVal, prev)
    } finally {
      _t.e = active
    }
    // Register the per-run cleanup on the EFFECT (via onCleanup) rather than a
    // closure var. The effect's runCleanup fires it before each re-run AND on
    // dispose — so when the OWNING SCOPE disposes the effect (component
    // unmount), the cleanup runs. Previously the cleanup lived in a closure
    // that only ran on re-run or via the returned stop(), so an unmount
    // mid-cycle ORPHANED it — a `watch` whose callback added a listener / set a
    // timer leaked it for the effect's would-be lifetime (e.g. kinetic's
    // useAnimationEnd left a 5s setTimeout + transitionend listeners pinning a
    // detached subtree). See anti-patterns "watch's per-run cleanup orphaned on
    // scope disposal".
    if (typeof result === 'function') onCleanup(result)
  }

  const e = effect(() => {
    const newVal = source()

    if (isFirst) {
      isFirst = false
      if (opts.immediate) call(newVal, undefined)
      else oldVal = newVal

      return
    }

    call(newVal, oldVal)
  })

  return () => e.dispose()
}
