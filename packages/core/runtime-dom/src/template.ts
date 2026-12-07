import type { NativeItem, VNodeChild } from '@pyreon/core'
import { _isStructuralChild } from '@pyreon/core/internal'
import { getContextOwner, runUntracked, runWithContextOwner } from '@pyreon/reactivity'
import {
  _effectOwned,
  _frameReads,
  _noopDispose,
  _rdCloseBindingFrame,
  _rdDropBinding,
  _rdLabelBinding,
  _rdLabelDirect,
  _rdNodeId,
  _rdNoteTarget,
  _rdOpenBindingFrame,
  _renderBind,
} from '@pyreon/reactivity/internal'
import { _tagTextBinding } from './binding-registry'
import { textChanged, textValue, type TextValue } from './text-value'
import { _takeParkedRange, hasParkedRange, isMidSlotText, peekParkedRange } from './slot-brands'
import {
  _adoptParkedText,
  _beginParkBatch,
  _endParkBatch,
  _park,
  _parkCloser,
  _parkedPending,
  _slotHydrator,
  _takeParked,
} from './parked-text'
import {
  _adoptingCompiledBind,
  _bindWithAdoption,
  _markServerText,
  rangeText,
  reportFirstText,
  devAdoptedTextWrite,
  reportTextWrite,
} from './hydration-debug'
import {
  bindPolymorphicText,
  createPolyTextCore,
  mountChild,
  mountChildAsUnit,
  mountOwned,
  ownByScope,
  type PolyTextCore,
} from './mount'
import { detachNode } from './nodes'
import { _bindEvent } from './props'

// Dev-mode gates in this file use the bare bundler-agnostic
// `process.env.NODE_ENV !== 'production'` form — see the
// `pyreon/no-process-dev-gate` lint rule for the rationale.
// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Creates a row/item factory backed by HTML template cloning.
 *
 * - The HTML string is parsed exactly once via <template>.innerHTML.
 * - Each call to the returned factory clones the root element via
 *   cloneNode(true) — ~5-10x faster than createElement + setAttribute.
 * - `bind` receives the cloned element and the item; it should wire up
 *   reactive effects and return a cleanup function.
 * - Returns a NativeItem directly (no VNode wrapper) — saves 2 allocations
 *   per row vs the old VNode + props-object + children-array approach.
 *
 * @example
 * const rowTemplate = createTemplate<Row>(
 *   "<tr><td></td><td></td></tr>",
 *   (el, row) => {
 *     const td1 = el.firstChild as HTMLElement
 *     const td2 = td1.nextSibling as HTMLElement
 *     td1.textContent = String(row.id)
 *     const text = td2.firstChild as Text
 *     text.data = row.label()
 *     const unsub = row.label.subscribe(() => { text.data = row.label() })
 *     return unsub
 *   }
 * )
 */
export function createTemplate<T>(
  html: string,
  bind: (el: HTMLElement, item: T) => (() => void) | null,
): (item: T) => NativeItem {
  const tmpl = document.createElement('template')
  tmpl.innerHTML = html
  // Owned by the page document, so clones are too (see `_tpl`, #4390).
  const proto = document.importNode(tmpl.content.firstElementChild as HTMLElement, true)

  return (item: T): NativeItem => {
    const el = proto.cloneNode(true) as HTMLElement
    const cleanup = bind(el, item)
    return { __isNative: true, el, cleanup }
  }
}

// ─── Text-coercion handling ───────────────────────────────────────────────────
//
// Both `_bindText` paths String()-coerce the bound value into `Text.data`. Two
// failure shapes shipped real bugs through that coercion:
//
//  • A VNode / NativeItem (or an array containing one) rendered the literal
//    "[object Object]". FIXED here: on the first VNode-shaped value the binding
//    permanently UPGRADES to a subtree mount, which also removes a guaranteed
//    SSR<->client mismatch (SSR always rendered the subtree correctly). The dev
//    warning below remains only for a bound text node with NO parent.
//  • A raw FUNCTION renders its SOURCE text (an accessor neutralized by an
//    `as never` cast). Still warn-only — a function RESULT stays on String().
//
// The check targets the RESULT value only; `_bindText`'s SOURCE is legitimately
// a callable. Warns ONCE per text node via an expando on the node itself (no
// module-level registry, no prod allocation).
//
// Coverage note: only the `_bindText` sinks are hookable at runtime — the
// compiler's `_bind(() => { __t0.data = expr })` emit and `_bindDirect` updaters
// are raw DOM writes in user bundles. For TEXT that is fine by construction:
// `_bindDirect` reaches `.data` only through the signal-method-call promotion
// (a pure-method safelist over primitives), so a raw VNode never lands there.

/** A VNode/NativeItem, or an array holding one (at any depth) or a function —
 *  the OBJECT values a text position mounts instead of stringifying. The rule
 *  is `@pyreon/core`'s `_isStructuralChild`, shared with SSR and hydration
 *  (see `child-text.ts` there); a top-level function is checked by each caller
 *  separately. Everything else is text, coerced by `_childText`: an array of
 *  primitives concatenates (`['a', 'b']` → `ab`, as SSR and `h()` render it),
 *  never `String(array)`'s `a,b`. */
function _isMountableTextValue(v: unknown): boolean {
  return typeof v === 'object' && v !== null && _isStructuralChild(v)
}

/**
 * Replace `node`'s children with ONE text node holding `text` — a
 * `textContent =` write, with a NUMBER handed to the DOM unconverted.
 *
 * Why a number is never `String()`-ed here: JS-side Number→String of more than
 * ~200 distinct integers makes V8 grow its Number→String cache
 * (`smi_string_cache`, a GC root) to its full size, ~64 KB that is never given
 * back. The DOM's own conversion (WebIDL `DOMString`, which is ECMAScript
 * `ToString`, so the characters are identical) does not touch that cache. A
 * `<For>` of rows rendering `{row.id}` paid the 64 KB once per page.
 *
 * Why `textContent` and not `replaceChildren(n)` / `append(n)` /
 * `createTextNode(n)`: it is the cheapest of them in Chromium, ~21 µs less per
 * 1,000 row-id cells than `replaceChildren(n)` on the row board's create path.
 * happy-dom writes `''` for `textContent = 0` / `NaN`; that is fixed in the
 * test setup (`vitest.setup.ts`), never bent around here.
 */
function _replaceText(node: Element, text: string | number): void {
  node.textContent = text as string
}

/**
 * Compiler-emitted STATIC child setter for a bare `{x}` child whose type the
 * compiler could not statically resolve (a function param, a custom prop, a
 * function-return const). Primitives take the historical `textContent` fast
 * path; a VNode or a VNode-array is MOUNTED — so `<div>{items}</div>` where
 * `items` is a `VNode[]` from any source renders the elements instead of the
 * "[object Object]" text coercion. Same VNode/array detection as the dev
 * coercion warning; everything else stringifies exactly as `textContent = x`
 * did (no behavior change for non-VNode values). The reactive counterpart is
 * `bindPolymorphicText` (a reactive child can also swap text↔VNode).
 */
export function _setChild(node: Element, value: unknown): void {
  // A FUNCTION is an accessor, as it is on the h() path (`mountChild`'s function
  // branch). The compiler routes every child it cannot type statically here —
  // a named binding (`const label = () => …`, `function label() {}`), a helper
  // param, a function-valued prop — and `textContent = fn` rendered the
  // closure's SOURCE (#4086). Mount it reactively instead; the mount's cleanup
  // goes to the active EffectScope (`ownByScope`), so it is disposed with its
  // owner.
  //
  // ADOPTED element (hydration, `!_freshBind`): the server already rendered the
  // value as this element's whole child list (SSR elides the range markers for
  // a sole accessor child), and `mountChild` would append a second copy beside
  // it. That holds for a VNode / VNode-array exactly as for an accessor
  // (#4370). It bites whenever the adopt verifier admits the element — most
  // visibly a `<For>` row's plan replay, which checks rows 2..N only at the
  // spots row 1 recorded, so a row whose cell holds a VNode is adopted on the
  // strength of a row whose cell held a string. Both kinds go to the
  // marker-less slot hydrator, which walks the value against the server's
  // child list and adopts it.
  // A #4599 region is claimed there by identity (see `_park`, `regions.ts`),
  // or mounted fresh where user code filled it.
  if (typeof value === 'function' || _isMountableTextValue(value)) {
    if (!_freshBind && _slotHydrator !== null) {
      ownByScope(_slotHydrator(value as never, node, null, 1))
      return
    }
    // The element leaves as a unit with its template, so the mount needs only
    // its effect cleanups (`mountChildAsUnit`): no per-node removers.
    ownByScope(mountChildAsUnit(value as VNodeChild, node, null))
  } else {
    // Sole-text fast path: when the element already holds exactly one text
    // node (the hydration-ADOPTION case — the SSR text is still in place —
    // and any repeat-set case), write `.data` in place instead of
    // `textContent =` (which removes + recreates the node). Chromium
    // short-circuits same-value data writes, so an adopted row whose SSR text
    // already matches pays nearly nothing. Fresh mounts have no children and
    // take the textContent branch unchanged.
    // On a fresh clone the compiled cell is empty, so the adoption probe is
    // skipped (`textContent =` would replace any children regardless).
    const fc = _freshBind ? null : node.firstChild
    // The shared child-text rule (`_childText`), never the DOM's own coercion:
    // `textContent = ['a', 'b']` renders `a,b` where SSR renders `ab`. A
    // string, the dominant value, skips the call. A NUMBER is handed to the DOM
    // unconverted (see `_replaceText`).
    const text = textValue(value)
    // Dev, adopting: the same write, reported if it changed the server's text
    // (#4419). A separate block so production keeps exactly the write below:
    // neither consumes a #4599 region's mark, so `_settleRegions` treats the
    // region the same in both builds.
    if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind) {
      devAdoptedTextWrite(node, fc, text, _replaceText)

      return
    }
    if (fc !== null && fc.nodeType === 3 && fc.nextSibling === null) {
      ;(fc as Text).data = text as string
    } else {
      _replaceText(node, text)
    }
  }
}

/**
 * Mixed-content sibling of `_setChild` — sets a static `{x}` child that shares
 * its parent with other nodes, at the compiler-emitted `<!>` placeholder
 * position. A VNode/VNode[] value MOUNTS before the placeholder (then the
 * placeholder is removed); everything else replaces the placeholder with a
 * text node — the historical `document.createTextNode(x) + replaceChild` shape.
 */
export function _setChildAt(parent: Node, placeholder: ChildNode, value: unknown): void {
  // HYDRATION counterpart. The adoption verifier relaxes an element whose
  // template has a `<!>` as its only child — it reads that as a sole slot whose
  // SSR markers were elided — and then skips verifying the element's children.
  // But the compiler routes two shapes here rather than to `_mountSlot`:
  //
  //   <div><>{rows}</></div>      fragment wrapper
  //   <div>{null}{rows}</div>     dropped nothing-rendering sibling
  //
  // because `classifyJsxChild` recurses fragments and drops `{null}`, while
  // `ssrSoleChild` counts both — so the template gets a `<!>` at firstChild
  // while the slot is NOT sole to SSR. And when the value is STATIC, SSR emits
  // no markers either way, so the verifier's marker re-check cannot separate
  // "sole, elided" from "static, never applicable" and adopts.
  //
  // With no hydrate path here, `placeholder` was the SERVER's first child, and
  // the mount-then-remove below inserted a fresh copy beside the server's nodes
  // and removed exactly one of them:
  //
  //   ssr       <div class="w"><b>a</b><i>b</i></div>
  //   hydrated  <div class="w"><b>a</b><i>b</i><i>b</i></div>
  //   fresh     <div class="w"><b>a</b><i>b</i></div>
  //
  // A clone's placeholder is an EMPTY COMMENT; a server node never is, which is
  // what tells the two apart. The parent's tag boundary supplies the extent, so
  // the hydrator adopts over the whole child list exactly as it does for a real
  // sole slot. No cleanup is threaded because this is the STATIC path — the
  // content leaves with the clone, as it did before.
  //
  // A MARKED range (#4385 D): the SSR compile brackets every fixed child the
  // client lowers to a placeholder, so an adopted placeholder is usually the
  // slot's own `<!--$-->` — a trailing range the verifier left in place, or a
  // mid range it parked. Its extent is the range, never the parent's whole
  // child list, so it is handed over as `_mountSlot` hands over its own.
  const open = isRangeOpen(placeholder)
  if (_slotHydrator !== null && (open || (!isCloneSlotPlaceholder(placeholder) && !isMidSlotText(placeholder)))) {
    ownByScope(_slotHydrator(value as never, parent as Element, open ? (placeholder as Comment) : null, 1))
    return
  }
  // A function is an accessor (see `_setChild`) — mount it reactively.
  if (typeof value === 'function' || _isMountableTextValue(value)) {
    ownByScope(mountChildAsUnit(value as VNodeChild, parent, placeholder))
    placeholder.remove()
  } else {
    // The shared child-text rule (`_childText`): nullish and `false` render
    // EMPTY, an array of primitives concatenates. `String()` put the word
    // "null" (and "false", and `a,b` for an array) on the page where SSR
    // renders nothing / `ab`. A number reaches the DOM unconverted (see
    // `_replaceText`); `createTextNode` and `Text.data` convert it per the spec.
    const text = textValue(value) as string
    if (!isMidSlotText(placeholder)) {
      parent.replaceChild(document.createTextNode(text), placeholder)
    } else if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind) {
      // A verifier-collapsed MID slot (see `MID_SLOT_TEXT`) holding the server's
      // own text: write in place and keep the node, the same sole-text fast path
      // `_setChild` takes. A `<For>` row's `Item {r.n}!` reaches here; without
      // this the element adopts but its one dynamic text is swapped for a fresh
      // node. When server and client agree the value already matches; when they
      // do not, the write is a correction, which dev reports (#4419).
      const before = (placeholder as Text).data
      ;(placeholder as Text).data = text
      reportTextWrite(placeholder, before, 'text')
    } else {
      ;(placeholder as Text).data = text
    }
  }
}

function _warnTextCoercion(v: unknown, node: Text): void {
  // Belt-and-braces: every call site is already inside the bare dev gate
  // (which is what makes this helper tree-shakeable); this early return is
  // the in-function guard `pyreon/dev-guard-warnings` recognises.
  if (process.env.NODE_ENV === 'production') return
  if (v == null || (typeof v !== 'object' && typeof v !== 'function')) return
  const flagged = node as Text & { __pyreonWarnedCoercion?: boolean }
  if (flagged.__pyreonWarnedCoercion) return
  if (typeof v === 'function') {
    flagged.__pyreonWarnedCoercion = true
    console.warn(
      '[Pyreon] A function was coerced to its source string in a text position. ' +
        "If you cast an accessor with 'as never', remove the cast — the compiler treats " +
        'the cast expression as static. Accessor-typed JSX attributes accept the function form directly.',
    )

    return
  }
  if (_isMountableTextValue(v)) {
    flagged.__pyreonWarnedCoercion = true
    console.warn(
      '[Pyreon] A VNode was coerced to "[object Object]" in a text binding: the bound ' +
        'text node has no parent, so the subtree could not be mounted in its place ' +
        '(attached bindings upgrade to a subtree mount automatically). Attach the text ' +
        'node before binding, or mount the VNode via mountChild directly.',
    )
  }
}

// ─── Direct text binding (bypasses effect system) ────────────────────────────

/**
 * Compiler-emitted direct text binding for single-signal text nodes.
 *
 * When the compiler detects `{signal()}` as the only reactive expression
 * in a text binding, it emits `_bindText(signal, textNode)` instead of
 * `_bind(() => { textNode.data = signal() })`.
 *
 * This bypasses the effect system entirely:
 * - No deps array allocation
 * - No withTracking / setDepsCollector overhead
 * - No `run` closure
 * - Signal.subscribe is used directly (O(1) subscribe + unsubscribe)
 *
 * VNode upgrade (PZ-02 fix): the binding is text-FIRST, not text-ONLY. A
 * signal whose value is a VNode / NativeItem / VNode[] permanently upgrades
 * to a subtree mount at the text node's position (the swap core shared with
 * `bindPolymorphicText`) — matching what SSR already renders for the same
 * shape. The string hot path stays byte-identical until a VNode is actually
 * seen: the no-change bail (against the last string written) is untouched, and the
 * detection is ONE `typeof v === 'object'` short-circuit on the
 * value-actually-changed branch only.
 *
 * @param source - A signal (anything with `._v` and `.direct`)
 * @param node - The Text node to update
 * @param caller - Optional slow-path receiver/caller. Compiler emits this for
 *   MemberExpression callees like `row.label()` so the slow path preserves
 *   `this` if `source` turns out to be a method. Fast path ignores it — see
 *   {@link resolveSlowCaller} for the two accepted shapes.
 */
/**
 * Resolve the slow-path invoker for a compiler-emitted member-chain binding.
 *
 * Runs ONLY when `source` turned out NOT to be a signal/computed (no `.direct`)
 * — i.e. a plain zero-arg method like `{d.toLocaleDateString()}`, where calling
 * the already-detached `source` would lose `this`. The `.direct` fast paths in
 * `_bindText` / `_bindDirect` return before reaching this.
 *
 * Two shapes reach here, in SEPARATE positional slots:
 *   - `receiver` (slot 4, depth-1 member chains): the object the member was
 *     read from. Costs NO allocation at the call site — the emitter passes an
 *     identifier already in scope (`row`), rather than minting a
 *     `() => row.label()` thunk per row that the fast path then discards.
 *   - `caller` (slot 3, deeper chains + any older compiler's output): a thunk,
 *     invoked as-is.
 *
 * The slots are separate BECAUSE A RECEIVER CAN ITSELF BE CALLABLE, so
 * `typeof x === 'function'` cannot tell the two apart. `{Date.now()}` is the
 * everyday proof: `Date` is a function, so a single shared slot would read the
 * receiver as a thunk and evaluate `Date()` — rendering a date string where the
 * source asked for a timestamp. Keeping them apart also means an older
 * compiler's slot-3 thunk still works unchanged.
 *
 * The closure built for the receiver case is allocated once per BINDING on the
 * slow path only — never on the fast path, and never per fire.
 */
function resolveSlowCaller(
  source: unknown,
  caller: (() => unknown) | undefined,
  receiver: object | undefined,
): () => unknown {
  if (receiver !== undefined) return () => (source as (this: unknown) => unknown).call(receiver)
  if (caller !== undefined) return caller
  return source as () => unknown
}

/**
 * Text binding for a component PROP read — `<span>{props.value}</span>`.
 * `makeReactiveProps` installs the compiler's reactive-prop thunk as the
 * property GETTER, so the getter is reachable by descriptor even though a
 * plain read yields the value. When that getter carries `.direct` (an `_rpd`
 * thunk over a bare signal call) the binding takes the O(1) direct tier —
 * `_bindText` on the getter, whose `._v` delegates to the signal — and its
 * teardown is a slot write instead of a hashed `Set.delete`. Any other getter
 * (a general `_rp`, a `mergeProps`-wrapped one, a plain data property) takes
 * the tracked polymorphic path exactly as before. Value semantics are
 * identical on both paths: the getter's value, re-rendered on change.
 */
export function _bindProp(props: object, key: string, node: Text, parent: Node): () => void {
  // A parked slot placeholder (#4385): adopt the server content instead.
  if (_parkedPending > 0) {
    const adopted = _adoptParkedText(node, () => (props as Record<string, unknown>)[key] as VNodeChild)
    if (adopted !== null) return adopted
  }
  const d = Object.getOwnPropertyDescriptor(props, key)
  if (d !== undefined && d.get === undefined && d.set === undefined) {
    // An own DATA property: a props object's data properties are fixed at
    // creation (reactive props are getters), so this binding can never update.
    // Text-ish values write once and leave nothing behind — the same coercion
    // and adopted-node read-back as the poly core's text write. Objects and
    // functions (a VNode, an accessor) keep the general path below.
    const v = d.value as unknown
    if (v === null || (typeof v !== 'object' && typeof v !== 'function')) {
      // A number goes to the DOM unconverted (see `text-value.ts`). A FRESH
      // clone is written outright; an adopted node only when its server text
      // differs.
      const next = textValue(v)
      if (_freshBind) {
        node.data = next as string
        return _noopDispose
      }
      if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind)
        reportFirstText(node, v, next, 'reactive')
      if (textChanged(next, node.data)) node.data = next as string

      return _noopDispose
    }
  }
  const g = d !== undefined ? (d.get as ({ _v?: unknown; direct?: (fn: () => void) => () => void } & (() => unknown)) | undefined) : undefined
  if (g !== undefined && typeof g.direct === 'function') return _bindText(g, node)

  return bindPolymorphicText(() => (props as Record<string, unknown>)[key] as VNodeChild, node, parent)
}

/**
 * `_bindText`'s tracked tier: a bare callable with no `.direct()`. The
 * renderEffect keeps tracking `fn`'s reads across the upgrade — after the first
 * VNode-shaped value every re-run routes through the swap core, whose child
 * mounts are untracked. The dev label skips two frames (this helper and
 * `_bindText`) so it still names the compiled template that emitted the call.
 */
function bindTextTracked(fn: () => unknown, node: Text, ownerAtSetup: ReturnType<typeof getContextOwner>): () => void {
  let core: PolyTextCore | null = null
  // Last value written, raw — same read-back saving as the fast path above.
  let written: TextValue | null | undefined = null
  const disposeEffect = _renderBind(() => {
    const v = fn()
    if (core !== null) {
      core.apply(v as VNodeChild)
      return
    }
    const next = textValue(v)
    if (written === null) {
      written = _freshBind ? undefined : node.data
      // Dev: the first write into ADOPTED server text (#4419).
      if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind)
        reportFirstText(node, v, next, 'reactive')
    }
    if (textChanged(next, written)) {
      if (typeof v === 'object' && v !== null && _isMountableTextValue(v)) {
        const parent = node.parentNode
        if (parent !== null) {
          core = createPolyTextCore(node, parent, ownerAtSetup)
          core.apply(v as VNodeChild)
          return
        }
      }
      if (process.env.NODE_ENV !== 'production') _warnTextCoercion(v, node)
      // A number goes to the DOM unconverted (see `text-value.ts`).
      node.data = next as string
      written = next
    }
  })
  if (process.env.NODE_ENV !== 'production')
    _rdLabelBinding(disposeEffect, 'text', node, undefined, 2)
  // Dead binding that stayed text: no re-run can happen and no subtree exists.
  if (disposeEffect === _noopDispose && core === null) return _noopDispose

  return () => {
    disposeEffect()
    if (core !== null) core.dispose()
  }
}

export function _bindText(
  source: { _v?: unknown; direct?: (fn: () => void) => () => void },
  node: Text,
  caller?: () => unknown,
  receiver?: object,
): () => void {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.bindText')
  // A parked slot placeholder (#4385): adopt the server content instead.
  if (_parkedPending > 0) {
    const adopted = _adoptParkedText(node, resolveSlowCaller(source, caller, receiver) as () => VNodeChild)
    if (adopted !== null) return adopted
  }
  // Captured for the upgrade path: components mounted by a LATER upgrade run
  // inside a signal dispatch with no ambient owner, so they must resolve context
  // through the owner active at SETUP — same discipline as renderEffect's
  // snapshot capture.
  const ownerAtSetup = getContextOwner()
  // Fast path: source has .direct() (signal or computed)
  if (source.direct) {
    // Lifecycle slot: null until subscribed, the textUpdate unsubscriber before
    // an upgrade, the combined cleanup after one. The returned disposer reads it
    // late so ONE stable function survives the subscriber swap.
    let disposer: (() => void) | null = null
    // The value this binding last wrote, RAW (a number stays a number, see
    // `text-value.ts`). Comparing against it instead of reading `node.data`
    // back saves a DOM read (and the string it returns) on every update.
    // `null` until the first call, which reads the node once so a
    // hydration-adopted node whose server text already matches is not
    // rewritten (`textChanged` compares a number with that text by the DOM's
    // own conversion).
    // `undefined` = the first call ran on a FRESH clone, where the current text
    // is the template placeholder and nothing needs preserving: write
    // unconditionally instead of reading the node back.
    let written: TextValue | null | undefined = null
    const textUpdate = () => {
      const v = source._v
      const next = textValue(v)
      if (written === null) {
        written = _freshBind ? undefined : node.data
        // Dev: the first write into ADOPTED server text (#4419).
        if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind)
          reportFirstText(node, v, next, 'reactive')
      }
      if (textChanged(next, written)) {
        // Value actually changed — the ONLY place the upgrade check runs, never
        // on the no-change hot path. Strings and numbers short-circuit on typeof.
        if (typeof v === 'object' && v !== null && _isMountableTextValue(v)) {
          const parent = node.parentNode
          if (parent !== null) {
            // Permanently upgrade this binding to a subtree mount. Swapping the
            // subscription mid-dispatch is safe: `_d1` is a single slot the
            // dispatch already dereferenced, and the `_d` Set path is enqueued
            // by reference.
            if (disposer !== null) disposer()
            const core = createPolyTextCore(node, parent, ownerAtSetup)
            core.apply(v as VNodeChild)
            const unsub = source.direct!(() => core.apply(source._v as VNodeChild))
            if (process.env.NODE_ENV !== 'production') _rdLabelDirect(unsub, null, 'child', parent)
            disposer = () => {
              unsub()
              core.dispose()
            }

            return
          }
          // No parent → nowhere to mount (detached manual binding). Fall
          // through to the historical String() coercion + dev warning.
        }
        if (process.env.NODE_ENV !== 'production') _warnTextCoercion(v, node)
        node.data = next as string
        written = next
      }
    }
    textUpdate()
    // Dev-only: correlate this text node with the signal/computed it displays so
    // devtools can answer "which signal drives this value?". Both node and source
    // are in scope here — an exact tag, not a heuristic. Tree-shaken in prod.
    if (process.env.NODE_ENV !== 'production') {
      const sourceId = _rdNodeId(source)
      if (sourceId !== undefined) _tagTextBinding(node, sourceId)
    }
    // Upgraded during the initial call → the core updater is already
    // subscribed; otherwise wire the text updater now.
    if (disposer === null) {
      disposer = source.direct(textUpdate)
      // Dev: name the graph node `direct()` registered for this updater, at
      // the compiled template that emitted the call (skipFrames=1 skips
      // `_bindText`).
      if (process.env.NODE_ENV !== 'production')
        _rdLabelBinding(textUpdate, 'text', node, undefined, 1, true)
    }

    return () => disposer!()
  }
  // Fallback: bare callable. Use the compiler-provided receiver/caller when
  // present (it preserves `this` for member-expression sources).
  return bindTextTracked(resolveSlowCaller(source, caller, receiver), node, ownerAtSetup)
}

// ─── Compiled text sink ──────────────────────────────────────────────────────

/**
 * Compiled sink for a text node that a single-source updater writes with an
 * already-formatted value: a signal method call (`{n().toFixed(2)}` →
 * `_bindDirect(n, (v) => _setText(t, v.toFixed(2)))`) and a selector ternary
 * (`{isSel(k) ? 'X' : 'Y'}` → `sel.subscribe(k, (m) => _setText(t, …))`).
 * The write is the raw `.data` assignment those updaters always made; the
 * helper exists so the write is reported to devtools (#4446), as every other
 * compiled sink's is (`_setAttr`, `_setClass`, …).
 */
export function _setText(node: Text, value: unknown): void {
  if (process.env.NODE_ENV !== 'production') _rdNoteTarget(node, 'text')
  node.data = value as string
}

// ─── Direct signal binding (bypasses effect system) ──────────────────────────

/**
 * Compiler-emitted direct binding for single-signal reactive expressions.
 *
 * Like _bindText but for arbitrary DOM updates (attributes, className, style).
 * When the compiler detects that a reactive expression depends on exactly one
 * signal call, it emits `_bindDirect(signal, updater)` instead of
 * `_bind(() => { updater() })`.
 *
 * Uses signal.direct() for zero-overhead registration:
 * - Flat array instead of Set (no hashing)
 * - Index-based disposal (no Set.delete)
 * - No deps array, no withTracking, no run closure
 *
 * @param source - A signal (anything with `._v` and `.direct`)
 * @param updater - Function that reads `source._v` and applies the DOM update
 * @param caller - Optional slow-path thunk (deeper member chains, and any
 *   older compiler's output). Fast path ignores it.
 * @param receiver - Optional slow-path receiver for a depth-1 member chain,
 *   kept in a SEPARATE slot from `caller` because a receiver can itself be
 *   callable (`Date`). Fast path ignores it — see {@link resolveSlowCaller}.
 */
export function _bindDirect(
  source: { _v?: unknown; direct?: (fn: () => void) => () => void },
  updater: (value: unknown) => void,
  caller?: () => unknown,
  receiver?: object,
): () => void {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.bindDirect')
  // Fast path: source has .direct() (signal or computed)
  if (source.direct) {
    // Dev: the initial write runs inside a binding-label frame so the compiled
    // updater's DOM setter (`(v) => _setAttr(el, "aria-busy", v)`) names the
    // binding, then the node `direct()` registered is labelled (`dom` when no
    // setter reported a write) and its disposer tagged. One body for both
    // builds: in production the dev calls fold away and `dispose` collapses
    // into the return. The frame closes in a `finally` (dev branch only — Bun
    // keeps an emptied `finally {}`, see `renderEffect`), so a throwing
    // updater cannot leave it open.
    if (process.env.NODE_ENV !== 'production') {
      _rdOpenBindingFrame()
      try {
        updater(source._v)
      } finally {
        _rdCloseBindingFrame()
      }
    } else updater(source._v)
    const dispose = source.direct(() => updater(source._v))
    if (process.env.NODE_ENV !== 'production') _rdLabelDirect(dispose, 1)

    return dispose
  }
  // Fallback: bare callable. Use the compiler-provided receiver/caller if there
  // is one (preserves `this` for member-expression sources); otherwise call
  // source directly.
  const fn = resolveSlowCaller(source, caller, receiver)
  const dispose = _renderBind(() => updater(fn()))
  // Dev: keep the label the updater's DOM setter reported; point the location
  // at the compiled template rather than at this helper.
  if (process.env.NODE_ENV !== 'production')
    _rdLabelBinding(dispose, null, null, undefined, 1)

  return dispose
}

export { _ref } from './compiled-ref'

// ─── Compiler-facing template API ─────────────────────────────────────────────

// Cache parsed <template> elements by HTML string — parse once, clone many.
//
// A plain Map with FIFO eviction on insert: get() does NOT touch ordering, so a
// cache HIT is a single Map lookup with no recency bookkeeping (see `_tpl` below
// for why touch-on-read was rejected). Bounded at TPL_CACHE_MAX because an app
// that builds JSX from user input could otherwise grow this unboundedly, with
// every unique string holding a parsed <template> alive. 1024 x ~1KB parsed is
// ~1MB worst case and no real codebase approaches the cap. (This was a
// `@pyreon/sized-map` instance; the cache only ever inserts on a MISS, so the
// class's re-insert and LRU branches were dead weight — ~0.2 KB gz in every
// app bundle for one line of eviction.)
const TPL_CACHE_MAX = 1024
const _tplCache = new Map<string, HTMLTemplateElement>()
/** A cached template carrying its parsed root element (see `_tpl`). */
type CachedTemplate = HTMLTemplateElement & { _root?: Element | null }

// True ONLY while `buildTpl` runs a bind against a FRESH CLONE (never during an
// adoption bind). Two per-row DOM reads exist purely so a hydration-ADOPTED
// node is not rewritten — `_setChild`'s `firstChild` probe and a text
// binding's first `node.data` read. On a fresh clone the answers are known
// (the compiled cell is empty, the text is the template placeholder), so
// those reads are skipped. Saved/restored around every bind (frame discipline
// — binds nest through child templates), so it can never leak past the
// synchronous bind into a later reactive re-run.
let _freshBind = false

/**
 * Compiler-emitted template instantiation.
 *
 * Parses `html` into a <template> element once (cached), then cloneNode(true)
 * for each call. The `bind` function wires up dynamic attributes, text content,
 * and event listeners on the cloned element tree. Returns a NativeItem that
 * mountChild can insert directly — no VNode allocation.
 *
 * This is the runtime half of the compiler's template optimisation. The compiler
 * detects static JSX element trees and emits `_tpl(html, bindFn)` instead of
 * nested `h()` calls. Benefits:
 * - cloneNode(true) is ~5-10x faster than sequential createElement + setAttribute
 * - Zero VNode / props-object / children-array allocations per instance
 * - Static attributes are baked into the HTML string (no runtime prop application)
 *
 * @example
 * // Compiler output for: <div class="box"><span>{text()}</span></div>
 * // (sole-dynamic-text child: the template bakes a ' ' placeholder text
 * //  node — no createTextNode/appendChild per instantiation)
 * _tpl('<div class="box"><span> </span></div>', (__root) => {
 *   const __e0 = __root.firstElementChild;
 *   const __t1 = __e0.firstChild;
 *   const __d0 = _bindText(text, __t1);
 *   return () => { __d0() };
 * })
 */
// ─── Compiled-template hydration adoption (SEAM) ────────────────────────────
// One-shot handoff: the <For> hydration-adoption path sets the SSR row root
// before invoking renderItem; the _tpl call inside consumes it and — when the
// registered VERIFIER approves — runs its bind against the EXISTING nodes.
// The verify/plan machinery lives in hydration-plan.ts and is registered at
// hydrateRoot CALL time (a module-load registration would be a top-level side
// effect pinning it into CSR bundles), so compiled CSR apps tree-shake ALL of
// it — _tpl carries only this slot and a nullable hook check.
let _tplAdoptTarget: Element | null = null

/** `_tpl` flag: the item may be torn down and mounted again (a component child). */
const TPL_REMOUNTABLE = 1
/** `_tpl` flag: the template is rooted at a bare SVG element — parse it as SVG. */
const TPL_SVG_ROOT = 2
let _tplAdoptConsumed = false
let _tplAdoptAllowPlan = false

/**
 * Set/clear the one-shot adoption target.
 *
 * `allowPlanReplay` opts into the verifier's cached-plan FAST PATH, which
 * spot-checks a recorded plan instead of re-walking the skeleton. That is only
 * sound when the caller guarantees successive targets are structurally
 * IDENTICAL — true for `<For>` rows (one `renderItem`, rows 2..N by
 * construction), false for anything else. It defaults OFF: the plan cache is
 * keyed by the TEMPLATE, and `_tplCache` is keyed by the HTML string and is
 * process-global, so two unrelated components that compile to the same
 * template share a plan. With replay unconditional, the second one skipped the
 * static-skeleton gate entirely and could adopt a byte-DIFFERENT server node —
 * reproduced as a local `<div class="other">` coming back as the server's
 * `<div class="root">`.
 */
export function _setTplAdoptTarget(el: Element | null, allowPlanReplay = false): void {
  _tplAdoptTarget = el
  _tplAdoptConsumed = false
  _tplAdoptAllowPlan = allowPlanReplay
}

/** Did the last _tpl call adopt the target (vs clone)? */
export function _tplAdoptDidConsume(): boolean {
  return _tplAdoptConsumed
}

/** Verifier hook — registered by hydrateRoot; true = target verified +
 * normalized, the compiled bind may run against it. */
export type TplAdoptVerifier = (
  tpl: HTMLTemplateElement,
  html: string,
  target: Element,
  allowPlanReplay?: boolean,
  rootDecorated?: boolean,
) => boolean

let _tplAdoptVerifier: TplAdoptVerifier | null = null

export function _setTplAdoptVerifier(v: TplAdoptVerifier): void {
  _tplAdoptVerifier = v
}

// DECLARED ROOT DECORATION (#4382): the brand `_declareRootDecoration`
// (`./root-decoration`, exported from `@pyreon/runtime-dom/internal`) sets on
// an item whose root `class` / `style` its decorating component owns. Read
// here through the same registry symbol, not an import, so the internal entry
// shares no chunk with the main one.
const ROOT_DECORATED: unique symbol = Symbol.for('pyreon.rootDecorated') as never
type DecoratedItem = NativeItem & { [ROOT_DECORATED]?: true }

// The adoption frame's flag (see `_tplAdoptTarget`): set by `__adoptAt`,
// consumed one-shot by the `buildTpl` it arms.
let _tplRootDecorated = false

// ─── Hydration-active window ─────────────────────────────────────────────────
// True for the duration of `hydrateRoot`'s SYNCHRONOUS walk (save/restored
// around it — never reset to a constant, hydration roots nest via islands).
// While active, `_tpl` DEFERS its build (see `_tpl` below) so each compiled
// template region adopts at ITS OWN DOM cursor when `hydrateChild` reaches it,
// instead of the first `_tpl` in an h()-argument evaluation window consuming
// the one-shot arm meant for the component root.
//
// Deliberately NOT derived from `_tplAdoptVerifier !== null`: the verifier
// stays registered after hydration completes, and keying deferral on it would
// defer every post-hydration client render too.
//
// It is also held while an ASYNC component that the walk met is still pending
// (#4353). Its body's code after an `await` runs in a later microtask, outside
// the synchronous walk, and builds the templates the component's `.then` then
// hydrates against the server range; built eagerly they could only clone and
// swap. The flag `_tpl` reads stays ONE boolean, recomputed here on the cold
// enter/leave paths, so a mount outside hydration pays nothing for this. A
// template built for an unrelated client render inside that window defers too,
// and its first `.el` read builds it un-armed: the same clone, built at mount.
let _hydrationActive = false
let _walkActive = false
let _asyncPending = 0

/** Set the hydration-active flag; returns the PREVIOUS value so callers can
 *  save/restore (frame discipline — hydration roots can nest via islands). */
export function _setHydrationActive(v: boolean): boolean {
  const prev = _walkActive
  _walkActive = v
  _hydrationActive = v || _asyncPending > 0

  return prev
}

/**
 * Keep `_tpl` deferring until the returned release runs: called by hydration
 * for an async component whose output is still pending. The release is
 * idempotent, and hydration calls it on every settle path and on unmount, so a
 * hold cannot outlive its component (a promise that never settles holds until
 * the component unmounts; deferral is only slower then, never wrong).
 */
export function _holdTplDeferral(): () => void {
  _asyncPending++
  _hydrationActive = true
  let held = true

  return () => {
    if (!held) return
    held = false
    _asyncPending--
    _hydrationActive = _walkActive || _asyncPending > 0
  }
}

// ─── MOUNT HOLES ─────────────────────────────────────────────────────────────
// A template element whose children are ALL absorbed COMPONENT children
// (`templatizeComponentChildren`) is emitted EMPTY and filled by trailing
// `_mountChild(vnode, el, null)` calls in source order. Its SSR counterpart
// holds the components' real output, which the adopt verifier would otherwise
// read as "extra elements" and reject — the whole reason the option is off.
//
// The compiler DECLARES such an element by baking `data-pyreon-hole` onto it,
// so the relaxation is explicit and CLOSED: only a declared hole skips its DOM
// range, and every other empty-in-the-template element keeps today's exact
// behaviour. That matters because `_setChild` and a spread `innerHTML` also
// target an empty template element and do NOT hydrate — a blanket "any empty
// element may have extra children" rule would duplicate or discard their
// content.
//
// The attribute never reaches user DOM: it is stripped from the cached
// template's content ONCE, at parse time, before any clone or signature walk.
// The stripped elements are remembered by IDENTITY (not by index — the
// positional variant is the repo's most-repeated bug class), so the runtime
// can never attribute a hole to the wrong element.
const HOLE_ATTR = 'data-pyreon-hole'
// Module-level registry, so the three questions, answered:
//  (1) EVICTION — weak keys, held only by `_tplCache`'s template content, which
//      is itself a Map capped at 1024 with FIFO eviction.
//  (2) CLEANUP CONTRACT — none needed; nothing here is a strong reference.
//  (3) EXERCISED — every hole-adoption spec goes through add + lookup.
// The catalogued hazard for a weak collection is its BACKING TABLE, which never
// shrinks after growth: here it takes one entry per distinct TEMPLATE ELEMENT
// that declares a hole, bounded by the app's template count, not by workload —
// unlike the per-ROW registry that grew a 32768-slot table on a 10k list.
const _tplHoleEls = new WeakSet<Element>()

/** Is this template-content element a compiler-declared mount hole? */
export function _isTplHoleEl(el: Element): boolean {
  return _tplHoleEls.has(el)
}

/** Strip + record a compiler declaration attribute on a freshly parsed
 *  template (shared by the hole + innerHTML markers below). */
function stripMarkers(content: DocumentFragment, attr: string, into: WeakSet<Element>): void {
  const marked = content.querySelectorAll(`[${attr}]`)
  for (let i = 0; i < marked.length; i++) {
    const el = marked[i] as Element
    el.removeAttribute(attr)
    into.add(el)
  }
}

// ─── dangerouslySetInnerHTML DECLARATIONS ────────────────────────────────────
// A template element carrying a `dangerouslySetInnerHTML` binding is emitted
// EMPTY (the payload is applied by the bind's `_setHtml` line), so it is
// indistinguishable in the parsed template from a genuinely-empty element —
// and its SSR counterpart is FULL (the server rendered `__html` as inner
// content). The adopt verifier would read those children as extra elements and
// reject, cloning the whole template: the exact rebuild this declaration
// exists to prevent (measured: 9,111 of a docs page's 9,511 rebuilt body nodes
// were Shiki output under such elements).
//
// Same mechanism as HOLE_ATTR, same reasoning: the compiler DECLARES the
// element by baking `data-pyreon-html` onto it, so the verifier's relaxation
// ("this element accepts ANY server children — the binding owns them") is
// explicit and CLOSED. A blanket "empty template element accepts children"
// rule is rejected above for holes and rejected here for the same reason.
// The attribute is stripped at parse time, before any clone or signature walk,
// and elements are remembered by IDENTITY. Registry lifecycle mirrors
// `_tplHoleEls` (weak keys held by `_tplCache`'s capped Map).
const HTML_ATTR = 'data-pyreon-html'
const _tplHtmlEls = new WeakSet<Element>()

/** Is this template-content element a compiler-declared innerHTML element? */
export function _isTplHtmlEl(el: Element): boolean {
  return _tplHtmlEls.has(el)
}


/**
 * Per-hole DOM cursors for the adopting bind currently running, keyed by the
 * TARGET (server) element. Populated by the verifier — which is the only thing
 * that knows a hole verified — and consumed by `_mountChild`.
 *
 * Module-level frame state: SAVED and RESTORED around each adopting bind, never
 * reset to a constant. Holes nest by construction (a hole's component hydrates
 * into its own template, whose bind has its own holes), and a nested `_tpl`
 * that cleared this to `null` on exit would silently strand the outer frame's
 * remaining holes on the plain mount path — appending a second copy beside the
 * server's.
 */
let _tplHoleCursors: Map<Element, ChildNode | null> | null = null

/** Verifier → `_tpl` handoff for the match it just approved (one-shot). */
let _tplPendingHoles: Map<Element, ChildNode | null> | null = null

export function _setTplHoleCursors(m: Map<Element, ChildNode | null> | null): void {
  _tplPendingHoles = m
}

/**
 * Hydrator seam — registered by `hydrateRoot` (never at module load, so CSR
 * bundles tree-shake all of hydrate.ts). Consumes `cursor` and returns
 * `[cleanup, nextCursor]`, exactly `hydrateChild`'s contract.
 */
export type TplHoleHydrator = (
  child: VNodeChild | VNodeChild[],
  parent: Node,
  cursor: ChildNode | null,
) => [() => void, ChildNode | null]

let _tplHoleHydrator: TplHoleHydrator | null = null

export function _setTplHoleHydrator(h: TplHoleHydrator): void {
  _tplHoleHydrator = h
}

/**
 * Compiler-emitted append of an absorbed COMPONENT child.
 *
 * Plain mount everywhere except inside an ADOPTING bind whose verifier
 * declared `parent` a mount hole — there the child HYDRATES the server nodes
 * from the hole's cursor instead of mounting a second copy beside them.
 * Requirement (2) of the mount-hole limit: relaxing the verifier alone
 * duplicates the page.
 */
export function _mountChild(
  child: VNodeChild | VNodeChild[],
  parent: Node,
  anchor: Node | null = null,
): () => void {
  if (_tplHoleCursors !== null && anchor === null && _tplHoleHydrator !== null) {
    const holes = _tplHoleCursors
    const el = parent as Element
    if (holes.has(el)) {
      const [cleanup, next] = _tplHoleHydrator(child, parent, holes.get(el) as ChildNode | null)
      holes.set(el, next)
      return cleanup
    }
  }
  // An absorbed component child appended into the clone — its DOM leaves with
  // the clone, so it needs effect-only cleanups (see `mountChildAsUnit`).
  return typeof child === 'function' ? mountChild(child, parent, anchor) : mountChildAsUnit(child, parent, anchor)
}

/**
 * Drop whatever the server sent that this render did not claim.
 *
 * A hole whose bind consumed every node leaves the cursor at `null` and this
 * removes nothing. A hole the bind never touched still holds its start cursor,
 * so the whole range goes — which is not a repair but the CORRECT result: the
 * template element is empty, so an element with no children is precisely what
 * the clone-and-swap path would have produced. That is what keeps a
 * mis-declared hole costing an adoption rather than correctness.
 */
function sweepHoles(holes: Map<Element, ChildNode | null>): void {
  for (const cursor of holes.values()) {
    let n: ChildNode | null = cursor
    while (n !== null) {
      const nx: ChildNode | null = n.nextSibling
      n.remove()
      n = nx
    }
  }
}

/**
 * `flags` is a bit set the compiler computes from the JSX:
 *
 * - `TPL_REMOUNTABLE` (1): a template emitted as a component's child. The
 *   returned item SURVIVES being torn down and mounted again — see
 *   {@link RemountableItem}.
 * - `TPL_SVG_ROOT` (2): the template is rooted at a bare SVG element (`<g>`,
 *   `<path>`, `<linearGradient>`, … not enclosed in an `<svg>`). Setting
 *   `innerHTML` runs the HTML parser, which enters SVG foreign content only at a
 *   literal `<svg>`, so such a string would parse as inert HTML elements that
 *   render nothing (the `@pyreon/flow` edge bug: edges lower to
 *   `_tpl("<g><path…")`). With the flag the string is parsed inside an `<svg>`
 *   wrapper and the children are lifted back out, correctly namespaced.
 *
 * The compiler decides the SVG root at build time from the tag (its table is
 * every SVG element name that is not also an HTML one), so the runtime carries
 * no tag list.
 *
 * `key` is the JSX `key` of a KEYED root (`<tr key={row.id}>`). The compiler
 * passes it with `TPL_REMOUNTABLE` set, and the item carries it as `key`, the
 * field a VNode's key is read from: the keyed list reconciler (`isKeyedArray`,
 * `keyOfVNode`), hydration's keyed check and components reading their
 * children's keys all see it unchanged. The item builds at its mount, so a
 * keyed `.map()` that re-runs for every row and mounts only the new keys
 * clones nothing for the rows it keeps.
 */
export function _tpl(
  html: string,
  bind: (el: HTMLElement) => (() => void) | null,
  flags = 0,
  key: string | number | null = null,
): NativeItem {
  if ((flags & TPL_REMOUNTABLE) !== 0) return new RemountableItem(html, bind, flags & TPL_SVG_ROOT, key)
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.tpl')
  const tpl = tplOf(html, flags)
  // Cache-HIT is a no-op — no LRU touch. The previous `delete + set` re-insert
  // cost 2 Map ops per call and dominated the hot path (a 10,000-row create paid
  // 20,000 Map ops on LRU bookkeeping alone). FIFO can evict a frequently-used
  // early template before a rarely-used later one, but only once the cache is
  // full; no realistic app approaches 1024 distinct templates, and the worst
  // case is a one-time re-parse.
  // ─── Hydration: DEFERRED build ──────────────────────────────────────────
  // During `hydrateRoot`'s synchronous walk, building here is premature:
  // h()-argument evaluation reaches a child `_tpl` BEFORE the walk knows which
  // server node it corresponds to, so an eager build could only (a) consume the
  // one-shot arm meant for the component root — failing its tag gate and
  // cloning, with the bind then mounting the whole subtree into the detached
  // clone (the measured 95%-of-a-page retention loss), or (b) run un-armed and
  // clone. Instead, return a LAZY NativeItem: `hydrateChild`'s walk calls
  // `__adoptAt(cursor)` when the item meets its REAL DOM cursor, and only then
  // does the build run — armed with the right node. The one eager exception is
  // a live arm whose root tag MATCHES: that is the historical component-root /
  // `<For>`-row path (plan replay included) and stays byte-identical. A live
  // arm whose tag MISMATCHES is left UNTOUCHED — it belongs to an element this
  // call is a descendant/sibling of, and consuming it here is exactly the
  // theft deferral exists to stop.
  // One comparison decides: DEFER unless a live arm's tag MATCHES this
  // template's root (the historical eager path). `null?.tagName` is undefined,
  // so "no arm" and "arm mismatch" both defer; a rootless template compares
  // undefined === undefined and builds eagerly, which fails exactly where the
  // CSR path always has.
  if (_hydrationActive && _tplAdoptTarget?.tagName !== tpl.content.firstElementChild?.tagName) {
    return deferTpl(tpl, html, bind)
  }

  return buildTpl(tpl, html, bind)
}

/**
 * The parsed template for `html`, from the cache or parsed now (see `_tpl`).
 * Shared by `_tpl` and `_cond`'s static branches, so one HTML string is parsed
 * once and cloned from one root whichever helper meets it first.
 */
function tplOf(html: string, flags: number): CachedTemplate {
  let tpl = _tplCache.get(html)
  if (tpl !== undefined) return tpl
  tpl = document.createElement('template')
  if ((flags & TPL_SVG_ROOT) !== 0) {
    // Parse inside an `<svg>` wrapper so root + descendants land in the SVG
    // namespace, then MOVE the parsed children into the cache template's
    // content — moving preserves `namespaceURI`, and the cloned root inherits it.
    const wrapper = document.createElement('template')
    wrapper.innerHTML = `<svg>${html}</svg>`
    const svg = wrapper.content.firstElementChild
    if (svg) {
      while (svg.firstChild) tpl.content.appendChild(svg.firstChild)
    } else {
      tpl.innerHTML = html
    }
  } else {
    tpl.innerHTML = html
  }
  // Strip the compiler's mount-hole declarations BEFORE the template is
  // reachable by any clone or signature walk, so the attribute is invisible
  // to user DOM. Guarded by a string test: a build without
  // `templatizeComponentChildren` never contains one and pays a single
  // `includes` per newly parsed template.
  if (html.includes(HOLE_ATTR)) stripMarkers(tpl.content, HOLE_ATTR, _tplHoleEls)
  // Same guard for the dangerouslySetInnerHTML declarations. NOTE the two
  // `includes` probes cannot confuse each other: HOLE_ATTR is baked as a
  // bare valueless attribute and HTML_ATTR likewise, and neither string is
  // a substring of the other ("data-pyreon-hole" vs "data-pyreon-html").
  if (html.includes(HTML_ATTR)) stripMarkers(tpl.content, HTML_ATTR, _tplHtmlEls)
  // Remember the root to clone. `buildTpl` runs once per ROW, and reading
  // `tpl.content.firstElementChild` there costs two DOM getter calls per
  // clone for a node that never changes once parsed (markers are stripped
  // above, before this point). A JS field read replaces both.
  //
  // The clone source is a copy OWNED BY THE PAGE DOCUMENT (#4390). A clone of
  // `tpl.content` belongs to the template's inert document (no
  // `defaultView`) until it is inserted, and compiled refs and binds run on
  // the clone before that: a ref read `el.ownerDocument.defaultView` as
  // `null` (`@pyreon/virtual` never observed scroll), where an h()-built
  // element is the page document's from `createElement`. Importing the root
  // ONCE here makes every clone the page document's, with nothing added per
  // clone and no adoption walk on insertion. `tpl.content` stays as parsed:
  // the adoption verifier's signature walk reads it.
  const parsed = tpl.content.firstElementChild
  ;(tpl as CachedTemplate)._root = parsed === null ? null : (document.importNode(parsed, true) as Element)
  // FIFO eviction — drop the oldest entry once we hit the cap. Map iteration
  // order is insertion order, so `keys().next()` is the oldest.
  if (_tplCache.size >= TPL_CACHE_MAX) _tplCache.delete(_tplCache.keys().next().value as string)
  _tplCache.set(html, tpl)

  return tpl
}

/**
 * A compiled template used as a component CHILD is built ONCE, at the call site,
 * and handed to whatever reactive boundary the component renders it through. A
 * plain `_tpl` item is single-use: its cleanup disposes the bindings, and
 * mounting the SAME item again re-inserts an element nothing updates. That is
 * exactly what `<Show>` does — on hide then show, and on a `when` re-run — so a
 * `<Show>` toggled twice froze its content at the first value.
 *
 * This item remembers how it was made. Its cleanup marks it dead, and its next
 * use (the `el` read of whichever boundary mounts it again — `mountChild`, the
 * keyed reconciler, hydration) builds a fresh clone and re-runs `bind` against
 * it — the same thing a first mount does, so a revived item is
 * indistinguishable from a new one. No boundary checks anything: the revival
 * is the item's own, so a consumer cannot forget it. The item's identity is
 * stable across revivals, which is what lets a boundary recognize "the same
 * value" and skip an unnecessary teardown. A teardown must read `el` BEFORE it
 * calls `cleanup` (a read after it is a new use and builds again).
 *
 * Cost is paid only by templates emitted in a component-child position and by
 * keyed roots (one object per item, the disposer closure on first mount);
 * `<For>` rows and unkeyed component roots stay on the plain path. The class is
 * `RemountableItem`, below.
 */
/**
 * The re-mountable item, as ONE object per call. Built on FIRST USE, not at
 * creation: a compiled component child is created while its parent's JSX
 * arguments are being evaluated — before the enclosing component (a context
 * provider, say) has run its setup — so building here would mount every
 * component the template holds (a `<RouterView />`, a routed page) under the
 * wrong owner, where the provider's context does not reach. The first use is
 * the mount, which runs inside the right owner.
 *
 * A class with prototype accessors, not an object literal with getters over
 * closure state. Many of these items are created and never mounted: a keyed
 * `.map()` re-runs its callback for EVERY row on every list change and keeps
 * only the rows whose keys are new, so a swap of two rows in a 1,000-row list
 * created 1,000 rows' items to throw away. The literal cost one object, two
 * closures and six accessor closures per item and was 85% of that swap's
 * on-CPU time; an instance is one allocation, and the disposer closure is
 * made only when a mount first reads `cleanup`.
 */
class RemountableItem {
  readonly __isNative = true as const
  // One-letter fields: property names survive minification, and this class
  // ships in every bundle that compiles a component child.
  /** The current build, null until first use. */
  private c: NativeItem | null = null
  /** Dead: the cleanup ran, so the next use rebuilds (see `built`). */
  private d = false
  /** The stable disposer handed out by `cleanup`, made on first read. */
  private x: (() => void) | null = null

  constructor(
    /** `_tpl`'s arguments, kept to (re)build. */
    private h: string,
    private b: (el: HTMLElement) => (() => void) | null,
    private f: number,
    /** The element's JSX `key` (see `_tpl`), null when it has none. */
    readonly key: string | number | null,
  ) {}

  // A DEAD item rebuilds on its next use. The item revives itself rather than
  // asking each mount boundary to check first: a boundary that skipped the
  // check (the keyed reconciler's `renderInto` did) re-inserted the disposed
  // build, and a memoised keyed row closed and reopened never updated again.
  // Every first-use read (`el`, `__deferred`, `__adoptAt`) goes through here,
  // so every consumer mounts a live build. The flip side is a contract on
  // TEARDOWN: read `el` BEFORE calling `cleanup`, or the read builds again.
  // One branch on a field for the never-dead case; nothing allocated.
  private built(): NativeItem {
    if (this.d) {
      this.d = false
      this.c = null
    }
    return (this.c ??= _tpl(this.h, this.b, this.f))
  }

  get el(): HTMLElement {
    return this.built().el
  }

  // Always a function: even a bind with no disposers must mark the item dead.
  // The same function on every read — callers keep it as the row's cleanup.
  // Idempotent: a second call before the item is rebuilt disposes nothing, so
  // a build's bindings are disposed exactly once.
  get cleanup(): () => void {
    return (this.x ??= () => {
      if (this.d) return
      this.d = true
      this.c?.cleanup?.()
    })
  }

  // Hydration hands a DEFERRED item its real cursor; forward to the item
  // actually holding the build (the facade is transparent to that protocol).
  get __deferred(): true | undefined {
    return (this.built() as Partial<DeferredNativeItem>).__deferred
  }

  __adoptAt(domNode: Element): boolean {
    const inner = this.built()
    // A declaration made on this (outer) item belongs to the build it adopts.
    if ((this as unknown as DecoratedItem)[ROOT_DECORATED] === true) (inner as DecoratedItem)[ROOT_DECORATED] = true
    return (inner as Partial<DeferredNativeItem>).__adoptAt?.(domNode) ?? false
  }
}

/**
 * The build half of `_tpl` — armed-adoption attempt + clone fallback.
 * Extracted verbatim so the hydration path can DEFER it (run it later, at the
 * item's real DOM cursor) while CSR and the eager armed path keep today's
 * behavior byte-identically. Adoption is detectable by the caller as
 * `result.el === target` (an adopted build returns the live server node; a
 * clone is a detached fresh element).
 */
function buildTpl(
  tpl: HTMLTemplateElement,
  html: string,
  bind: (el: HTMLElement) => (() => void) | null,
): NativeItem {
  // Hydration adoption: bind against the verified SSR row instead of cloning.
  // The verifier is registered by hydrateRoot — null in CSR-only bundles.
  if (_tplAdoptTarget !== null) {
    const target = _tplAdoptTarget
    const allowPlan = _tplAdoptAllowPlan
    const rootDecorated = _tplRootDecorated
    _tplAdoptTarget = null // one-shot, cleared on ANY outcome
    _tplAdoptAllowPlan = false
    _tplRootDecorated = false
    _tplPendingHoles = null
    // What this verify and this bind park (#4385, #4599), settled after it.
    const prevPark = _beginParkBatch()
    if (_tplAdoptVerifier !== null && _tplAdoptVerifier(tpl, html, target, allowPlan, rootDecorated)) {
      const holes = _tplPendingHoles
      _tplPendingHoles = null
      // Belt-and-braces: a verified hole is only safe if something will
      // HYDRATE it. Both hooks are registered together, so this cannot fire —
      // and if it ever does, declining the adoption is the cheap failure.
      if (holes === null || _tplHoleHydrator !== null) {
        // Frame state: SAVE the enclosing bind's holes, install ours, RESTORE
        // on every exit — never reset to a constant. Holes NEST (a hole's
        // component hydrates into its own template, whose bind has its own
        // holes), and an exit that cleared this would strand the outer frame's
        // remaining holes on the plain mount path.
        const prevHoles = _tplHoleCursors
        _tplHoleCursors = holes
        const prevFresh = _freshBind
        _freshBind = false // an ADOPTED node holds server content — keep every read
        // Stays `undefined` when the bind throws.
        let cleanup: (() => void) | null | undefined
        try {
          // Dev: the binders report the server text they correct (#4419).
          cleanup =
            process.env.NODE_ENV !== 'production'
              ? _bindWithAdoption(true, bind, target as HTMLElement)
              : bind(target as HTMLElement)
          if (holes !== null) sweepHoles(holes)
        } finally {
          _tplHoleCursors = prevHoles
          _freshBind = prevFresh
          // Settle what this build parked; `cleanup` is unset when the bind threw.
          sweepParkedTexts(prevPark, cleanup !== undefined)
        }
        _tplAdoptConsumed = true
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('runtime.tpl.adopt')

        return { __isNative: true, el: target as HTMLElement, cleanup }
      }
    }
    // Not adopted: release what a failed verify parked; nothing is bound.
    sweepParkedTexts(prevPark, false)
  }
  // (adoption falls through to a normal clone on any verification bail)
  const root = (tpl as CachedTemplate)._root
  const el = (root !== undefined ? root : tpl.content.firstElementChild)?.cloneNode(
    true,
  ) as HTMLElement
  const prevFresh = _freshBind
  _freshBind = true
  let cleanup: (() => void) | null
  try {
    // Dev: a clone holds no server content, even inside an adopting bind.
    cleanup =
      process.env.NODE_ENV !== 'production' ? _bindWithAdoption(false, bind, el) : bind(el)
  } finally {
    _freshBind = prevFresh
  }
  // A CLONE is not a consumption. Stated on this exit too so `_tplAdoptDidConsume()`
  // describes THIS call rather than whichever nested `_tpl` ran last inside
  // `bind` — the reading the `<For>` row loop makes. Skipped entirely when no
  // verifier is registered, so a CSR-only bundle's hot path is unchanged.
  if (_tplAdoptVerifier !== null) _tplAdoptConsumed = false

  return { __isNative: true, el, cleanup }
}

/**
 * A `_tpl` NativeItem whose build is LAZY — created only while
 * `_hydrationActive` (see `_tpl`). Three ways it materializes:
 *
 *  • `__adoptAt(domNode)` — `hydrateChild`'s NativeItem branch calls this when
 *    the item meets its real DOM cursor: arm `domNode`, build (the verifier
 *    decides adopt-vs-clone), restore the arm frame. Returns whether adoption
 *    consumed the node (`el === domNode`).
 *  • a bare `.el` read — user/framework code inspecting the item before the
 *    walk reaches it (or a fresh `mountChild` during hydration): builds with
 *    whatever is armed AT THAT MOMENT — for the known paths nothing is, so
 *    this is today's clone.
 *  • `cleanup()` with the item never built — a no-op: nothing was constructed,
 *    so there is nothing to tear down.
 */
export interface DeferredNativeItem {
  readonly __isNative: true
  readonly __deferred: true
  readonly el: HTMLElement
  cleanup: () => void
  __adoptAt(domNode: Element): boolean
}

function deferTpl(
  tpl: HTMLTemplateElement,
  html: string,
  bind: (el: HTMLElement) => (() => void) | null,
): NativeItem {
  let built: NativeItem | null = null
  const ensureBuilt = (): NativeItem => (built ??= buildTpl(tpl, html, bind))
  const item: DeferredNativeItem = {
    __isNative: true,
    __deferred: true,
    get el() {
      return ensureBuilt().el
    },
    cleanup: () => {
      // Never built ⇒ nothing to tear down. `built.cleanup` may itself be
      // null (a bind with no disposers) — same optional-call as every other
      // NativeItem consumer.
      built?.cleanup?.()
    },
    __adoptAt(domNode: Element): boolean {
      if (built !== null) return false
      // Frame discipline: SAVE the entire arm frame, install ours, RESTORE on
      // every exit — never reset to a constant. `__adoptAt` runs mid-walk;
      // nested adoption windows exist (the build's bind hydrates holes, whose
      // components arm their own targets), and a caller may hold a live arm
      // across this call.
      const prevTarget = _tplAdoptTarget
      const prevAllow = _tplAdoptAllowPlan
      const prevConsumed = _tplAdoptConsumed
      const prevPending = _tplPendingHoles
      const prevDecorated = _tplRootDecorated
      _tplAdoptTarget = domNode
      _tplAdoptAllowPlan = false
      _tplPendingHoles = null
      _tplRootDecorated = (item as unknown as DecoratedItem)[ROOT_DECORATED] === true
      try {
        built = buildTpl(tpl, html, bind)
      } finally {
        _tplAdoptTarget = prevTarget
        _tplAdoptAllowPlan = prevAllow
        _tplAdoptConsumed = prevConsumed
        _tplPendingHoles = prevPending
        _tplRootDecorated = prevDecorated
      }

      return built.el === domNode
    },
  }

  return item as unknown as NativeItem
}

/**
 * Compiler-emitted collapsed rocketstyle call site.
 *
 * The runtime half of the P0 compile-time rocketstyle wrapper-collapse.
 * For a literal-prop call site like `<Button state="primary" size="md">Save</Button>`,
 * the build resolves the FULL rocketstyle/styler pipeline once (SSR
 * render of the real component) and the compiler emits ONE `_rsCollapse`
 * call instead of the 5-layer wrapper mount (rocketstyle → attrs HOC →
 * Element → Wrapper → styled). Measured 44× wall-clock, mountChild 9→1
 * (see .agents/guides/internals/references/experiments/e2-static-rocketstyle.md).
 *
 * Dual-emit (RFC decision 1): both the light- and dark-resolved class
 * strings are baked in; `isDark` is the app's live mode accessor (the
 * compiler threads it from the configured provider, e.g. `useMode` from
 * `@pyreon/ui-core`). A whole-theme/mode swap re-runs only this binding —
 * no remount — preserving Pyreon's reactive mode-switch contract. The
 * resolved CSS rules are injected once at module-eval via the styler's
 * idempotent `injectRules()` (emitted alongside this call), so the
 * collapsed site is self-sufficient: no prior runtime mount of the real
 * component is needed to populate the sheet.
 *
 * `bind` is the standard `_tpl` child/event binder for the (static)
 * children — identical to what the compiler emits for the non-collapsed
 * template path, so children reactivity / event delegation is unchanged.
 *
 * @param html  static element HTML WITHOUT the class attr (class is applied reactively)
 * @param lightClass  resolved styler class string for light mode
 * @param darkClass   resolved styler class string for dark mode
 * @param isDark  app mode accessor — `() => boolean` (true ⇒ dark)
 * @param bind  standard _tpl binder for children/events (or null)
 */
export function _rsCollapse(
  html: string,
  lightClass: string,
  darkClass: string,
  isDark: () => boolean,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
): NativeItem {
  // Single-class fast path: under cssVariables theming the resolver's light/dark
  // renders produce IDENTICAL classes (mode lives in the CSS cascade, not the
  // className), so skip the mode binding entirely.
  if (lightClass === darkClass) {
    return _tpl(html, (el) => {
      el.className = lightClass
      return bind ? bind(el) : null
    })
  }

  return _tpl(html, (el) => {
    // Reactive class: `_bindDirect`'s plain-callable fallback wraps this in a
    // renderEffect, so a mode swap re-runs ONLY this className assignment.
    const disposeClass = _bindDirect(isDark as unknown as { _v?: unknown }, (v) => {
      el.className = v ? darkClass : lightClass
    })
    if (process.env.NODE_ENV !== 'production') _rdLabelBinding(disposeClass, 'class', el, undefined, null)
    const disposeChildren = bind ? bind(el) : null
    if (!disposeChildren) return disposeClass

    return () => {
      disposeClass()
      disposeChildren()
    }
  })
}

/**
 * Compiler-emitted PARTIALLY-collapsed rocketstyle call site — PR 2 of
 * the partial-collapse build (`.agents/guides/internals/README.md` "Rocketstyle collapse" collapse-tail).
 *
 * Identical to {@link _rsCollapse} (one `_tpl` cloneNode, dual-emit
 * reactive class, no remount on mode swap) PLUS it re-attaches the
 * residual event handlers `detectPartialCollapsibleShape` (compiler
 * PR 1) peeled off the `on*`-handler-only subset (the 7.8% the bail
 * census measured). Handlers are orthogonal to the SSR-resolved styler
 * class, so `html` / `lightClass` / `darkClass` are byte-identical to a
 * full-collapse site's — the ONLY delta vs `_rsCollapse` is the handler
 * re-attach, routed through the CANONICAL `_bindEvent` → `applyEventProp`
 * path (delegation + batching + name normalization), so the collapsed
 * node behaves byte-identically to the 5-layer mount it replaced.
 *
 * @param handlers  `{ onClick: fn, onPointerEnter: fn, … }` — the peeled
 *   residual handlers; compiler PR 3 emits this object literal from the
 *   sliced source spans `detectPartialCollapsibleShape` returned.
 */
export function _rsCollapseH(
  html: string,
  lightClass: string,
  darkClass: string,
  isDark: () => boolean,
  handlers: Record<string, unknown>,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
): NativeItem {
  return _tpl(html, (el) => {
    const disposeClass = _bindDirect(isDark as unknown as { _v?: unknown }, (v) => {
      el.className = v ? darkClass : lightClass
    })
    if (process.env.NODE_ENV !== 'production') _rdLabelBinding(disposeClass, 'class', el, undefined, null)
    // Inline-first-disposer slot (mirrors the signal `_d1`->`_d` idiom): the
    // dominant collapsed shape is a single handler, so hold the first disposer
    // inline and promote to an array only on a 2nd. `Object.keys` (not `for...in`)
    // so prototype pollution can't inject a fake handler.
    let d0: (() => void) | null = null
    let dRest: (() => void)[] | null = null
    for (const key of Object.keys(handlers)) {
      const d = _bindEvent(el, key, handlers[key])
      if (!d) continue
      if (d0 === null) d0 = d
      else (dRest ??= []).push(d)
    }
    const disposeChildren = bind ? bind(el) : null

    return () => {
      disposeClass()
      if (d0) d0()
      if (dRest) for (const d of dRest) d()
      if (disposeChildren) disposeChildren()
    }
  })
}

/**
 * Compiler-emitted DYNAMIC-prop collapsed rocketstyle call site — PR 1
 * of the dynamic-prop partial-collapse build (next bite after the
 * `on*`-handler partial-collapse `_rsCollapseH`, `.agents/guides/internals/README.md` "Rocketstyle collapse"
 *  dynamic-prop bucket = 15.3% of all real-corpus sites).
 *
 * Generalises {@link _rsCollapse}'s 2-class (light/dark) dispatch to an
 * N-class dispatch for sites where one dimension prop is an enumerable
 * dynamic expression (e.g. `<Button state={cond ? 'primary' : 'secondary'}>`).
 * The compiler resolves EVERY value of that prop through the existing
 * SSR-render resolver (so each value gets its own light + dark class
 * baked in, byte-identical to a `_rsCollapse` site for that value), and
 * the runtime picks the right `(value × mode)` class via the user's
 * expression.
 *
 * Class layout in `classes` is **stride-2, value-major**: index
 * `2 * valueIndex + (isDark ? 1 : 0)`. For the canonical ternary case:
 *
 * ```
 * <Button state={cond ? 'primary' : 'secondary'}>Save</Button>
 *   →
 * __rsCollapseDyn(
 *   "<button>Save</button>",
 *   ["btn-primary-light", "btn-primary-dark", "btn-secondary-light", "btn-secondary-dark"],
 *   () => cond ? 0 : 1,
 *   () => __pyrMode() === "dark"
 * )
 * ```
 *
 * Both the value expression AND the mode accessor are reactive: a change
 * to either re-runs ONLY this className assignment, no remount (same
 * contract as `_rsCollapse`'s mode flip). Both dispatches share a single
 * `_bindDirect` so reading both inside one effect subscribes once per
 * source — Pyreon's effect dedupe handles the rest.
 *
 * The structural HTML template is shared across every value (asserted
 * by the resolver — divergent markup between values bails the collapse).
 * Mirrors `_rsCollapse`'s mode-divergence-bails invariant.
 *
 * `bind` follows the same contract as `_rsCollapse` — standard `_tpl`
 * child/event binder, runs after class binding, disposers chained.
 *
 * @param html  static element HTML WITHOUT the root `class=` attr
 * @param classes  flat array of `2 × valueCount` class strings,
 *   indexed `[v0_light, v0_dark, v1_light, v1_dark, ...]`. The runtime
 *   does no validation — the compiler is the source of truth (an
 *   out-of-range `valueIndex()` would coerce to `undefined` className,
 *   which is correct-for-zero-style — never crashes)
 * @param valueIndex  user expression returning 0..valueCount-1 — reactive
 * @param isDark  app mode accessor — reactive
 * @param bind  standard _tpl binder for children/events (or null)
 */
export function _rsCollapseDyn(
  html: string,
  classes: readonly string[],
  valueIndex: () => number,
  isDark: () => boolean,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
): NativeItem {
  return _tpl(html, (el) => {
    // One `renderEffect` drives the className from both accessors, subscribing to
    // both signals — a change to EITHER re-runs only this assignment, no remount.
    // Direct `renderEffect` rather than `_bindDirect` so `valueIndex()` runs
    // exactly ONCE per re-run: the `_bindDirect` fallback calls the source and
    // passes the result, and calling `valueIndex()` again inside would fire a
    // side-effecting cond expression twice.
    const disposeClass = _renderBind(() => {
      const idx = (valueIndex() << 1) | (isDark() ? 1 : 0)
      el.className = classes[idx] ?? ''
    })
    if (process.env.NODE_ENV !== 'production') _rdLabelBinding(disposeClass, 'class', el, undefined, null)
    const disposeChildren = bind ? bind(el) : null
    if (!disposeChildren) return disposeClass

    return () => {
      disposeClass()
      disposeChildren()
    }
  })
}

/**
 * Compiler-emitted DYNAMIC-prop + HANDLER collapsed rocketstyle call
 * site — closes the largest remaining real-corpus dynamic-collapse
 * gap (`.agents/guides/internals/README.md` "Rocketstyle collapse" — dynamic-prop bucket
 * = 15.4% of all real-corpus sites; the strict no-handler subset was
 * only 0.2% measured; this helper unlocks the handler-combined slice
 * that `tryDynamicCollapse` bails by design).
 *
 * Combines {@link _rsCollapseDyn}'s value-major class dispatch with
 * {@link _rsCollapseH}'s handler re-attachment. Handlers are orthogonal
 * to both the SSR-resolved styler class AND the value dispatcher (a
 * `state={cond ? 'a' : 'b'} onClick={h}` site's onClick is identical
 * for both `state="a"` and `state="b"` resolutions — the styler class
 * varies, the handler does not). So this helper is structurally the
 * union of the two, no new behavior:
 *
 * ```
 * <Button state={cond ? 'primary' : 'secondary'} onClick={go}>Save</Button>
 *   →
 * __rsCollapseDynH(
 *   "<button>Save</button>",
 *   ["pri-L", "pri-D", "sec-L", "sec-D"],
 *   () => cond ? 0 : 1,
 *   () => __pyrMode() === "dark",
 *   { onClick: go }
 * )
 * ```
 *
 * Class layout matches `_rsCollapseDyn` (stride-2 value-major):
 * `index = 2 * valueIndex + (isDark ? 1 : 0)`. Handler attachment
 * matches `_rsCollapseH` — routed through the canonical `_bindEvent`
 * → `applyEventProp` path (delegation + batching + name
 * normalization). All three reactives (valueIndex, isDark, handlers
 * — though handler identity is captured at the call site) compose
 * cleanly: a value flip OR a mode flip patches className IN PLACE
 * on the SAME node, handlers stay attached across both.
 *
 * Layer-pure: no styler / ui-core imports (the styler injection is
 * the emitted code's job via `__rsSheet.injectRules`).
 *
 * @param html        static element HTML WITHOUT the root `class=` attr
 * @param classes     flat array of `2 × valueCount` class strings, indexed
 *                    `[v0_L, v0_D, v1_L, v1_D, …]`
 * @param valueIndex  user expression returning 0..valueCount-1 — reactive
 * @param isDark      app mode accessor — reactive
 * @param handlers    `{ onClick: fn, onPointerEnter: fn, … }` — the
 *                    residual handlers peeled off the call site by the
 *                    compiler's emit (sliced source spans re-emitted
 *                    verbatim, paren-wrapped to keep arrow / sequence
 *                    expressions a single value)
 * @param bind        standard _tpl binder for children/events (or null)
 */
export function _rsCollapseDynH(
  html: string,
  classes: readonly string[],
  valueIndex: () => number,
  isDark: () => boolean,
  handlers: Record<string, unknown>,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
): NativeItem {
  return _tpl(html, (el) => {
    // Reactive class — identical shape to `_rsCollapseDyn`: one `renderEffect`
    // reads both accessors, so a change to EITHER re-runs only this className
    // assignment, no remount.
    const disposeClass = _renderBind(() => {
      const idx = (valueIndex() << 1) | (isDark() ? 1 : 0)
      el.className = classes[idx] ?? ''
    })
    if (process.env.NODE_ENV !== 'production') _rdLabelBinding(disposeClass, 'class', el, undefined, null)
    // Handler attachment — identical to `_rsCollapseH`: routes through the
    // canonical `_bindEvent` so delegation / batching / name normalization behave
    // byte-identically to the 5-layer mount. `Object.keys` (not `for...in`) so
    // prototype pollution can't inject a fake handler.
    const handlerDisposers: (() => void)[] = []
    for (const key of Object.keys(handlers)) {
      const d = _bindEvent(el, key, handlers[key])
      if (d) handlerDisposers.push(d)
    }
    const disposeChildren = bind ? bind(el) : null

    return () => {
      disposeClass()
      for (const d of handlerDisposers) d()
      if (disposeChildren) disposeChildren()
    }
  })
}

/**
 * Test-only: clear the template cache. Used by tests that assert on
 * cache size; never called by runtime code. Not exported from the
 * package's public index.
 */
export function _clearTplCache(): void {
  _tplCache.clear()
}

/**
 * Test-only: read current cache size. Used by tests that assert
 * eviction. Not exported from the package's public index.
 */
export function _tplCacheSize(): number {
  return _tplCache.size
}

/**
 * Mount a children slot inside a template.
 *
 * Compiler emits this instead of `createTextNode()` when it detects a
 * children expression (`props.children`, `own.children`). Unlike text nodes,
 * children can be VNodes, arrays, or reactive accessors — all handled by
 * `mountChild()`.
 *
 * @param children - The children value (VNode, string, array, or accessor)
 * @param parent - The parent element in the cloned template
 * @param placeholder - The comment placeholder node to replace
 * @param sole - Compiler verdict: this slot is its element's SOLE meaningful JSX
 *   child, the construct for which runtime-server ELIDES the `<!--$-->` range
 *   markers. Emitted (as `true`) only for that shape; absent otherwise.
 * @returns Cleanup function
 */
/** Shared no-op disposer for slots with no teardown work. MUST be a function:
 *  the compiler emits a slot's cleanup call UNCONDITIONALLY (`() => { __d0();
 *  __d1(); … }`), so returning `null`/`undefined` here makes that call throw
 *  `TypeError: <slot> is not a function` when the reactive boundary re-runs or
 *  unmounts. A falsy/boolean conditional slot (`{showLock && <button>}` → false)
 *  is exactly that case. */
const SLOT_NOOP = (): void => {}

/** The live `<!--$-->` opening an SSR-emitted accessor range. */
const isRangeOpen = (n: Node): boolean => n.nodeType === 8 && (n as Comment).data === '$'

/** The `<!--/$-->` closing one. */
const isRangeClose = (n: Node): boolean => n.nodeType === 8 && (n as Comment).data === '/$'

/**
 * Resolve the text node a compiled MIXED-CONTENT text slot binds into.
 *
 * The emit for `<p>Hello {n()}</p>` bakes a `<!>` placeholder and used to
 * inline `createTextNode("") + replaceChild` against it. That is right for a
 * CLONE and wrong for an ADOPTED container, where the placeholder ref resolves
 * to the live `<!--$-->` opening the range that already holds this slot's
 * server-rendered text. Replacing the OPEN MARKER left the server's own text
 * standing beside the fresh node, so the value rendered TWICE — `Count: 7`
 * hydrated to `Count: 77`.
 *
 * `_mountSlot` has been marker-aware for element slots since the compiled path
 * became a consumer of the SSR range; this is the same discrimination for the
 * text slot, which is why the two now read alike:
 *
 *   - clone (no adoption)   -> the template's inert `<!>`, an EMPTY comment
 *   - adopted, marked range -> the live `<!--$-->`, handled here
 *
 * Adopting the server's text node rather than rebuilding it is the point: it
 * keeps the node identity hydration exists to preserve, and it is what lets an
 * element carrying a trailing interpolation stay adopted instead of being
 * refused by the verifier as an ambiguous shape.
 */
export function _textSlot(parent: Node, placeholder: Node): Text {
  // A MID text slot the verifier already collapsed to its server text node
  // (see `TplSig.midSlots` / `MID_SLOT_TEXT`): the positional ref resolves
  // straight to the text. Adopt it. Unreachable from the clone path, where the
  // placeholder is always the template's `<!>` comment.
  if (isMidSlotText(placeholder)) return placeholder as Text
  if (isRangeOpen(placeholder)) {
    // Dev: when this hands the bind a FRESH node, the binder reports against
    // what the server rendered here (#4419), read before the range goes.
    if (process.env.NODE_ENV !== 'production') _rangeServerText = _serverTextOfRange(placeholder as Comment)
    // The shape SSR emits for a reactive text: exactly one text node between
    // the markers. Adopt it and drop both markers, leaving the DOM identical
    // to what a fresh client mount would have produced. A PARKED mid range (see
    // `PARKED_RANGE`) is never that shape: its content AND its close marker are
    // in the fragment, so the open's siblings are the static skeleton.
    const parked = hasParkedRange(placeholder)
    const first = placeholder.nextSibling
    if (!parked && first !== null && first.nodeType === 3) {
      const close = first.nextSibling
      if (close !== null && isRangeClose(close)) {
        parent.removeChild(placeholder)
        parent.removeChild(close)
        return first as Text
      }
    }
    const fresh = document.createTextNode('')
    parent.insertBefore(fresh, placeholder)
    if (process.env.NODE_ENV !== 'production') _markServerText(fresh, _rangeServerText)
    // A range holding CONTENT that is not one text node (a polymorphic value:
    // `['a ', <Code/>]`, a VNode), parked or in place. #4385: the placeholder
    // is PARKED against the range, so a polymorphic binding adopts the server's
    // nodes through the slot hydrator (which puts a parked range back) instead
    // of re-mounting them; a binding that cannot is swept after the bind.
    if (parked || (first !== null && !isRangeClose(first))) _park(fresh, placeholder as Comment)
    // EMPTY range (the accessor rendered ''): nothing to adopt, clear it.
    else clearSlotRange(placeholder as Comment)


    return fresh
  }
  const t = document.createTextNode('')
  parent.replaceChild(t, placeholder)

  return t
}

/**
 * Remove a slot's server range: a parked fragment hung off `open`, or the
 * marked `<!--$-->…<!--/$-->` run. Depth-counted, so a nested range cannot end
 * the walk early.
 */
function clearSlotRange(open: Comment): void {
  if (_takeParkedRange(open) !== null) {
    // The content and the close marker are in the fragment: only `open` is live.
    open.remove()

    return
  }
  let depth = 0
  for (let n: ChildNode | null = open; n !== null; ) {
    const next: ChildNode | null = n.nextSibling
    const d = n.nodeType === 8 ? (n as Comment).data : ''
    n.remove()
    if (d === '$') depth++
    else if (d === '/$' && --depth === 0) break
    n = next
  }
}

/**
 * Close a build's park batch and settle it: regions through the hydration side
 * (`_parkCloser`), then every #4385 text placeholder no binding adopted. After a
 * completed bind (`done`) the placeholder's server content is removed and dev
 * reports the rewrite; after a bind that threw, the mark is only released.
 */
function sweepParkedTexts(prev: Node[] | null, done: boolean): void {
  const mine = _endParkBatch(prev)
  if (mine === null) return
  // Regions first: what is left marked after that is text placeholders.
  _parkCloser?.(mine, done)
  for (const text of mine) {
    const open = _takeParked(text) as Comment | null | undefined
    if (open === undefined || !done) continue
    let server = ''
    if (open === null) {
      // Sole slot: every other child of the element is server content.
      const el = text.parentNode as Element
      if (process.env.NODE_ENV !== 'production') {
        for (const n of el.childNodes) if (n !== text) server += (n as Element | CharacterData).textContent
      }
      el.replaceChildren(text)
    } else {
      if (process.env.NODE_ENV !== 'production') server = _serverTextOfRange(open)
      clearSlotRange(open)
    }
    if (process.env.NODE_ENV !== 'production') reportTextWrite(text as Text, server, 'reactive')
  }
}

// Dev: the server text of the range `_textSlot` is resolving (set and read
// within one synchronous call).
let _rangeServerText = ''

function _serverTextOfRange(open: Comment): string {
  const parked = peekParkedRange(open)
  return parked !== undefined ? parked.textContent : rangeText(open)
}

/** The template's own inert `<!>` — an EMPTY comment, which is what a cloned
 * (non-adopted) template hands `_mountSlot`. `null` is not one: an adopted
 * sole slot whose SSR content was empty passes `null`. */
const isCloneSlotPlaceholder = (n: Node | null): boolean =>
  n != null && n.nodeType === 8 && (n as Comment).data === ''

export { _markMidSlotText, _parkSlotRange, _takeParkedRange } from './slot-brands'

export { _setSlotHydrator, type SlotHydrator } from './parked-text'

/**
 * Where an ADOPTED slot's server content starts, or `undefined` for a clone's
 * inert `<!>` (see `_mountSlot` for the three adopted states and why their
 * order is load-bearing): the slot's `<!--$-->` (parked or in place), or `null`
 * for a SOLE slot whose markers SSR elided.
 */
function serverSlot(placeholder: Node, sole: unknown): Comment | null | undefined {
  if (placeholder != null && isRangeOpen(placeholder) && hasParkedRange(placeholder)) return placeholder as Comment
  if (sole && !isCloneSlotPlaceholder(placeholder) && !isMidSlotText(placeholder)) return null
  if (placeholder != null && isRangeOpen(placeholder)) return placeholder as Comment
  return undefined
}

export function _mountSlot(
  children: VNodeChild | VNodeChild[],
  parent: Node,
  placeholder: Node,
  sole?: boolean,
): () => void {
  // ADOPTED CONTAINER. When `_tpl` bound against the SSR node instead of a
  // clone, this placeholder is not the template's inert `<!>` comment but a
  // live server node, and mounting here would build a second copy and strand
  // the first — so the value is handed to hydration, which walks it against
  // those nodes. A clone's placeholder has empty comment data, so the two can
  // never be confused. The adopted placeholder is in one of THREE states, and
  // the order of the tests is load-bearing:
  //
  //   1. PARKED mid range — the verifier moved a mid slot's element content into
  //      a fragment hung off its `<!--$-->`, which stayed in place as the
  //      placeholder (see `PARKED_RANGE`). Recognised by its brand first.
  //   2. MARKER-LESS (SOLE) range — runtime-server ELIDES the `<!--$-->` pair
  //      when the accessor is its element's SOLE child, because the tag boundary
  //      already delimits the extent (see `soleAccessorChild` there). That
  //      elision was designed against the `h()` pair — SSR render and
  //      `hydrateSoleAccessorChild` — and this compiled `_tpl` + `_mountSlot`
  //      path is a THIRD consumer of the same shape. The placeholder is then the
  //      first SSR-rendered node, or `null` when the slot rendered nothing.
  //
  //      Whether the slot IS sole is the compiler's verdict (`sole`), derived
  //      from the same JSX-level predicate the SSR emit uses for `_escSole`.
  //      Nothing at runtime can decide it. Position cannot: `<main>{null}{acc}`
  //      and `<span><>{acc}</></span>` are NOT sole to SSR (the `{null}` and
  //      the fragment count as children, so the slot is MARKED), yet the client
  //      template renders no node for either, and the slot's ref lands on
  //      `firstChild` exactly as a sole slot's would. The marker cannot either:
  //      a sole slot's VALUE can itself begin with a range — a `<Show>`'s root
  //      accessor, a fragment whose first child is an accessor — and SSR marks
  //      THAT range, so a sole slot's first child is a `<!--$-->` that is not
  //      its own. Reading it as the slot's range (which this did) handed the
  //      nested consumer a region whose markers were already consumed; it fell
  //      to the legacy remove-one-node path and everything after it DUPLICATED
  //      (compiled parity fuzz seeds 1237 and 2447 at 3000 seeds), while the
  //      positional test failed the mirror shapes (seeds 150, 273, 291).
  //   3. MARKED range — every other adopted slot; its ref resolves to its own
  //      live `<!--$-->`.
  //
  // A verifier-collapsed mid TEXT slot at index 0 (`MID_SLOT_TEXT`) never
  // carries `sole` — a mid slot has content after it — and takes the clone
  // path below like any `_textSlot`-shaped placeholder that reached here.
  if (_slotHydrator !== null) {
    const open = serverSlot(placeholder, sole)
    if (open !== undefined) return _slotHydrator(children, parent, open)
  }
  if (children == null || children === false || children === true) {
    parent.removeChild(placeholder)
    return SLOT_NOOP
  }
  // A static value is part of the clone and leaves with it (`mountChildAsUnit`);
  // an accessor is a reactive boundary that must own its range's removers.
  const cleanup =
    typeof children === 'function'
      ? mountChild(children, parent, placeholder)
      : mountChildAsUnit(children, parent, placeholder)
  parent.removeChild(placeholder)

  return cleanup
}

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
 * The accessor a hydrated `_cond` hands the slot hydrator: it returns the SAME
 * branch value for as long as the key holds, rendering a branch (untracked)
 * only when the key changes, so the boundary that adopts the server nodes
 * (`mountReactive`, or a text binding) sees an unchanged value and keeps the
 * branch. Its tracked reads are the test's. One key and one value per slot,
 * released with it.
 */
function gatedAccessor(key: () => unknown, render: (k: unknown) => VNodeChild): () => VNodeChild {
  let last: unknown = COND_UNSET
  let value: VNodeChild = null
  return () => {
    const k = key()
    if (!Object.is(k, last)) {
      value = runUntracked(() => render(k))
      last = k
    }
    return value
  }
}

/** A branch's value for the general renderer (hydration's gated accessor). */
function condValue(br: CondBranch, k: unknown): VNodeChild {
  if (br === 0) return k as VNodeChild
  if (typeof br === 'string') return _tpl(br, NULL_BIND) as unknown as VNodeChild
  return br === null ? null : br()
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
 * HYDRATION: an adopted slot (`serverSlot`) hands the slot hydrator a gated
 * accessor over the same key (`gatedAccessor`): the server nodes of the current
 * branch are adopted through the same range handling `_mountSlot` uses, and the
 * boundary that owns them afterwards skips every re-run that returns the value
 * already mounted (`mountReactive`, the poly text core), so the branch is kept
 * exactly like a client mount.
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
  if (_slotHydrator !== null) {
    const open = serverSlot(placeholder, sole)
    if (open !== undefined) {
      const acc = gatedAccessor(() => condKey(read(), b), (k) => condValue(k ? a : b, k))
      return _slotHydrator(acc as unknown as VNodeChild, parent, open)
    }
    // A MID slot whose server content was one text node, which the verifier
    // collapsed to that node (`MID_SLOT_TEXT`): `_mountSlot` mounts before it
    // and removes it. Here the placeholder stays as the anchor, so it must be a
    // node the branch never renders into: swap the server text for an empty
    // anchor and mount fresh (text carries no state to adopt).
    if (isMidSlotText(placeholder)) {
      const anchor = document.createComment('')
      ;(placeholder.parentNode as Node).replaceChild(anchor, placeholder)
      placeholder = anchor
    }
  }
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.cond')
  const owner = getContextOwner()
  let key: unknown = COND_UNSET
  let node: Node | null = null
  let cl: (() => void) | null = null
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
    else if (br === 0) value = v as VNodeChild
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
    if (cl !== null) runUntracked(cl)
  }
}
