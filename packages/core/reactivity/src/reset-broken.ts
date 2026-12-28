/**
 * What is broken on the page: whatever an update runs that threw when it last
 * ran, however long ago. It shows what it showed before, and that can be the
 * user who left. So what is still broken at the end of a reset is an error of it.
 *
 * A binding or a computed (`user().name`, when there is nobody) runs once more
 * then ({@link askBroken}): it may be right by now. An `effect()`, a condition, a
 * list, a text without a binding or a `subscribe()` listener only counts, because
 * one more run of an effect could send something twice. It counts no more when it
 * has run in a later pass, or is over ({@link stillBroken}).
 *
 * A computed that throws hands out its last value. The page the reset builds
 * could show it, so after a reset there is none ({@link forgetLast}).
 */
import {
  _b,
  _readers,
  type Answer,
  _reportLater,
  enqueuePendingNotification,
  type LazyNotify,
  type LazyTarget,
  type QueuedEffect,
  recomputeQueue,
} from './batch'
import { type ComputedFn, propagateEagerChange } from './computed'
import { _errorHandler, type PagePart } from './effect'
import { isClient } from './environment'

export type TakeError = (err: unknown, part?: PagePart) => void

/** Who takes the errors now: resets can overlap (a double click), and each is told. */
const takers = /* @__PURE__ */ new Set<TakeError>()

interface Broken {
  readonly ref: WeakRef<PagePart>
  /** Not in the set below: what threw can hold the part. */
  err: unknown
  /** Whether it can be asked to run again. */
  readonly ask: boolean
  /** The pass it threw in (`_vg` in ./batch). In another one it has run again since, and well. */
  pass: number
}

/** What threw when it last ran. Held weakly, so a part that left the page is not kept by this. */
const broken = /* @__PURE__ */ new Set<WeakRef<PagePart>>()
const known = /* @__PURE__ */ new WeakMap<PagePart, Broken>()
const sweep = { at: 64 }

/** The computeds that threw since the last reset. Not there before the first one. */
const since: { reset?: WeakSet<LazyTarget> } = {}

/** From now on every value a computed has is the old user's. */
export function forgetValues(): void {
  since.reset = new WeakSet()
}

/**
 * This computed and all that read it, when they are computeds only: nobody shows
 * the value. `null` when something else reads one of them.
 *
 * With `asked` also `null` when the flush refreshes one of them just now. Then
 * this one is evaluated because something changed, not for code that called it.
 */
function unread(c: LazyTarget, asked?: true): Set<LazyTarget> | null {
  const all = new Set([c])
  // It grows while it is walked.
  for (const one of all) {
    const refresh = one as unknown as (typeof recomputeQueue)[number]
    // Its turn has come. One that had its turn before is clean, or booked again.
    if (asked && refresh._rq === 0 && recomputeQueue.includes(refresh)) return null
    for (const r of _readers(one)) {
      const by = (r as LazyNotify)._c ?? (r as LazyNotify)._e
      if (!by) return null
      all.add(by)
    }
  }

  return all
}

/**
 * A computed threw. When only computeds read it at the end of the update, and none
 * of them is read, nobody needed the value: the next read of any of them evaluates
 * again, and tells. Without `resetScope()` only its own readers are looked at.
 */
function computedThrew(c: LazyTarget, err: unknown, at: Answer): boolean {
  const asked = unread(c, true)
  _reportLater(() => {
    const now = asked ? null : unread(c)
    if (now === null) _errorHandler(err, c as LazyTarget & PagePart, undefined, at)
    else for (const one of now) if (!one._disposed) one._dirty = 2
  })

  return forgetLast(c)
}

/**
 * `c` threw. The first time after a reset its last value can be the old user's,
 * and nothing says whether it is: it gives `undefined`, as on a page just
 * loaded, and whoever shows the last value is told.
 */
function forgetLast(c: LazyTarget): boolean {
  if (!since.reset || since.reset.has(c)) return false
  since.reset.add(c)
  const read = c as ComputedFn<unknown>
  read._value = undefined
  propagateEagerChange(read)

  return true
}

function remember(part: PagePart, err: unknown, pass?: number): void {
  const before = known.get(part)
  if (before) return void Object.assign(before, { err, pass: pass ?? passOf(part) })
  if (broken.size === sweep.at) {
    for (const ref of broken) if (!stillBroken(ref)) broken.delete(ref)
    sweep.at = 2 * broken.size + 64
  }
  const ref = new WeakRef(part)
  known.set(part, { ref, err, ask: pass === undefined, pass: pass ?? passOf(part) })
  broken.add(ref)
  _b.w = forget
}

/** The last one it ran in. */
const passOf = (part: PagePart): number => (part as QueuedEffect)._vg ?? 0
/** `EQ.Gone` in ./batch: a text that has left the page. */
const GONE = 3

/** The part, unless it left the page or has run again since. */
function stillBroken(ref: WeakRef<PagePart>): PagePart | undefined {
  const part = ref.deref()

  return part && (part as QueuedEffect)._eq !== GONE && known.get(part)?.pass === passOf(part) ? part : undefined
}

/** They run now, not in a pass, or are gone. */
function forget(...parts: (PagePart | null | undefined)[]): void {
  for (const part of parts) {
    const one = part && known.get(part)
    if (!one) continue
    broken.delete(one.ref)
    known.delete(part)
  }
  if (broken.size === 0) _b.w = null
}

/** From now on every error of an update is heard here first. Calling it again changes nothing. */
export function hearErrors(): void {
  // Not on a server: nothing is shown there, and nobody ends what a request made.
  if (isClient) _b.t = computedThrew
  _b.h = (err, part, pass) => {
    if (telling.app) return false
    if (part && isClient) remember(part, err, pass)
    // What nothing shows is no part of the page.
    if (part && isComputed(part) && unread(part)) return false
    for (const take of takers) take(err, part)

    return takers.size > 0
  }
}

const telling = { app: false }

/** Hand an error that was taken to the error handler of the app after all. Error monitoring has heard of it. */
export function tellApp(err: unknown): void {
  const g = globalThis as { __pyreon_report_error__?: unknown }
  const monitoring = g.__pyreon_report_error__
  g.__pyreon_report_error__ = undefined
  telling.app = true
  try {
    _errorHandler(err)
  } finally {
    telling.app = false
    g.__pyreon_report_error__ = monitoring
  }
}

/** Whoever changes the page answers for that update: `take` gets its errors instead of the error handler, until the returned function is called. */
export function takeErrors(take: TakeError): () => void {
  takers.add(take)

  return () => void takers.delete(take)
}

const isComputed = (part: PagePart): part is LazyTarget & (() => void) => '_dirty' in part

/** One that has left the page does nothing here. A computed runs when something still shows it, or when somebody reads it again. */
function ask(part: PagePart): void {
  if (!isComputed(part)) enqueuePendingNotification(part)
  else if (!part._disposed) {
    propagateEagerChange(part as ComputedFn<unknown>)
    part._dirty = 2
  }
}

/** What can be asked runs again, in the update that is open, as if what it reads had changed. */
export function askBroken(): void {
  for (const ref of [...broken]) {
    const part = stillBroken(ref)
    if (!part || !known.get(part)!.ask) continue
    forget(part)
    ask(part)
  }
}

/** What is broken now, and what each threw last. */
export function brokenNow(): Map<PagePart, unknown> {
  const errors = new Map<PagePart, unknown>()
  for (const ref of broken) {
    const part = stillBroken(ref)
    // What nothing shows is no part of the page.
    if (part && !(isComputed(part) && unread(part))) errors.set(part, known.get(part)!.err)
  }

  return errors
}
