/* oxlint-disable max-params, max-lines-per-function -- `_cond` is compiler ABI: the emit passes the slot's parent, placeholder, sole flag and receiver positionally, as `_bindText` takes its receiver, so a call site allocates nothing; and its hydration and client halves share one closure state (key, nodes, anchor), which splitting into functions cost bytes in every bundle that imports it (the runtime-dom size budget) */
import type { VNodeChild } from '@pyreon/core'
import { getContextOwner, runUntracked, runWithContextOwner } from '@pyreon/reactivity'
import { _effectOwned, _frameReads, _rdDropBinding, _rdLabelBinding, _rdLabelDirect } from '@pyreon/reactivity/internal'
import { mountOwned } from './mount'
import { _detachAsUnit } from './nodes'
import { _slotHydrator, type SlotHydrator } from './parked-text'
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

/** Run `f` untracked, under `owner` (as `mountReactive` mounts). Module-level,
 *  so a `_cond` instance retains no closure for it. */
function under<T>(owner: ReturnType<typeof getContextOwner>, f: () => T): T {
  return runUntracked(() => runWithContextOwner(owner, f))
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
 * branch — UNTRACKED, under the context owner captured here, as
 * `mountReactive` mounts — and swaps it in before the template's own `<!>`,
 * which stays in the DOM as the anchor: no extra marker, no classification.
 *
 * - A static HTML branch is a `_tpl` clone (its bind is a shared no-op, so
 *   nothing is bound); every arm then mounts through `mountOwned`.
 * - A thunk's value (a compiled template, a component, a fragment, text, an
 *   array) is mounted through `mountOwned`, whose cleanup removes it.
 * - `test` with `.direct` (a signal or computed: the compiler passes
 *   `row.done` for `{row.done() ? …}`, with the receiver rule `_bindText`
 *   uses) and branches that run no user code subscribe directly: no effect.
 *   Otherwise one effect-grade boundary (`_effectOwned`) owns the reads.
 *
 * Teardown disposes the branch's bindings and leaves its nodes: `_cond` is only
 * emitted inside a template's bind, so its anchor and branch are inside the
 * template root and leave with it (the `mountChildAsUnit` contract). A flip
 * removes the old branch through its mount's removers (`detachNode`), so a
 * bulk-detach window skips it.
 *
 * Re-entrancy: a branch whose build or mount writes `test` (an ErrorBoundary
 * catching a child throw re-runs it) is superseded by the nested run; the
 * outer run disposes what it built (`gen`, as `mountReactive`'s `generation`).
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
  const owner = getContextOwner()
  let key: unknown = COND_UNSET
  let cl: (() => void) | null | undefined = null
  // HYDRATION: an adopted slot (`serverSlot`) is adopted by the boundary's
  // FIRST run, after that run has read the test: the boundary subscribes before
  // any binding of the adopted branch, so on a flip it tears the branch down
  // before those bindings see the new value, as on a client mount.
  let hy = false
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
        hy = true
        // The anchor goes BEFORE the range (a sole slot's after it, once the
        // walk is done), so the walk never sees it.
        if (open) parent.insertBefore(anchor, open)
      }
      placeholder = anchor
    }
  }
  let gen = 0
  // A signal test whose arms run no user code subscribes directly (no effect).
  const direct = test.direct !== undefined && typeof a !== 'function' && typeof b !== 'function'
  // ONE closure is both the subscriber (direct tier) and the effect body: the
  // per-instance closures are what a `_cond` retains for the row's lifetime.
  const update = (): void => {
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
    const my = ++gen
    const br = v ? a : b
    let value: VNodeChild = null
    if (typeof br === 'string') value = _tpl(br, NULL_BIND) as unknown as VNodeChild
    else if (br === 0) value = falsyText(v)
    else if (br !== null) {
      value = under(owner, br)
      // The build re-entered this boundary (it wrote `test`): the nested run
      // owns the slot now; dispose what this run built (a template's
      // bindings) without mounting it.
      if (my !== gen) {
        runUntracked(() => (value as { cleanup?: (() => void) | null } | null)?.cleanup?.())
        return
      }
    }
    key = k
    if (hy) {
      // ADOPT the server nodes of this arm. The value goes to the slot hydrator
      // as an accessor that reads NOTHING, so it takes exactly `_mountSlot`'s
      // path (range adoption, and the report of a value the server did not
      // render — in production too, #4582) and the binding it builds never
      // re-runs: this boundary owns the test.
      hy = false
      cl = under(owner, () => (_slotHydrator as SlotHydrator)((() => value) as unknown as VNodeChild, parent, open as Comment | null))
      if (!open) parent.appendChild(placeholder)

      return
    }
    if (cl) runUntracked(cl)
    cl = null
    // The arm — a compiled template, a component, text, a fragment — mounts
    // through `mountOwned`, whose cleanup disposes and removes what it mounted
    // (`mountChild` reads a template's `el` before its `cleanup`).
    if (value != null) {
      const c = under(owner, () => mountOwned(value, placeholder.parentNode as Node, placeholder))
      if (my !== gen) {
        runUntracked(c)
        return
      }
      cl = c
    }
  }
  if (direct) {
    // Subscribe BEFORE the first run builds the branch (see HYDRATION above).
    const unsub = (test.direct as (fn: () => void) => () => void)(update)
    update()
    if (process.env.NODE_ENV !== 'production') _rdLabelDirect(unsub, 1, 'child', parent)

    return unsub
  }
  const e = _effectOwned(update)
  if (process.env.NODE_ENV !== 'production') {
    if (_condDead.get(placeholder) === true) _rdDropBinding(e)
    else _rdLabelBinding(e, 'child', parent, undefined, 1)
    _condDead.set(placeholder, false)
  }

  return () => {
    e.dispose()
    // Disposes the arm's bindings and LEAVES its nodes, which leave with the
    // template (see the teardown note above): the same for an arm a client
    // mount built and one hydration adopted, whose removers otherwise detach.
    // Called directly, as `mountReactive`'s teardown calls its cleanup: a
    // closure here would be allocated for every row a list clears.
    if (cl) _detachAsUnit(placeholder.parentNode ?? parent, cl)
  }
}

