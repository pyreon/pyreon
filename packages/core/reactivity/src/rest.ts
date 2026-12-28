import {
  _b,
  _placeOf,
  _readers,
  enqueuePendingNotification,
  type LazyNotify,
  type LazyTarget,
  type QueuedEffect,
} from './batch'

// ─── Content that leaves rests ──────────────────────────────────────────────
//
// An animation keeps content on the page after the condition around it has removed it.
// Nothing in it runs from then on: it would see a state in which it should not be there
// (`user().name`, when there is nobody). It is a pause, and not the end. When the leave is
// cancelled, all that has missed a change runs once, with what is there then. When the
// content goes, what it has missed never runs, and its cleanups run as for all content.
//
// Every run asks for its owners already (`_waits` in ./batch), and in here is the second
// question: does one of them rest? A module of its own, so that only a page with something
// that leaves loads it.

/** The owners whose content rests, each with what would have run in it since. */
const resting = new Map<QueuedEffect, Set<QueuedEffect>>()

/** `_b.l`: does `run` rest? It is kept for later then. Without an owner, `run` is what failed. */
function rests(run: QueuedEffect | LazyTarget | undefined, owner?: QueuedEffect | null): boolean {
  if (!owner) return !!run && '_dirty' in run && isMissed(run)
  const missed = resting.get(owner)
  if (!missed) return rests(run, owner._o)
  missed.add(run as QueuedEffect)
  // A disposer writes only to what has the field (`_dropRunner`).
  ;(run as QueuedEffect)._eq ??= 0

  return true
}

/**
 * A computed threw. When everything that reads it rests, nobody needs the value now, and nobody is told. It is evaluated
 * again when that goes on: a computed that threw counts as fresh and has its last value, and no reader hears of it.
 * Not one without a reader: a call that nobody tracks has read it, an event handler for example.
 */
function isMissed(computed: LazyTarget): boolean {
  const readers = _readers(computed)
  const is = readers.length !== 0 && readers.every((reader) => {
    const by = (reader as LazyNotify)._c ?? (reader as LazyNotify)._e

    return by ? isMissed(by) : !reader._l && rests(reader, _placeOf(reader)[0])
  })
  if (is && !computed._disposed) computed._dirty = 2

  return is
}

/** @internal From now on nothing in the content of `owner` runs. */
export function _rest(owner: QueuedEffect | null): void {
  if (!owner) return
  resting.set(owner, new Set())
  _b.l = rests
}

/**
 * @internal The content of `owner` is gone, or goes with `remove`: what it has missed never runs. It rests until then, also
 * when `remove` throws. In an update that is running, `remove` may only queue the owner. That is enough: an owner runs
 * before all that is in it.
 */
export function _endRest(owner: QueuedEffect | null, remove?: () => void): void {
  try {
    remove?.()
  } finally {
    resting.delete(owner!)
    if (resting.size === 0) _b.l = null
  }
}

/** @internal The content of `owner` goes on. What has missed a change runs once: it asks again, because an owner further in can rest. */
export function _wake(owner: QueuedEffect | null): void {
  const missed = resting.get(owner!)
  _endRest(owner)
  // 3: it was disposed in the meantime (`EQ.Gone`).
  for (const run of missed ?? []) if (run._eq !== 3) enqueuePendingNotification(run)
}

/**
 * @internal While a component builds its content: the outermost owner of that content. `decider` is the effect of the
 * component that says whether the content leaves, and the content waits for it, as for every owner. `null` when the
 * content has no owner in this component: it is always there, so it never rests.
 */
export function _contentOf(decider: QueuedEffect): QueuedEffect | null {
  let o = _b.o
  while (o && o._o !== decider && o._o !== decider._o) o = o._o ?? null
  if (o) o._o = decider

  return o
}
