import { batch, runUntracked } from '@pyreon/reactivity'
import { _frameReads, _muteRunner, _restoreRunner, _t } from '@pyreon/reactivity/internal'

/**
 * Run the function of a watcher as Vue does: what it writes itself does not ask for
 * another run, also when it has read it. The batch keeps the watchers that it does
 * ask waiting until it is over, so what THEY write is a change from outside.
 */
export function ignoringOwnWrites<T>(fn: () => T): T {
  const run = _t.e
  if (run === null) return fn()
  let result!: T
  batch(() => {
    const queued = _muteRunner(run)
    try {
      result = fn()
    } finally {
      settleReads()
      _restoreRunner(run, queued)
    }
  })

  return result
}

/** A computed that is out of date tells nobody of the next change, and an own write can have made it so. */
function settleReads(): void {
  for (const source of _frameReads() ?? []) {
    if (!(source as { _dirty?: number })._dirty) continue
    try {
      runUntracked(source as unknown as () => unknown)
    } catch {
      // Whoever reads it next gets the error.
    }
  }
}
