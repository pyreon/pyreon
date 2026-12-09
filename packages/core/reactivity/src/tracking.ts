/**
 * Tracking-frame helpers over the graph core (`graph.ts`).
 *
 * Kept as its own module for the names other packages and tests import:
 * `runUntracked`, `trackSubscriber`, the `SubscriberHost` type and the read-replay trio `runtime-dom` uses to hand an
 * evaluated accessor's dependencies to the binding that owns it.
 */
import {
  F_DIRTY,
  type Link,
  type Source,
  _owner,
  type Owned,
  _t,
  link,
  runUntracked,
  trackSubscriber,
  unlinkAllDeps,
} from './graph'

export { _t, runUntracked, trackSubscriber }

/**
 * Subscriber host — any reactive source that can have downstream subscribers:
 * signals, computeds and `createSelector` key buckets. Opaque outside this
 * package: hold it, hand it back to `_replayReads`, never read its fields.
 */
export type SubscriberHost = Source

/**
 * @internal The sources the CURRENT run has read so far, in order (a copy),
 * or `null` outside any tracking frame. With `_replayReads` this lets a caller
 * that already evaluated an accessor once (to classify its value) hand the
 * value AND its dependencies to the machinery that owns the binding, instead
 * of that machinery calling the accessor — user code — a second time.
 */
export function _frameReads(): SubscriberHost[] | null {
  const sub = _t.e
  if (sub === null) return null
  const out: SubscriberHost[] = []
  const tail = sub._dt
  if (tail === null) return out
  for (let l: Link | null = sub._dh; l !== null; l = l.nd) {
    out.push(l.dep)
    if (l === tail) break
  }
  return out
}

/**
 * @internal Record `hosts` as reads of the current tracking frame, in order —
 * exactly what reading each source again would record, without re-running
 * the code that read them.
 */
export function _replayReads(hosts: readonly SubscriberHost[]): void {
  const sub = _t.e
  if (sub === null) return
  for (let i = 0; i < hosts.length; i++) link(hosts[i] as SubscriberHost, sub)
}

/**
 * The subscriber `_sampleReads` tracks into. Permanently marked DIRTY, so a
 * write during the sample never queues it (marking stops at marked nodes);
 * its edges are dropped before `_sampleReads` returns.
 */
class SampleNode implements Owned {
  _f = F_DIRTY
  _dh: Link | null = null
  _dt: Link | null = null
  // The run the sample stands in for is created later (a boundary's first
  // run, see runtime-dom's `FirstRun`); until it releases what the sample
  // created (`_releaseRun`), that work is owned through the sample by the
  // run the sample happened in.
  _o: Owned | null = _owner()
}

/**
 * @internal Evaluate `fn` once in its own tracking frame and return its value,
 * appending every source it read to `reads`. No subscription survives.
 */
export function _sampleReads<T>(fn: () => T, reads: SubscriberHost[]): T {
  const node = new SampleNode()
  const prev = _t.e
  _t.e = node
  try {
    return fn()
  } finally {
    _t.e = prev
    for (let l = node._dh; l !== null; l = l.nd) reads.push(l.dep)
    unlinkAllDeps(node)
  }
}
