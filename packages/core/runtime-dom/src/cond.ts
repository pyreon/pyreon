/* oxlint-disable max-params, max-lines-per-function -- `_cond` is compiler ABI: the emit passes the slot's parent, placeholder, sole flag and receiver positionally, as `_bindText` takes its receiver, so a call site allocates nothing; and its hydration and client halves share one closure state (key, nodes, anchor), which splitting into functions cost bytes in every bundle that imports it (the runtime-dom size budget) */
import type { VNodeChild } from '@pyreon/core'
import { batch, runUntracked } from '@pyreon/reactivity'
import type { KeepingEffect } from '@pyreon/reactivity/internal'
import { _b, _effectOwned, _frameReads, _of, _ownEnd, _rdDropBinding, _rdLabelBinding, _rdLabelDirect } from '@pyreon/reactivity/internal'
import { _at, _call, _inParent } from './child-ns'
import { mountOwned } from './mount'
import { _detachAsUnit } from './nodes'
import { _slotHydrator, type SlotHydrator } from './parked-text'
import { contentEnd } from './portal-targets'
import { isMidSlotText } from './slot-brands'
import { _tpl, serverSlot } from './template'

// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Compiled conditional branch (`_cond`) ───────────────────────────────────

/**
 * A `_cond` branch, as the compiler encodes it: a single-root element's static
 * HTML (the compiler proved it has no binding), a thunk building the branch,
 * `null` for nothing, or `0` — the false side of `T && A`, which renders the
 * test's own falsy value (`0 && <X/>` shows `0`, as `{0}` does).
 */
export type CondBranch = string | (() => VNodeChild) | null | 0

/** A `_cond` test: a signal or computed (direct tier), or any callable. */
export type CondTest = (() => unknown) & {
  _v?: unknown
  direct?: (fn: () => void) => () => void
}

/** Never equal to a key: the boundary has mounted nothing yet. */
const COND_UNSET = {}
const NULL_BIND = (): null => null

/** Dev: did a `_cond` effect's first run track nothing? (See `mountReactive`'s
 *  `_structuralDead`.) A WeakMap keyed by the anchor: an entry dies with it. */
const _condDead = /* @__PURE__ */ new WeakMap<Node, boolean>()

/**
 * What a `_cond` boundary compares between runs. Truthiness for `T ? A : B`;
 * for `T && A` a falsy value is ITSELF the key, since `0` and `''` render
 * differently while both are falsy.
 */
function condKey(v: unknown, b: CondBranch): unknown {
  return v ? true : b === 0 ? v : false
}

/**
 * The value the `&&` false side renders: the test's own value when it is a
 * number (`0`, `NaN` show as text, as `{0}` does), nothing otherwise (`''`,
 * `false`, `null`, `undefined`), on the client and in hydration alike.
 */
function falsyText(v: unknown): VNodeChild {
  // Only ever called with a FALSY value: the falsy numbers are 0, -0, NaN, 0n.
  return v === 0 || v !== v || v === 0n ? (v as VNodeChild) : null
}

/**
 * Compiler-emitted conditional child: `{T ? A : B}` and `{T && A}` inside a
 * template, when the compiler proved that evaluating either branch makes no
 * reactive read (a template, a component whose props are deferred, a literal).
 *
 * One boundary reads `test` and compares the branch's KEY (`condKey`) with what
 * is mounted: unchanged, it does nothing, so the mounted branch keeps its DOM,
 * its state and its bindings (`{n() > 5 ? <input/> : <span/>}` keeps the input,
 * and its typed value, when `n` goes 6 → 7). On a change it builds the other
 * branch (the compiler proved building it reads nothing) and mounts it
 * UNTRACKED — as `mountReactive` mounts — before the template's own `<!>`,
 * which stays in the DOM as the anchor: no extra marker, no classification.
 * The context owner needs no capture: the effect restores its setup owner on
 * every run, and the direct tier's arms are static.
 *
 * - A static HTML branch is a `_tpl` clone (its bind is a shared no-op, so
 *   nothing is bound); every arm then mounts through `mountOwned`.
 * - A thunk's value (a compiled template, a component, a fragment, text, an
 *   array) is mounted through `mountOwned`, whose cleanup removes it.
 * - `test` with `.direct` (a signal or computed: the compiler passes
 *   `row.done` for `{row.done() ? …}`, with the receiver rule `_bindText`
 *   uses) and branches that run no user code subscribe directly: no effect.
 *   Otherwise one effect-grade boundary (`_effectOwned`, keeping) owns the reads.
 *
 * Teardown disposes the branch's bindings and leaves its nodes: `_cond` is only
 * emitted inside a template's bind, so its anchor and branch are inside the
 * template root and leave with it (the `mountChildAsUnit` contract). A flip
 * removes the old branch through its mount's removers (`detachNode`), so a
 * bulk-detach window skips it.
 *
 * BATCH CONTRACT: every run, the first included, executes inside a batch (a
 * signal write delivers its subscribers inside one; the first run is wrapped
 * here). A write to the test by user code while a branch is built, torn down,
 * mounted or adopted (a binding, a ref, a component's setup or onMount, an
 * onUnmount) is therefore delivered AFTER the step, boundary first — the
 * boundary subscribed before building the branch — so it disposes the branch
 * before the branch's own bindings see the new value, and no run ever nests
 * inside another: on a client mount and in hydration alike.
 *
 * ORDER: the boundary always subscribes to the test BEFORE any binding of the
 * branch it builds (the effect reads the test first; the direct tier subscribes
 * before its first run), so on a flip it disposes the branch before those
 * bindings see the new value: `{user() ? <b>{user().name}</b> : null}` never
 * reads `null.name`, on a client mount or after hydration.
 *
 * HYDRATION: the first run hands the slot hydrator the arm the test picks (as
 * an accessor that reads nothing), so the server nodes are adopted, and
 * divergences reported, exactly as for `_mountSlot`; the boundary continues
 * from that key and those nodes, so a hydrated slot keeps and flips exactly
 * like a client mount and renders the same nodes (no leftover text for `&&`'s
 * falsy side).
 *
 * @param sole - `1` when the slot is its element's sole child (see `_mountSlot`)
 * @param receiver - `this` for a depth-1 member test that is not a signal
 *   (`row.isDone()`), as `_bindText`'s fourth argument
 */
export function _cond(
  test: CondTest,
  a: CondBranch,
  b: CondBranch,
  parent: Node,
  placeholder: Node,
  sole?: 0 | 1,
  receiver?: object,
): () => void {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.cond')
  const into = _at(parent)
  let key: unknown = COND_UNSET
  let cl: (() => void) | null | undefined = null
  // OWNERSHIP: what an arm registers while it is built (the effect of a nested
  // `_cond`, an `effect()` or `onCleanup()` in a ref of a plain element) belongs
  // to the ARM, not to the run that built it: the next run may keep the arm.
  // `null`: the slot was unmounted, perhaps by user code in the middle of a run.
  let e: KeepingEffect | null | undefined
  // HYDRATION: an adopted slot (`serverSlot`) is adopted by the boundary's
  // FIRST run, after that run has read the test: the boundary subscribes before
  // any binding of the adopted branch, so on a flip it tears the branch down
  // before those bindings see the new value, as on a client mount.
  let adopt = false
  let open: Comment | null | undefined
  if (_slotHydrator !== null) {
    open = serverSlot(placeholder, sole)
    // A MID slot whose server text the verifier collapsed to its text node
    // (`MID_SLOT_TEXT`): `_mountSlot` mounts before it and removes it; here
    // the text is swapped for the anchor and the arm mounts fresh below.
    const midText = open === undefined && isMidSlotText(placeholder)
    if (open !== undefined || midText) {
      const anchor = document.createComment('')
      if (midText) parent.replaceChild(anchor, placeholder)
      else {
        adopt = true
        // The anchor goes BEFORE the range; a sole slot's goes after it once
        // the adopting walk is done (the walk owns the parent's whole child
        // list). Nothing mounts before that: a write during the walk is
        // delivered after the step (BATCH CONTRACT).
        if (open) parent.insertBefore(anchor, open)
      }
      placeholder = anchor
    }
  }
  // ONE state machine for a client mount and hydration. A run reads the test,
  // returns on the same key, and otherwise: builds the new arm, records the
  // key, tears the current arm down, then OBTAINS the new one (mounts it, or on
  // the first hydrated run adopts the server nodes) and records its cleanup.
  // The paths differ only in obtain. See the BATCH CONTRACT above.
  // A signal test whose arms run no user code subscribes directly (no effect).
  const direct = test.direct !== undefined && typeof a !== 'function' && typeof b !== 'function'
  // ONE closure is both the subscriber (direct tier) and the effect body: the
  // per-instance closures are what a `_cond` retains for the row's lifetime.
  // oxlint-disable-next-line complexity -- one state machine for mount and hydration; a split would add a closure to each condition
  const update = (): void => {
    const reads = _b.u
    const v = direct ? test._v : test.call(receiver)
    // Dev: a test that tracked nothing on its first run can never re-run, so
    // its graph node is dropped instead of labelled (the dead-binding rule).
    // Keyed by the anchor, which exists before the effect: no production local.
    if (process.env.NODE_ENV !== 'production' && !direct && !_condDead.has(placeholder)) {
      _condDead.set(placeholder, _frameReads()?.length === 0)
    }
    const k = condKey(v, b)
    // `===`, not `Object.is`: a NaN key (the `&&` false side) re-renders its
    // own "NaN" text, which is invisible; nothing else can differ.
    if (k === key) {
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.cond.keep')
      return
    }
    const br = v ? a : b
    // What the current arm registered ends before the next arm is built, so a
    // ref of the old arm lets go of a shared key before the new one takes it.
    // That arm is not whole any more: were building to throw, the next run must
    // build it again.
    if (e && e.dispose(true)) {
      // A cleanup unmounted the page: there is nothing left to build into.
      if ((e as KeepingEffect | null) === null) return
      key = COND_UNSET
    }
    // Otherwise a throw while BUILDING leaves the key and the current arm as they
    // are, so the next run retries (as `_mountSlot` does).
    const value: VNodeChild =
      typeof br === 'string' ? (_tpl(br, NULL_BIND) as unknown as VNodeChild) : br === 0 ? falsyText(v) : br && _call(into, br)
    // Cleared first: an `onUnmount` that unmounts the page must not end it twice.
    const old = cl
    cl = null
    // No arm is on the page from here until the new one is whole. If that one
    // throws, the next run builds again, also for the answer the slot had before.
    key = COND_UNSET
    if (old) runUntracked(old)
    // OBTAIN the arm: adopt the server nodes (the first hydrated run: the
    // value goes to the slot hydrator as an accessor that reads NOTHING, so
    // adoption and divergence reports are exactly `_mountSlot`'s, #4582 in
    // production too) or mount it through `mountOwned`, whose cleanup
    // disposes and removes what it mounted.
    if (adopt) {
      adopt = false
      // (The slot hydrator mounts untracked itself: no wrapper here.)
      cl = (_slotHydrator as SlotHydrator)((() => {
        // What the test read counts as read here (see `primeAccessor`).
        _b.u += _b.u - reads

        return value
      }) as unknown as VNodeChild, parent, open as Comment | null)
      if (!open) parent.insertBefore(placeholder, contentEnd(parent))
    } else cl = _inParent(into, runUntracked, () => mountOwned(value, placeholder.parentNode as Node, placeholder))
    key = k
    // Unmounted while the arm was built or mounted: nobody else will end it.
    if (e === null && cl) runUntracked(cl)
  }
  if (direct) {
    // Subscribe BEFORE the first run builds the branch (see ORDER above). The
    // first run needs no batch here: the direct tier's arms are static HTML,
    // `null` or the `&&` falsy value, so no user code can write during it.
    const unsub = (test.direct as (fn: () => void) => () => void)(update)
    update()
    if (process.env.NODE_ENV !== 'production') _rdLabelDirect(unsub, 1, 'child', parent)

    return unsub
  }
  const mark = _of.l.length
  // The first run in a batch, as every later run is (signal writes deliver
  // inside one): a write by user code in the arm (a ref, a component's setup
  // or onMount, a binding) is delivered after this run, in subscription order
  // — this boundary first, so it disposes the arm before the arm's own
  // bindings see the new value — instead of re-running this effect nested.
  batch(() => {
    e = _effectOwned(update, true)
  })
  if (process.env.NODE_ENV !== 'production') {
    if (_condDead.get(placeholder) === true) _rdDropBinding(e as KeepingEffect)
    else _rdLabelBinding(e as KeepingEffect, 'child', parent, undefined, 1)
  }

  return _ownEnd(mark, () => {
    const own = e as KeepingEffect
    e = null
    if (own) own.dispose()
    // Disposes the arm's bindings and LEAVES its nodes, which leave with the
    // template (see the teardown note above): the same for an arm a client
    // mount built and one hydration adopted, whose removers otherwise detach.
    // Called directly, as `mountReactive`'s teardown calls its cleanup: a
    // closure here would be allocated for every row a list clears.
    const end = cl
    cl = null
    if (end) _detachAsUnit(placeholder.parentNode ?? parent, end)
  })
}

