import { _b, _dropRunner, type QueuedEffect } from './batch'
import { _rdDirect } from './reactive-devtools'
import { _boundListener } from './scope'

/** What `direct()` needs of a signal or computed. */
interface DirectHost {
  _d1: (() => void) | null
  _d: Set<() => void> | null
}

/** `direct()` with the argument that only a compiled template gives. */
export type Direct = (updater: () => void, isBinding?: true) => () => void

/**
 * `direct()` of a signal and of a computed. A module of its own, so a bundle with
 * computeds and no signal does not carry the signal.
 *
 * Register a direct updater — lighter than subscribe(). Used by compiler-emitted
 * `_bindText`/`_bindDirect` for zero-overhead DOM bindings.
 *
 * Two-tier storage: the FIRST subscriber lives in the inline slot `_d1` (no Set
 * allocation, no iteration) — the steady-state shape for ~all per-row bindings
 * inside `<For>` rows, where 10k rows means 10k signals with exactly one
 * subscriber each. A SECOND subscriber promotes `_d1` into a `_d: Set`.
 *
 * Disposal is O(1) in both shapes. A flat array was rejected: it disposed by
 * nulling the slot and never compacted, so a long-lived signal (theme/locale/
 * auth) bound by churning components accumulated one permanent dead slot per
 * ever-mounted binding — an app-lifetime leak.
 *
 * The disposer lets go of the updater: JSX that somebody keeps keeps its
 * disposers, and an updater holds the content owner above it.
 *
 * A registration is known by its function (see `_dropRunner`). One function on two
 * signals: removing one of them during an update also takes back the run, and the
 * error, that the other one caused in that update. The next update is right again.
 *
 * `isBinding`: it is an updater of a compiled template, and not a listener of the
 * application. A facade of a signal passes that on.
 */
export function _directFn(this: DirectHost, updater: () => void, isBinding?: true): () => void {
  updater = _directRunner(updater)
  if (!isBinding) (updater as QueuedEffect)._l = true
  // `EQ.Gone`, from an earlier registration of the same function: it is back.
  if ((updater as QueuedEffect)._eq === 3) (updater as QueuedEffect)._eq = 0
  if (this._d1 === null && this._d === null) this._d1 = updater
  else {
    if (this._d === null) {
      this._d = new Set([this._d1 as () => void])
      this._d1 = null
    }
    this._d.add(updater)
  }

  let live: (() => void) | null = updater

  return () => {
    if (live === null) return
    // Both tiers: a second subscriber may have moved this one into the Set.
    if (this._d1 === live) this._d1 = null
    else this._d?.delete(live)
    _dropRunner(live)
    live = null
  }
}

/** A run is called only to say where it belongs (`_placeOf`). That is no run. */
const isAsked = (): boolean => _b.q !== null

/**
 * What `direct()` stores for `updater`, so what a flush queues for it: always the same
 * function for the same updater. A text slot owns its content under this one.
 *
 * With a server renderer in the process it is bound to its request. In dev it is wrapped, so
 * that the updater is a reactive-graph node whose notifications count as fires (`_rdDirect`).
 */
export function _directRunner(updater: () => void): () => void {
  const bound = _boundListener(updater)

  return process.env.NODE_ENV !== 'production' ? _rdDirect(bound, isAsked) : bound
}
