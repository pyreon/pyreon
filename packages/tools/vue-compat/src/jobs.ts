/** What watchers wait for: their turn among the components, in Vue's order. */
import { runUntracked } from '@pyreon/reactivity'
import { _asksOnly, _disposeAll, _effectOwned, _errorHandler } from '@pyreon/reactivity/internal'
import { LAYOUT, queueEffect, takeTurn, type Turn } from '@pyreon/runtime-dom/compat'
import type { Instance } from './instance'
import { ignoringOwnWrites, tellAskers } from './own-writes'

type Job = () => void

/** How often each job ran in the flush that runs. */
const runs = new Map<Job, number>()

/** Whether `job` ran so often that it will not come to an end. */
function isEndless(job: Job): boolean {
  // The flush does not wait for anything, so this comes after it.
  if (!runs.size) queueMicrotask(() => runs.clear())
  const count = (runs.get(job) ?? 0) + 1
  runs.set(job, count)
  if (count <= 100) return false
  _errorHandler(
    new Error(
      '[Pyreon] Stopped a watcher after 100 calls in a row: it writes what it follows, or what another one ' +
        'follows that writes back. Write only when the value differs.',
    ),
  )

  return true
}

const call = (job: Job): void => {
  if (!isEndless(job)) _disposeAll([job])
  // It may have written a signal of Pyreon.
  tellAskers()
}

/** What is called when the turn of a component comes, before it renders. */
export class Jobs {
  private readonly waiting: Job[] = []

  constructor(private readonly turn: Turn) {
    turn.turn = this.next
  }

  add(job: Job): void {
    this.waiting.push(job)
    takeTurn(this.turn)
  }

  /** Call the first one. Returns whether more wait. */
  readonly next = (): boolean => {
    const job = this.waiting.shift()
    if (job) call(job)

    return this.waiting.length > 0
  }
}

/** For the watchers outside of components: before all of them. */
const outside = /* @__PURE__ */ new Jobs({ id: 0, asked: [], pass: 0, turn: null })

/** Call `job` before `instance` may render, or once everything has rendered (`post`). */
export function enqueue(job: Job, instance: Instance | null, post: boolean): void {
  if (post) queueEffect({ when: LAYOUT, owner: instance && instance.x, fn: () => call(job) })
  else (instance ? instance.waiting : outside).add(job)
}

/** Follows what its last `read()` has read, and calls `changed` once when any of it changes. */
export class Follower {
  active = true
  private last: { dispose(): void } | null = null

  constructor(private readonly changed: Job) {}

  read(fn: Job): void {
    this.last?.dispose()
    let isFirst = true
    const effect = runUntracked(() =>
      _effectOwned(() => {
        if (!isFirst) return this.changed()
        isFirst = false
        _asksOnly()
        ignoringOwnWrites(fn)
      }),
    )
    this.last = effect
    if (!this.active) effect.dispose()
  }

  stop(): void {
    this.active = false
    this.last?.dispose()
  }
}
