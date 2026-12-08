/* oxlint-disable max-params -- `_cond` is compiler ABI: the emit passes the slot's parent, placeholder, sole flag and receiver positionally, as `_bindText` takes its receiver, so a call site allocates nothing */
import type { NativeItem, VNodeChild } from '@pyreon/core'
import { getContextOwner, runUntracked, runWithContextOwner } from '@pyreon/reactivity'
import { _effectOwned, _frameReads, _rdDropBinding, _rdLabelBinding, _rdLabelDirect } from '@pyreon/reactivity/internal'
import { mountOwned } from './mount'
import { _detachAsUnit, detachNode } from './nodes'
import { _slotHydrator, type SlotHydrator } from './parked-text'
import { isMidSlotText } from './slot-brands'
import { _tpl, type CachedTemplate, serverSlot, tplOf } from './template'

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
  return typeof v === 'number' || typeof v === 'bigint' ? (v as VNodeChild) : null
}

/** An arm as a value the hydration walk adopts (the server rendered it). */
function condValue(br: CondBranch, v: unknown): VNodeChild {
  if (br === 0) return falsyText(v)
  if (typeof br === 'string') return _tpl(br, NULL_BIND) as unknown as VNodeChild
  return br === null ? null : br()
}

/**
 * Hydration half of `_cond` (see there): ADOPT the server nodes of the arm the
 * test picks now, through the same range handling `_mountSlot` uses, and
 * return the key, the cleanup that owns those nodes and the anchor the
 * boundary continues from.
 */
function adoptArm(
  read: () => unknown,
  a: CondBranch,
  b: CondBranch,
  parent: Node,
  open: Comment | null,
  owner: ReturnType<typeof getContextOwner>,
): { key: unknown; cl: () => void; anchor: Comment } {
  const hydrate = _slotHydrator as SlotHydrator
  const v = runUntracked(read)
  const value = runUntracked(() => runWithContextOwner(owner, () => condValue(v ? a : b, v)))
  // Handed over as an accessor that reads NOTHING, so the hydrator takes
  // exactly the path it takes for `_mountSlot` (range adoption, and the report
  // of a value the server did not render — in production too, #4582) and the
  // binding it builds never re-runs: the boundary owns the test and swaps the
  // arm itself. The anchor goes BEFORE the range (a sole slot's after it), so
  // the walk never sees it.
  const fixed = (): VNodeChild => value
  const anchor = document.createComment('')
  let cl: () => void
  if (open === null) {
    cl = hydrate(fixed as unknown as VNodeChild, parent, null)
    parent.appendChild(anchor)
  } else {
    ;(open.parentNode as Node).insertBefore(anchor, open)
    cl = hydrate(fixed as unknown as VNodeChild, parent, open)
  }

  return { key: condKey(v, b), cl, anchor }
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
 * - A static HTML branch is a clone of the shared template cache (`tplOf`);
 *   nothing is allocated per instance beyond the node.
 * - A thunk whose value is a compiled template (one root) is inserted as is;
 *   any other value (a component, a fragment, text, an array) is mounted
 *   through `mountOwned`, whose cleanup removes what it mounted.
 * - `test` with `.direct` (a signal or computed: the compiler passes
 *   `row.done` for `{row.done() ? …}`, with the receiver rule `_bindText`
 *   uses) and branches that run no user code subscribe directly: no effect.
 *   Otherwise one effect-grade boundary (`_effectOwned`) owns the reads.
 *
 * Teardown disposes the branch's bindings and leaves its nodes: `_cond` is only
 * emitted inside a template's bind, so its anchor and branch are inside the
 * template root and leave with it (the `mountChildAsUnit` contract). A flip
 * removes the old branch through `detachNode`, so a bulk-detach window skips it.
 *
 * Re-entrancy: a branch whose build or mount writes `test` (an ErrorBoundary
 * catching a child throw re-runs it) is superseded by the nested run; the
 * outer run disposes what it built (`gen`, as `mountReactive`'s `generation`).
 *
 * HYDRATION: an adopted slot (`serverSlot`) hands the slot hydrator the arm the
 * test picks now (as an accessor that reads nothing), so the server nodes are
 * adopted, and divergences reported, exactly as for `_mountSlot`; the boundary
 * then starts from that
 * key and those nodes, so a hydrated slot keeps and flips exactly like a
 * client mount and renders the same nodes (no leftover text for `&&`'s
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
  const read = (): unknown => (receiver === undefined ? test() : test.call(receiver))
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.cond')
  const owner = getContextOwner()
  let key: unknown = COND_UNSET
  let node: Node | null = null
  let cl: (() => void) | null = null
  if (_slotHydrator !== null) {
    const open = serverSlot(placeholder, sole)
    if (open !== undefined) {
      const adopted = adoptArm(read, a, b, parent, open, owner)
      key = adopted.key
      cl = adopted.cl
      placeholder = adopted.anchor
    } else if (isMidSlotText(placeholder)) {
      // A MID slot whose server content was one text node, which the verifier
      // collapsed to that node (`MID_SLOT_TEXT`): `_mountSlot` mounts before it
      // and removes it. Here the placeholder stays as the anchor, so it must be
      // a node the branch never renders into: swap the server text for an empty
      // anchor and mount fresh (text carries no state to adopt).
      const anchor = document.createComment('')
      ;(placeholder.parentNode as Node).replaceChild(anchor, placeholder)
      placeholder = anchor
    }
  }
  let gen = 0
  const update = (v: unknown): void => {
    const k = condKey(v, b)
    if (Object.is(k, key)) {
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.cond.keep')
      return
    }
    const my = ++gen
    const br = v ? a : b
    let n: Node | null = null
    let c: (() => void) | null = null
    let value: VNodeChild = null
    if (typeof br === 'string') n = ((tplOf(br, 0) as CachedTemplate)._root as Element).cloneNode(true)
    else if (br === 0) value = falsyText(v)
    else if (br !== null) {
      value = runUntracked(() => runWithContextOwner(owner, br))
      if ((value as NativeItem | null)?.__isNative === true) {
        // `el` before `cleanup`: a re-mountable item rebuilds on a later read.
        n = (value as unknown as NativeItem).el
        c = (value as unknown as NativeItem).cleanup ?? null
        value = null
      }
      // The build re-entered this boundary (it wrote `test`): the nested run
      // owns the slot now.
      if (my !== gen) {
        if (c !== null) runUntracked(c)
        return
      }
    }
    key = k
    if (cl !== null) runUntracked(cl)
    if (node !== null) detachNode(node)
    cl = null
    node = null
    const p = placeholder.parentNode as Node
    if (n !== null) p.insertBefore(n, placeholder)
    else if (value != null && typeof value !== 'boolean') {
      const v2 = value
      c = runUntracked(() => runWithContextOwner(owner, () => mountOwned(v2, p, placeholder)))
      if (my !== gen) {
        runUntracked(c)
        return
      }
    }
    node = n
    cl = c
  }
  if (typeof test.direct === 'function' && typeof a !== 'function' && typeof b !== 'function') {
    update(test._v)
    const unsub = test.direct(() => update(test._v))
    if (process.env.NODE_ENV !== 'production') _rdLabelDirect(unsub, 1, 'child', parent)

    return unsub
  }
  // Dev: a test that tracked nothing on its first run can never re-run, so its
  // graph node is dropped instead of labelled (the dead-binding rule).
  let first = true
  let dead = false
  const e = _effectOwned(() => {
    update(read())
    if (process.env.NODE_ENV !== 'production' && first) {
      first = false
      dead = _frameReads()?.length === 0
    }
  })
  if (process.env.NODE_ENV !== 'production') {
    if (dead) _rdDropBinding(e)
    else _rdLabelBinding(e, 'child', parent, undefined, 1)
  }

  return () => {
    e.dispose()
    // Disposes the arm's bindings and LEAVES its nodes, which leave with the
    // template (see the teardown note above): the same for an arm a client
    // mount built and one hydration adopted, whose removers otherwise detach.
    const c = cl
    if (c !== null) runUntracked(() => _detachAsUnit(placeholder.parentNode ?? parent, c))
  }
}
