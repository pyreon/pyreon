import { _errorHandler, _of, type ErrorListener, type PagePart } from './effect'
import type { WithUsers } from './reset-registry'
import { _t } from './tracking'

// Batch multiple signal updates into a single notification pass.
//
// TWO-TIER FLUSH — every computed value settles before any effect runs, so a
// deep cascade can never have an effect read a stale upstream value:
//
//   Tier 1 (`recomputeQueue`) — computed refreshes. EVERY computed's
//   source-subscribed callback is a dirty-mark-only + idempotent NOTIFY, run
//   INLINE during the write's notify phase, so a pure lazy-computed cascade
//   never touches a queue at all. An `{ equals }` computed's notify also books
//   a guaranteed evaluation here (`enqueueEagerRefresh`).
//
//   Tier 2 (`curEffects`/`nextEffects`) — effects, multi-pass. Within-pass
//   dedup keeps the single-fire contract; cross-pass re-fire unblocks control
//   flow that re-renders on its own dispatch (ErrorBoundary's handler calling
//   `error.set(err)` during the run that mounted the throwing child).
//
// Both tiers are ARRAYS + intrusive flags rather than Sets: Set hashing on
// function-object keys dominated the wide-fan-out hot path. This is the
// array-of-closures analogue of Preact's intrusive-linked-list + NOTIFIED-
// bitflag batching.
//
// Cascade-graph invariants are fuzzed in `tests/batch.test.ts`.

/**
 * Batch / drain state as fields of one `const` object, not module-level `let`s:
 * V8 pays a context load plus a TDZ hole check per access to a module `let` and
 * hoists neither across calls. See the measurement on `TrackingFrame` in
 * tracking.ts.
 */
interface BatchState {
  /** Open batch windows (explicit `batch()` and inline write windows). */
  d: number
  /**
   * Monotonic effect-pass generation, never reset — monotonicity is what makes
   * stale generations from prior passes/drains automatically read as "not
   * visited" (see `QueuedEffect._vg`).
   */
  g: number
  /** Re-entrancy guard for the deferred `_lazyDirtyStack` drain. */
  r: boolean
  /** Current inline recursion depth of `propagateLazyDirty`. */
  c: number
  /** 0: no flush is running. 1: a flush. 2: a flush, in an effect pass. */
  f: 0 | 1 | 2
  /** The owner of what is created now: the innermost `effect()` (or text slot) that is running. */
  o: Owner | null
  /** The stamp of an owner found clear since the last booking (see `EQ`), or -1: none is. */
  v: number
  /** The last stamp given out. */
  n: number
  /**
   * `runAgain`, put here by `signal()`: only a write can ask for it, and a page
   * without a signal does not have to load the queues.
   */
  a: ((run: QueuedEffect) => void) | null
  /** `g` when this flush began: a run whose `_vg` is not above it has not run in this flush. */
  s: number
  /**
   * What this pass did, in bits. 1: ran something that had not run in this flush.
   * 2: and that is older than the flush. 8: built something new.
   */
  p: number
  // What `resetScope()` puts here (./reset-broken); an app without it carries none of that, and a build without users
  // does not ask for it either (`WithUsers` in ./reset-registry).
  /** Hears every error first, and says whether it takes it. The other two only in a browser. */
  h: ErrorListener | null
  /** Handles a computed that threw (`evalThrew` in ./computed). Says whether its last value is dropped. */
  t: ((c: LazyTarget, err: unknown, at: Answer) => boolean) | null
  /**
   * Told of an effect or a listener that is over, or that runs without being queued (what is queued has `_vg`): it may be
   * one that threw. There only while something has.
   */
  w: ((run: (() => unknown) | null, other?: (() => unknown) | null) => void) | null
  /**
   * There only while content leaves (./rest). Does this run rest? Without an owner it is asked about something that failed:
   * does nobody need it now? And for the moment in which a run is called only to answer (`_placeOf`).
   */
  l: ((run: QueuedEffect | LazyTarget | undefined, owner?: Owner | null, place?: unknown) => boolean) | null
  /** How often something was read that the server cannot know (./browser-signal). Only compared: did this content read one? */
  u: number
  /** Something threw while nobody heard it: `resetScope()` may be loaded long after, and cannot ask what is broken. */
  e: boolean
  /**
   * Put here by the first error boundary (error-boundary.ts in @pyreon/core): shows what `part` threw in the nearest
   * one. `at` is when it failed, and where a computed without a reader was read. Says whether a boundary took it.
   */
  x: ((err: unknown, part: PagePart, at?: Answer) => boolean) | null
  /** Not `null` while a run is called only to answer: what it has answered (`_placeOf`). */
  q: Answer | null
  /** How many fallbacks the error boundaries have shown. Only compared: did something fail before this one was shown? */
  k: number
}

/**
 * What a run answers when it is asked where it belongs: the owner of its content, and the context it was made in. For a
 * computed without a reader, where it was read. `failedAt`: `_b.k` when something failed there.
 */
export type Answer = readonly [owner?: Owner | null | undefined, place?: unknown, failedAt?: number]

export const _b: BatchState = {
  d: 0,
  g: 1,
  r: false,
  c: 0,
  f: 0,
  o: null,
  v: -1,
  n: 3,
  a: null,
  s: 0,
  p: 0,
  h: null,
  t: null,
  w: null,
  l: null,
  u: 0,
  e: false,
  x: null,
  q: null,
  k: 0,
}

// Tier-1 entries clear their flag BEFORE running (the array analogue of
// delete-before-run) so a genuine post-visit re-dirty RE-PUSHES the entry and
// the length-re-reading drain visits it again — see `drainQueuesLocked`.
interface QueuedRefresh {
  (): void
  /** @internal tier-1 membership flag — 1 = queued, 0/undefined = idle. Created lazily on first enqueue. */
  _rq?: 0 | 1
}

export const recomputeQueue: QueuedRefresh[] = []

// Effect-queue intrusive fields. `effect()` creates them up front (see the
// comment there: lazily created, V8 dispatched queued runs measurably slower);
// everything else that can be enqueued — `renderEffect` runs, `direct`
// updaters, raw `subscribe` listeners — gets them on first enqueue, so a
// binding that is never queued stays a bare closure.
//   `_eq` — queue membership. Cur/Next are mutually exclusive in time (an effect
//           leaves `curEffects` before it can enter `nextEffects`), so one
//           tri-state field dedups BOTH queues.
//   `_vg` — pass GENERATION it last ran in. `_vg === _b.g` ⇔ "already ran
//           this pass" → a re-enqueue routes to the NEXT pass. The monotonic
//           counter replaces a Set's wholesale `.clear()` with an O(1) bump.
//           Negative: it has not been queued yet, and `effect()` made it in a
//           flush, in the generation `-_vg`.
// Never-enqueued effects, raw `subscribe` listeners and `direct` updaters read
// these as undefined/falsy — correctly "not queued, not visited".
// The `_eq` of an idle OWNER (see "Content waits for its owner") also says what is
// known about it. From 4 up: clear, neither it nor an owner above it is queued,
// as long as the number is `_b.v`. Negative: undecided in the pass `-_eq`.
// `Gone`: a direct updater that was queued once and is disposed (direct.ts).
const enum EQ {
  Idle = 0,
  Cur = 1,
  Next = 2,
  Gone = 3,
}

/** Stands for an owner that is not there yet (`RunCapture`), or for none ({@link _alone}). It is never queued. */
export interface OwnerToBe {
  _eq: number
  _o: Owner | null
  /** Only {@link _alone}: the context of the code that this content does not belong to. */
  _at?: unknown
}

/** What content belongs to. */
export type Owner = QueuedEffect | OwnerToBe

export interface QueuedEffect {
  (): void
  _eq?: number
  _vg?: number
  /** The owner of an owner: what was running when it was created. */
  _o?: Owner | null
  /** Only an {@link OwnerToBe} has it. */
  _at?: undefined
  /** The pass in which it runs whatever its owners do: it has waited one pass. */
  _w?: number
  /** A binding that was asked for another run in its first one (`askedBinding` in effect.ts). */
  _ag?: boolean
  /** A listener that the application gave to `subscribe()` or `direct()`. Its own code decides what a call does. */
  _l?: true
  /** It only asks somebody for something, such as a turn (`_asksOnly`). */
  _as?: true
  /** Dev only: its name or place, for the warning about an endless loop. */
  _label?: string
}

const curEffects: QueuedEffect[] = []
const nextEffects: QueuedEffect[] = []

// Every computed NOTIFY recompute carries `_rc = true` (stamped by
// `_markRecompute`). The enqueue router checks it FIRST because a MISS means an
// effect — the wide-fan-out hot path. An own boolean read replaced a
// `WeakSet.has`: every effect fn shares one shape, so the absent-property read
// is an inline-cache hit rather than a hash lookup (measured −13% V8 wide
// fan-out, and see the PR for JSC). A plain field also costs a computed nothing
// beyond its existing property storage, where the set held a weak entry each.

// The limit of a flush that does not come to rest: a budget, from which each pass
// takes its cost, by what it did (`_b.p`).
// - It got to an `effect()` that is older than the flush and had not run in it:
//   nothing. There are only so many of those, so this is progress and never a loop.
//   Ten thousand rows that each write the offset of the next one take as many passes.
// - Everything it ran had run in this flush before: 144, so 64 of these. That is 32
//   rounds, times two, because a run may wait one pass for its owner in each round.
// - It got to another run that had not run yet: 1. It may have been made in this
//   flush. Only `effect()` has a place to say so: a binding or a listener has no
//   queue fields before it is queued, and they would cost each of them 40 B.
// - It did that, and built more of them: 9, so 1,024 of these. A loop that mounts
//   new content every time gets to a new run every time.
//
// This counts passes, not runs. A run that makes the next run and then writes what
// that one reads makes the SAME pass longer, and nothing here ends that.
const PASS_BUDGET = 9216
const REPEAT_COST = 144

// Fused-cascade back-ref: `_markRecompute` stamps a LAZY computed's read fn onto
// its notify as `_c`, letting `propagateLazyDirty` walk a single-subscriber chain
// ITERATIVELY over plain fields instead of paying a recompute check + closure call
// + re-entry per hop. An EAGER (`{ equals }`) notify does MORE than dirty-marking
// (it books a tier-1 refresh unconditionally, so the gate sits at its OWN node)
// so it is deliberately NOT stamped; the walk routes `_c`-less recomputes through
// their own closure and treats a `_c`-less NON-recompute as a genuine runner.
// Structural interface — batch.ts must not import computed.ts (layer order).
/** Anything that carries two-tier tracking-subscriber storage (signal or computed). */
interface LazySource {
  _s1: (() => void) | null
  _s: Set<() => void> | (() => void) | null
}

/**
 * A computed's staleness, ordered so a stronger mark is the larger number:
 *  - `CLEAN` (0): the cached value is current.
 *  - `STRICT CHECK` (1): reached only BELOW a node that gates on its own — an
 *    `{ equals }` computed, a computed with direct updaters, or a fan-out whose
 *    owner is booked for a gated refresh. Such nodes used to be left unmarked,
 *    so a pull inside a batch returned their stale cache. Marked now, the read
 *    resolves its deps first (`checkDirty` in computed.ts) and evaluates only
 *    if one really changed — exactly as quiet as when it was unmarked (a node
 *    whose `fn` builds a fresh object would otherwise re-notify its runners).
 *  - `DIRTY` (2): a source it read changed, or it sits below a marked node on
 *    an ordinary path (as before). The read re-evaluates.
 *  - 3: disposed while marked (computed.ts `dispose`); never strengthened.
 *  - 4: server only, one value per request (./request-computeds); linked to no
 *    source, so never marked again.
 * Plain number literals at every use site (not a `const enum`, which does not
 * inline across modules under isolated transpilation).
 */
export type Stale = 0 | 1 | 2 | 3 | 4

export interface LazyTarget extends LazySource {
  _dirty: Stale
  _disposed: boolean
  _d1: (() => void) | null
  _d: Set<() => void> | null
}

export interface LazyNotify {
  (): void
  /** @internal true on every computed notify (lazy AND eager). */
  _rc?: boolean
  /** @internal back-ref to the lazy computed read fn (the field carrier). */
  _c?: LazyTarget
  /** @internal the same for one with `equals`, which the dirty walk must call. */
  _e?: LazyTarget
}

/**
 * Mark a callback as a computed NOTIFY recompute (from `computedLazy` /
 * `computedWithEquals` at creation). Notifies are dirty-mark-only + idempotent,
 * so dispatch sites run them INLINE during the write's notify phase.
 *
 * `target` (LAZY only) is the computed's read fn, stamped as `notify._c` so the
 * dirty cascade can walk chains without calling the closure. The inlined walk
 * body MUST stay in lock-step with `computedLazy`'s recompute.
 */
export function _markRecompute(fn: () => void, target?: LazyTarget, eager?: boolean): void {
  ;(fn as LazyNotify)._rc = true
  if (target === undefined) return
  if (eager) (fn as LazyNotify)._e = target
  else (fn as LazyNotify)._c = target
}

/**
 * The canonical LAZY-computed notify body: mark `c` dirty (idempotent — a
 * diamond re-visit early-returns), DEFER its direct updaters to the batch drain
 * (glitch-freedom — see computed.ts), then cascade into subscribers.
 * `propagateLazyDirty`'s single-subscriber walk INLINES this body as its loop
 * (deliberate fusion) — keep the two in lock-step.
 */
export function _markLazyAndPropagate(c: LazyTarget, level: 1 | 2): void {
  const st = c._dirty
  if (st !== 0) {
    // Already marked, so its subscribers were already reached (or it is booked
    // for a tier-1 refresh that will reach them on a real change). Only
    // strengthen the mark; never cascade again (the diamond dedup). 4
    // (disposed while marked) is never strengthened.
    if (st < level) c._dirty = level
    return
  }
  if (c._disposed) return
  c._dirty = level
  // A DIRECT updater (`_bindText` / `_bindDirect`) is a RUNNER: it fires and
  // writes the DOM. Under value gating we must not fire it before knowing the
  // value actually changed, so book the tier-1 refresh instead and let the
  // gate decide. `dispatchEagerChange` re-enqueues the updaters on a real change.
  // The tracking subscribers below are STILL marked: a computed left clean
  // under a marked one would answer a pull inside the batch with its stale
  // cache. They are marked STRICT CHECK, which re-evaluates nothing unless `c`
  // really changes. Below a STRICT node, marks stay STRICT.
  let deep: 1 | 2 = level === 1 ? 1 : 2
  if (c._d1 !== null || c._d !== null) {
    enqueueEagerRefresh(c as unknown as () => void)
    deep = 1
  }
  // `c` is BOTH the storage host to walk and the gate owner: a runner found
  // below it must gate HERE rather than be enqueued.
  const s1 = c._s1
  if (s1 !== null) {
    // Re-visit fast exit — the diamond's second path: the sole subscriber is a
    // lazy computed that is already marked, so only strengthen it (the same
    // step the walk's first hop would take) and skip the non-inlinable walk.
    if (c._s === null) {
      const n = (s1 as LazyNotify)._c
      if (n !== undefined) {
        const ns = n._dirty
        if (ns !== 0) {
          if (ns < deep) n._dirty = deep
          return
        }
      }
    }
    propagateLazyDirty(c, c, deep)
  } else if (c._s !== null) propagateLazyDirty(c, c, deep)
}

/**
 * Book a guaranteed tier-1 evaluation of an `{ equals }` computed — called by
 * its notify with the computed's READ function (whose dirty branch is the
 * refresh: verify-eval + equals gate + propagate-on-change).
 */
export function enqueueEagerRefresh(refresh: () => void): void {
  const q = refresh as QueuedRefresh
  if (q._rq !== 1) {
    q._rq = 1
    recomputeQueue.push(q)
  }
  // Also when it is booked already: an owner may have read it, and run, since then.
  if (_b.f === 2) undecided(q as unknown as LazyTarget)
}

// ─── Content waits for its owner ────────────────────────────────────────────
//
// The effect that created some content (a `<Show>`, a list, an effect holding
// nested effects) OWNS it, and may be about to remove it. So nothing in the
// content runs while an owner above it is queued: the owner runs first, in the
// place of its first queued content, and either removes the content or leaves it
// to run next. Everything else keeps its order, so an effect that measures the
// page after a binding still sees what that binding wrote.
//
// A run therefore never sees a state its owner would have removed it for:
// `<Show when={hasUser}><p>{user().name}</p></Show>` with a computed condition
// used to read `null.name`, because the computed is evaluated after the runs
// that read `user` directly are queued.
//
// A run waits for a pass at most once before it runs. Rows that write what their
// list is computed from would otherwise get one pass each.

/**
 * Did `run` have to wait for an owner? Then it has been taken care of (run after
 * its owners, queued for the next pass, or kept because its content rests) and the caller returns. The same when it
 * is only asked where it belongs (`_placeOf`).
 */
export function _waits(owner: Owner | null | undefined, run: QueuedEffect, place?: unknown): boolean {
  return (_b.f !== 0 && !!owner && owner._eq !== _b.v && runOwners(owner, run)) || (_b.l !== null && _b.l(run, owner, place))
}

function runOwners(owner: Owner, run: QueuedEffect): boolean {
  if (_b.v < 0) _b.v = ++_b.n
  let clear = true
  let o: Owner | null | undefined
  for (o = owner; o && o._eq !== _b.v; o = o._o) {
    if (o._eq === EQ.Cur) {
      take(o as QueuedEffect)
      // Queued while the owner runs: an owner that removes it takes it out.
      run._eq = EQ.Cur
      // It waits for its own owners first, so the outermost one decides first.
      attempt(o as QueuedEffect)
      if (run._eq === EQ.Cur) {
        run._eq = EQ.Idle
        // Again from the start: it may have another owner to wait for.
        run()
      }

      return true
    }
    if (o._eq === EQ.Next || o._eq === -_b.g) {
      // Only the next pass can tell whether this owner keeps its content.
      if (run._w !== _b.g) {
        // The next pass: `_b.g` moves on when this one ends and when that one starts.
        run._w = _b.g + 2
        run._eq = EQ.Next
        nextEffects.push(run)

        return true
      }
      clear = false
    }
  }
  // Each owner is looked at once per booking, however much content it has.
  if (clear) for (o = owner; o && o._eq !== _b.v; o = o._o) o._eq = _b.v

  return false
}

/**
 * An effect booked this computed in the middle of a pass, so it is evaluated
 * after the pass: until then nobody knows whether the owners that read it run.
 * It is not evaluated right away, because an effect that has yet to run may write
 * the other half of what it reads.
 */
function undecided(c: LazyTarget): void {
  _b.v = -1
  // Only an owner has `_o`. One that is queued already stays queued.
  for (const r of _readers(c)) {
    if (r._o !== undefined && r._eq !== EQ.Cur && r._eq !== EQ.Next) r._eq = -_b.g
  }
}

/**
 * A direct updater is disposed. Queued, it does not run any more; what it threw in
 * this update is not reported; and as an owner (a text slot) it lets go of its own.
 * Only what is there is written: a field on a function that has none costs an
 * allocation, for every binding of a page that goes.
 */
export function _dropRunner(run: QueuedEffect): void {
  if (run._eq !== undefined) run._eq = EQ.Gone
  if (run._o) run._o = null
}

/** Every runner that reads this computed, tracking or direct. */
export function _readers(c: LazyTarget): QueuedEffect[] {
  const s = c._s
  return [c._s1, c._d1, ...(typeof s === 'function' ? [s] : (s ?? [])), ...(c._d ?? [])].filter((r) => r !== null)
}

/**
 * The owner of what is created now. Every new run asks for it, now or for a mount
 * that happens later (`_ownContent`), so a pass in which somebody asks builds
 * something.
 */
export function _contentOwner(): Owner | null {
  _b.p |= 8
  return _b.o
}

/**
 * Run `mount` with `slot`, the updater of a text slot, as the owner of what it
 * creates: the slot replaces that content on its next run.
 */
export function _ownContent<T>(slot: Owner | null, mount: () => T): T {
  if (slot === null) return mount()
  const owner = _b.o
  // Kept from the first time: a direct updater re-runs with no owner around it.
  if (slot._o === undefined) slot._o = owner
  _b.o = slot
  try {
    return mount()
  } finally {
    _b.o = owner
  }
}

// ─── Errors of an update ────────────────────────────────────────────────────
//
// A reader that throws does not stop the others, and it is not the business of the
// code that wrote the signal: the update goes on, the write returns, and the error
// goes to the error handler when the update is over. An update is everything from
// the outermost write or `batch()` to the end of its flush. Only the body of that
// `batch()` is the writer's own code, so its error is thrown there, after the
// readers have run.
//
// Reported at the end, because only then is it known whether the reader that
// failed still exists: an error of a binding that the same flush removed is not an
// error of the page. An `effect` does more than write to the page: its error goes to
// the handler removed or not, and at once unless an error boundary can take it.
//
// In a page with an error boundary, what failed asks for the nearest one first, as a
// component that throws does (`_b.x`).

/** Each reports its error, or nothing when the reader that failed is gone. */
const failed: (() => void)[] = []

/** Report at the end of the update, or now when none is running. A reader that is called directly runs before the flush. */
export function _reportLater(report: () => void): void {
  if (_b.d) failed.push(report)
  else report()
}

/**
 * Run a reader; what it throws is reported when the update is over, unless it is a
 * direct updater that is gone by then. The caller has a batch window open.
 */
export function attempt(run: QueuedEffect): void {
  try {
    run()
  } catch (err) {
    readerFailed(run, err)
  }
}

/** Not in `attempt`: V8 inlines that into the flush by its size, and with this in it a `renderEffect` took 8 % more instructions. */
function readerFailed(run: QueuedEffect, err: unknown): void {
  // `_dropRunner` marks what has this field: a reader called directly was never queued.
  run._eq ??= EQ.Idle
  // The pass it threw in. It may run well in a later one of the same update.
  const pass = (globalThis as WithUsers).__PYREON_USERS__ === false ? undefined : (run._vg ?? 0)
  failed.push(() => {
    if (run._eq !== EQ.Gone) _errorHandler(err, run, pass)
  })
}

/**
 * @internal Where a binding or an effect was made: its owner, and its context. The error boundary around it is found
 * there. Empty for one that is over.
 *
 * A run keeps its context in its closure, because a field on each binding would cost an allocation. So it is called
 * here, in a state in which it does nothing but answer. Never for a listener of the application (`_l`), and only when
 * no update is running.
 */
export function _placeOf(run: QueuedEffect): Answer {
  const rests = _b.l
  let answer: Answer = (_b.q = [])
  _b.l = answers
  try {
    run()
    answer = _b.q
  } catch {
    // It ran instead of answering. The state goes back all the same: no binding of the page runs in this one.
  }
  _b.l = rests
  _b.q = null

  return answer
}

const answers: NonNullable<BatchState['l']> = (_run, owner, place) => {
  _b.q = [owner, place]

  return true
}

/**
 * The owner of what a scope that lives on its own creates (a store, a shared theme): nothing, and it never runs. It says
 * what is around that scope: the context `at` of the code that used it first. An error in the scope is not one of the
 * boundaries there. A boundary in an app that the scope mounts is further in, and takes it.
 */
export const _alone = (at: unknown): OwnerToBe => ({ _eq: EQ.Idle, _o: null, _at: at })

/** Is it a binding or a listener? A computed goes before its readers, and an `effect()` or a slot before its content. */
export function ownsNothing(run: QueuedEffect): boolean {
  return run._o === undefined && (run as LazyNotify)._rc !== true
}

/**
 * Run the reader after one that was called directly. Nothing is queued: now.
 * Otherwise in the flush, in front of everything the first one queued, which is the
 * place it has when both are queued. Not now, because an owner of this one can be in
 * the queue, and only the flush runs owners first.
 */
export function attemptNext(run: QueuedEffect): void {
  if (curEffects.length === 0 && recomputeQueue.length === 0) attempt(run)
  else {
    // The first one may have queued it already: then that entry finds it idle.
    run._eq = EQ.Cur
    _b.v = -1
    curEffects.unshift(run)
  }
}

/**
 * @internal The body of a batch window threw. An inner window throws it to its
 * caller, who may catch it. For the outermost one it is an error of the update.
 */
export function _failBatch(err: unknown): void {
  if (_b.d > 1) throw err
  failed.push(() => {
    throw err
  })
}

/**
 * Every report runs, so every error is told. What throws here is the body of a
 * `batch()`, or the error handler: the writer gets the first of these. A handler
 * that throws again loses nothing by that, it was told the error it threw on.
 */
function reportFailed(): void {
  let first: { err: unknown } | undefined
  for (const report of failed.splice(0)) {
    try {
      report()
    } catch (err) {
      first ??= { err }
    }
  }
  if (first) throw first.err
}

export function batch(fn: () => void): void {
  _b.d++
  try {
    fn()
  } catch (err) {
    _failBatch(err)
  } finally {
    closeInlineBatch()
  }
}

/**
 * Open an inline batch window WITHOUT the per-call closure cost of `batch(fn)`.
 * The caller delivers its own notifications directly (signal.set's unbatched
 * single-write fast path), then MUST call {@link closeInlineBatch} in a
 * `finally`. Drain semantics are identical to `batch()` by construction — both
 * call the same `drainQueuesLocked`.
 *
 * @internal Used only by `@pyreon/reactivity`'s signal write path.
 */
export function openInlineBatch(): void {
  _b.d++
}

/**
 * @internal Pair of {@link openInlineBatch}. The outermost window flushes, and
 * reports the errors of the update.
 */
export function closeInlineBatch(): void {
  if (--_b.d !== 0) return
  if (recomputeQueue.length > 0 || curEffects.length > 0) {
    // Keep batching active during the flush so cascade notifications enqueue
    // (and dedup) into the same queues instead of firing inline.
    _b.d = 1
    drainQueuesLocked()
  }
  if (failed.length !== 0) reportFailed()
}

/**
 * A run that something asked for while the FIRST run was still going on, by
 * writing what that run had read. A run inside a run would build the same content
 * twice (#5499), so it comes right after the first one, or with the batch or
 * update that is open. A later run needs no such care: it is started with a batch
 * open, so what it writes is queued.
 */
export function runAgain(run: QueuedEffect): void {
  openInlineBatch()
  enqueuePendingNotification(run)
  closeInlineBatch()
}

/**
 * @internal `batch(fn)` without the closure, for a caller whose batched body is
 * plain code: `_openBatch(); try { body } catch (err) { _failBatch(err) } finally
 * { _closeBatch() }` is EXACTLY `batch(() => body)`: the same depth counter, ONE
 * flush when the outermost
 * window closes, the depth restored when the body throws, and a nested window
 * (or a nested `batch()`) only flushes with the outermost. Any core that
 * implements `batch` provides this pair as batch's own prologue and epilogue.
 * Consumer: `@pyreon/store`'s object-form `patch()`. Contract locked by
 * `tests/open-close-batch.test.ts`.
 */
export const _openBatch: () => void = openInlineBatch

/** @internal Pair of {@link _openBatch}. */
export const _closeBatch: () => void = closeInlineBatch

/**
 * @internal Whether this is called from inside an update: an open batch (an event
 * handler), a run, or a mount that an effect started. What a write made here changes
 * on the page changes when that work ends.
 */
export const _isInUpdate = (): boolean => _b.d !== 0 || _b.o !== null

/**
 * Empty a drain queue, skipping the store when it is already empty.
 *
 * `arr.length = 0` is a slow store on BOTH engines even when it changes
 * nothing: measured ~16ns on an already-empty array under V8 (node 26) and JSC
 * (bun 1.4), M3 Max. A drain truncates up to five queues per write, nearly all
 * of them already empty, and those stores were the largest self-time lines of
 * `drainQueuesLocked` in a diamond-into-effect profile.
 *
 * `runEffectPass` additionally empties a ONE-entry pass with `pop()`: V8's
 * `length = 0` on a non-empty array costs ~25ns and drops the backing store, so
 * the next drain's first `push` re-allocates. Popping in the tier-1 loop as well
 * was measured and rejected: it regressed a 50-deep chain read by an effect by
 * ~11% on V8 (an inlining-budget effect on `drainQueuesLocked`), so only the
 * effect pass pops.
 */
function clearQueue(q: unknown[]): void {
  if (q.length !== 0) q.length = 0
}

/** Take a run out of the current pass, to run it now. */
function take(run: QueuedEffect): void {
  run._eq = EQ.Idle // a re-enqueue now routes via _vg
  // Undefined on a binding that has never been queued: the first time, and its age
  // is not known (no comparison with it is true).
  const last = run._vg!
  if (!(last > _b.s)) _b.p |= -last <= _b.s ? 3 : 1
  run._vg = _b.g // mark visited this pass
}

/**
 * Run ONE effect pass over `curEffects`, then promote `nextEffects`.
 * `curEffects.length` is re-read each iteration so newly-enqueued (not yet
 * visited) effects run THIS pass — matching JS Set iteration semantics.
 */
function runEffectPass(): void {
  _b.g++
  _b.f = 2
  _b.p = 0
  const cur = curEffects
  for (let i = 0; i < cur.length; i++) {
    const fn = cur[i]!
    // An owner that has run already, in the place of its content.
    if (fn._eq !== EQ.Cur) continue
    take(fn)
    attempt(fn)
  }
  // A single-effect pass (the dominant shape: one write, one effect) empties
  // with `pop()`, which keeps the backing store; see `clearQueue`.
  if (cur.length === 1) cur.pop()
  else clearQueue(cur)
  // Promote next-pass entries (self-re-fire) into curEffects for the next pass.
  const next = nextEffects
  if (next.length > 0) {
    for (let i = 0; i < next.length; i++) {
      const f = next[i]!
      // Not one that was disposed meanwhile.
      if (f._eq !== EQ.Next) continue
      f._eq = EQ.Cur
      cur.push(f)
    }
    clearQueue(next)
  }
  // The pass is over: close its generation. `_vg === _b.g` means "already ran
  // in the pass that is RUNNING", and only while one runs may a re-enqueue be
  // parked in `nextEffects` — that queue was just promoted and is not looked
  // at again. Without this bump, an effect re-enqueued between passes (a
  // tier-1 refresh after the pass re-queues an effect that ran in it) landed
  // in `nextEffects` after the promotion, the drain loop saw both live queues
  // empty and exited, and the effect never re-ran: a lost update.
  _b.g++
  _b.f = 1
}

/** A flush reached one of its limits: say so. The caller drops what is still queued. */
function reportDropped(): void {
  if (process.env.NODE_ENV !== 'production') {
    // Name the dropped effects that have a name or a known place.
    const droppedCount = curEffects.length
    const labels: string[] = []
    for (const notify of curEffects) {
      const label = notify._label
      if (label) labels.push(label)
      if (labels.length >= 5) break
    }
    const labelHint = labels.length
      ? ` Sample labels: ${labels.join(', ')}${droppedCount > labels.length ? `, …${droppedCount - labels.length} more` : ''}.`
      : ''
    // oxlint-disable-next-line no-console
    console.warn(
      `[pyreon] batch effect flush exceeded MAX_PASSES (${PASS_BUDGET / (_b.p & 1 ? _b.p : REPEAT_COST)}) — possible infinite re-enqueue loop. ` +
        `${droppedCount} pending effects dropped.${labelHint} ` +
        'Common cause: an effect that writes to a signal it also reads, without a guard. ' +
        'See packages/core/reactivity/src/batch.ts for the multi-pass flush contract.',
    )
  } else {
    // Surface in production TOO — dropping queued effects leaves the
    // reactive graph inconsistent (some ran, some didn't), a silent
    // correctness failure. Deliberately terse: the detailed message and
    // label scan live in the dev branch, which tree-shakes out of prod.
    // oxlint-disable-next-line no-console
    console.error('[pyreon] MAX_PASSES exceeded — effects dropped (effect writing a signal it reads?)')
  }
}

/**
 * Drain both queues to empty. Caller must hold `_b.d = 1` (so cascade
 * notifications enqueue instead of dispatching inline); this function resets
 * `_b.d` to 0 in its `finally` regardless of outcome.
 *
 * What it runs is not part of the run that wrote (an effect that writes in its
 * first run flushes in the middle of it), so that run's tracking frame is closed
 * meanwhile, as in `runUntracked`: a listener or a `_bind` opens none of its own,
 * and its reads would become dependencies of the writer. The owner frame of a
 * component that is being built is closed for the same reason: its throw would end
 * the bindings of whatever the write updated.
 */
function drainQueuesLocked(): void {
  const { e: reader, n: collector } = _t
  const frames = _of.d
  _t.e = _t.n = null
  _of.d = 0
  _b.f = 1
  _b.s = _b.g
  try {
    // Outer loop alternates tier-1 and tier-2 until both queues are empty: an
    // effect can write a signal whose subscribers include `{ equals }` notifies,
    // and those refreshes must drain BEFORE the next effect pass so downstream
    // effects see the propagated dirty flag. The limits are of effect-tier passes
    // only — recomputes converge via the `equals` short-circuit.
    let left = PASS_BUDGET

    // FAST PATH — the dominant case: effects only, no cascade, one pass. Falls
    // through to the general loop (as pass 2+) if that pass enqueued follow-up
    // work, with identical run-counts: the first pass is never a repeat. Skipping
    // tier-1 is sound because we gate on `recomputeQueue.length === 0`.
    if (recomputeQueue.length === 0 && curEffects.length > 0) {
      runEffectPass()
      // No follow-up work → done in one pass. Otherwise fall through to the
      // general loop from pass 2.
      if (recomputeQueue.length === 0 && curEffects.length === 0) {
        return
      }
    }

    while (recomputeQueue.length > 0 || curEffects.length > 0) {
      // Tier 1 — CLEAR-FLAG-BEFORE-RUN cascading iteration. The loop re-reads
      // `recomputeQueue.length`, so an entry that was visited, flag-cleared and
      // then re-PUSHED is visited again. That re-push is the topo-staleness fix:
      // when an upstream `{ equals }` computed refreshes LATER in the drain
      // (subscription order != topo order) and re-dirties an already-visited
      // entry through a lazy intermediate, the re-notify re-enqueues it instead
      // of being dropped by dedup. Converges because each refresh no-ops unless
      // `_dirty` is set and `equals` short-circuits repeated propagation.
      for (let i = 0; i < recomputeQueue.length; i++) {
        const r = recomputeQueue[i]!
        r._rq = 0 // consumed — a genuine post-visit re-dirty re-pushes
        attempt(r)
      }
      clearQueue(recomputeQueue)

      // Tier 2 — ONE effect pass; the intrusive flags handle within-pass dedup
      // and cross-pass re-fire routing. Then loop back to tier 1 for anything
      // the effects enqueued.
      if (curEffects.length > 0) {
        if (left <= 0) {
          reportDropped()
          // Drop the queue so subsequent batches start clean — the `finally`
          // resets the intrusive flags on the dropped entries.
          break
        }
        runEffectPass()
        left -= _b.p & 2 ? 0 : _b.p & 1 ? _b.p : REPEAT_COST
      }
    }
  } finally {
    // Reset intrusive membership flags on anything still queued (MAX_PASSES broke
    // out) so the next batch starts clean. `_vg` is generation-based and
    // self-stales. No-ops on the normal completion path.
    for (let i = 0; i < curEffects.length; i++) curEffects[i]!._eq = EQ.Idle
    clearQueue(curEffects)
    for (let i = 0; i < nextEffects.length; i++) nextEffects[i]!._eq = EQ.Idle
    clearQueue(nextEffects)
    for (let i = 0; i < recomputeQueue.length; i++) recomputeQueue[i]!._rq = 0
    clearQueue(recomputeQueue)
    // Advance past every `_vg` this drain assigned so the NEXT drain's collection
    // window routes every effect to `curEffects`, not `nextEffects` — without
    // this an effect that ran in the previous drain would be misread as "already
    // visited" and silently skip its run.
    _b.g++
    _b.d = 0
    _b.f = 0
    _t.e = reader
    _t.n = collector
    _of.d = frames
  }
}

export function isBatching(): boolean {
  return _b.d > 0
}

// ─── Lazy-computed dirty cascade (depth-bounded) ────────────────────────────
//
// A pure lazy cascade (diamond, deep chain) is nothing but dirty-flag marking,
// so it runs at write time rather than through the batch queues.
//
// The SINGLE-SUBSCRIBER segment (the deep-chain shape) is a FUSED ITERATIVE
// WALK over the lazy computed's fields via the `notify._c` back-ref — zero
// closure calls, zero recompute lookups, zero JS-stack growth at any depth.
// Only FAN-OUT levels (>=2 subscribers) recurse, and only while shallow:
// past `MAX_CASCADE_RECURSION` they defer to an explicit stack, so a deep
// fan-out tree is chunked with a BOUNDED live stack. Unbounded recursion here
// previously overflowed at ~8000 deep, and the caught RangeError cleared a
// computed's `_dirty` with a STALE value — a silent lost update.
//
// A pure-iterative form was measured and regressed the diamond ~12% (push/pop
// per hop on 4 nodes); the hybrid is deliberate.
//
// NOT on the signal fan-out path, so wide-fan-out / batch-50 are untouched.
const _lazyDirtyStack: Array<() => void> = []
// Recurse inline up to this nesting depth, then defer to the stack. ~2 JS frames
// per hop, so 500 ~= 1000 frames — well below the V8 ceiling (a bare recursive
// cascade overflowed ~2,600 in a default-stack Node fork) while keeping the
// chunk count trivial (~20) even for a 10k chain.
const MAX_CASCADE_RECURSION = 500

/**
 * Propagate dirtiness from a computed whose value (potentially) changed.
 *
 * Always called under an open batch window (a signal write opens one before
 * dispatch; the tier-1 drain holds `_b.d = 1`; an `{ equals }` refresh
 * opens its own when pulled outside one), so `enqueuePendingNotification`'s
 * `isBatching()` invariant holds. A notify recompute is dirty-mark-only, so
 * processing one cannot mutate any `_s` mid-walk.
 */
export function propagateLazyDirty(
  host: LazySource,
  owner: LazyTarget | null = null,
  deep: 1 | 2 = 2,
): void {
  // `owner` — the computed whose GATE governs this level, or null when the caller
  // has ALREADY established that a real value change occurred. It tracks `host`
  // from the first hop onward but is NOT interchangeable with it at entry:
  // `dispatchEagerChange` passes a computed that has just gated and decided to
  // propagate, whose `_dirty` is already cleared — gating there would book a
  // refresh that no-ops and the update would be lost. So the two callers differ
  // exactly in this argument.
  //
  // When set, reaching a RUNNER (effect / raw listener) means "someone downstream
  // will actually execute", which is precisely the condition under which the
  // owner must be value-gated: book its tier-1 refresh instead of enqueueing the
  // runner. The owner advances with the walk, so the gate lands on the DEEPEST
  // computed that still sits above a runner.
  //

  // Fused single-subscriber walk — the deep-chain shape resolves here as a plain
  // LOOP over the lazy computed's fields via `notify._c`, replacing per hop a
  // [recompute check + closure call + re-entry] with plain field ops. Iterative, so
  // it consumes zero JS stack at any chain length.
  //
  // The inlined body MUST stay in lock-step with `_markLazyAndPropagate`:
  // already marked -> strengthen CHECK to DIRTY if this hop is DIRTY, then
  // stop; disposed -> stop; else mark at this hop's level; a direct subscriber books
  // the gated refresh; continue into the computed's own subscribers at CHECK.
  //
  // The chain hop reads the `_s1` INLINE SLOT — the shape a linear
  // signal->computed->computed chain always has — so a hop costs a field read
  // rather than materialising a Set iterator (`_s.values().next()`) per level.
  // Staleness level for the subscribers at the CURRENT hop: DIRECT subscribers
  // of a computed that really changed (`owner === null`) are DIRTY; anything
  // reached through a node that was only marked is `deep` — CHECK, or STRICT
  // CHECK below a self-gating node (see `Stale`). After the first hop `owner`
  // is always set, so every deeper hop is `deep`.
  let level: 1 | 2 = owner === null ? 2 : deep
  let subs: Iterable<() => void>
  for (;;) {
    const s1 = host._s1
    let sub: LazyNotify
    if (s1 !== null) {
      // Two inline subscribers: not a chain hop — fan out as a Set would.
      const s2 = host._s as (() => void) | null
      if (s2 !== null) {
        subs = [s1, s2]
        break
      }
      sub = s1 as LazyNotify
    } else {
      const s = host._s as Set<() => void> | null
      if (s === null) return
      if (s.size !== 1) {
        subs = s
        break
      }
      // A promoted Set that later shrank back to one entry (there is no
      // demotion) — same body, iterator cost paid only in this rarer shape.
      sub = s.values().next().value as LazyNotify
    }
    const c = sub._c
    if (c === undefined) {
      // No back-ref: either an EAGER (`{ equals }`) computed notify — which gates
      // at its own node and must run — or a genuine RUNNER. `_rc` is the
      // discriminator, the SAME lookup `enqueuePendingNotification` would have
      // made, hoisted so the runner branch can gate the owner instead of
      // enqueueing blindly.
      if ((sub as LazyNotify)._rc === true) {
        // EAGER `{ equals }` notify: hand it this hop's staleness level.
        ;(sub as (level: 1 | 2) => void)(level)
        return
      }
      if (owner !== null) {
        enqueueEagerRefresh(owner as unknown as () => void)
        return
      }
      enqueuePendingNotification(sub)

      return
    }
    const st = c._dirty
    if (st !== 0) {
      if (st < level) c._dirty = level
      return
    }
    if (c._disposed) return
    c._dirty = level
    // Direct updaters gate on `c`'s refresh; its tracking subscribers are still
    // walked (see `_markLazyAndPropagate`).
    if (c._d1 !== null || c._d !== null) {
      enqueueEagerRefresh(c as unknown as () => void)
      deep = 1
    }
    // From here on host and owner are the same node — the loop top handles the
    // no-subscriber exit, so there is no `_s === null` check to carry.
    host = c
    owner = c
    level = deep
  }
  // Fan-out (>=2 subscribers). Read the module counter into a local ONCE and bump
  // it once per LEVEL, not per subscriber. Computed notifies propagate the dirty
  // flag (inline while shallow, else deferred to the stack); everything else
  // enqueues into the two-tier flush.
  // A runner sighted behind a gating owner books the owner's tier-1 refresh
  // (once, after the loop) instead of being enqueued; the owner re-dispatches to
  // it on a real change. The walk does NOT stop there: every computed
  // subscriber after the runner is marked STRICT CHECK (before CHECK state they
  // were left unmarked), so a pull before the refresh (inside a batch, or from
  // another tier-1 refresh) re-validates through the owner instead of returning
  // a stale cache, and an unchanged owner leaves them evaluating nothing.
  let gated = false
  const depth = _b.c
  if (depth >= MAX_CASCADE_RECURSION) {
    // Too deep — defer every lazy branch to the explicit stack; each re-enters
    // at depth 0 and recurses another full window.
    for (const sub of subs) {
      if ((sub as LazyNotify)._rc === true) _lazyDirtyStack.push(sub)
      else if (owner !== null) gated = true
      else enqueuePendingNotification(sub)
    }
  } else {
    _b.c = depth + 1
    for (const sub of subs) {
      // The `_rc` check stays FIRST: an effect notify pays one absent-field
      // read, and only a recompute goes on to read `_c`.
      if ((sub as LazyNotify)._rc === true) {
        const c = (sub as LazyNotify)._c
        const lv = gated ? 1 : level
        if (c !== undefined) _markLazyAndPropagate(c, lv)
        else (sub as (level: 1 | 2) => void)(lv)
      } else if (owner !== null) gated = true
      else enqueuePendingNotification(sub)
    }
    _b.c = depth
  }
  if (gated) enqueueEagerRefresh(owner as unknown as () => void)
  // Drive the deferred stack ONLY from the outermost frame — a re-entrant call
  // from within the drain leaves its pushes for the active loop.
  if (depth === 0 && _lazyDirtyStack.length > 0 && !_b.r) {
    _b.r = true
    try {
      while (_lazyDirtyStack.length > 0) _lazyDirtyStack.pop()!()
    } finally {
      // Discard a partial stack on an unexpected throw so the next cascade
      // starts clean (belt-and-braces — dirty-marking never throws).
      _lazyDirtyStack.length = 0
      _b.r = false
    }
  }
}

/**
 * Make `runner` read as already queued, so a dispatch running now does not
 * enqueue it; returns its previous queue state for {@link _restoreRunner}.
 * Used by a pull that re-evaluates a changed computed, whose reader is
 * reading the new value right now (computed.ts `pullReader`). Cold path:
 * zero cost on any dispatch.
 */
export function _muteRunner(runner: () => void): number {
  const q = runner as QueuedEffect
  const prev = q._eq ?? EQ.Idle
  // Inside a pass a runner that already ran routes to the next pass (Next);
  // otherwise to the current one (Cur). Claiming that slot dedups it.
  q._eq = q._vg === _b.g ? EQ.Next : EQ.Cur

  return prev
}

/** Pair of {@link _muteRunner}. */
export function _restoreRunner(runner: () => void, prev: number): void {
  ;(runner as QueuedEffect)._eq = prev as EQ
}

/** @internal The effect that runs changes nothing itself: see {@link _tellAskers}. */
export function _asksOnly(): void {
  ;(_t.e as QueuedEffect)._as = true
}

/**
 * @internal In the middle of a batch: tell those who only ask for something (`_asksOnly`) of what has changed until now. Everything
 * else, such as what is bound to the page, waits for the end of the batch.
 */
export function _tellAskers(): void {
  // A flush gets to them itself, and only it knows which computeds are still needed.
  if (_b.f !== 0) return
  for (let i = 0; i < recomputeQueue.length; i++) {
    const refresh = recomputeQueue[i]!
    refresh._rq = 0
    attempt(refresh)
  }
  clearQueue(recomputeQueue)
  for (let i = 0; i < curEffects.length; i++) {
    const run = curEffects[i]!
    if (!run._as || run._eq !== EQ.Cur) continue
    // Its entry stays, and finds it idle.
    run._eq = EQ.Idle
    attempt(run)
  }
}

export function enqueuePendingNotification(notify: () => void): void {
  if ((notify as LazyNotify)._rc === true) {
    // Propagate INLINE (idempotent via the computed's own `_dirty` guard): a
    // pure lazy cascade resolves here and never enters `drainQueuesLocked`.
    // A notify delivered here comes straight from a changed source (a signal
    // write, selector bucket, store detector): DIRTY.
    const c = (notify as LazyNotify)._c
    if (c !== undefined) _markLazyAndPropagate(c, 2)
    else notify()

    return
  }
  const q = notify as QueuedEffect
  _b.v = -1
  if (q._vg === _b.g) {
    // Already ran this pass → route to the next pass (cross-pass re-fire,
    // ErrorBoundary's self-dispatch pattern). `_eq === Next` dedups it.
    if (q._eq !== EQ.Next) {
      q._eq = EQ.Next
      nextEffects.push(q)
    }
  } else if (q._eq !== EQ.Cur) {
    // Fresh effect: `_vg` 0/undefined never equals the monotonic `_b.g`.
    q._eq = EQ.Cur
    curEffects.push(q)
  }
}

/**
 * Returns a Promise that resolves after all currently-pending microtasks have flushed.
 * Useful when you need to read the DOM after a batch of signal updates has settled.
 *
 * @example
 * count.set(1); count.set(2)
 * await nextTick()
 * // DOM is now up-to-date
 */
export function nextTick(): Promise<void> {
  return new Promise((resolve) => queueMicrotask(resolve))
}
