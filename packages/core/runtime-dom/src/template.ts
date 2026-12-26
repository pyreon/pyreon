import type { NativeItem, VNodeChild } from '@pyreon/core'
import { _isStructuralChild, NATIVE_MARK } from '@pyreon/core/internal'
import { getContextOwner } from '@pyreon/reactivity'
import {
  _contentOwner,
  _directRunner,
  _noopDispose,
  _of,
  _ownContent,
  _ownEnd,
  _rdCloseBindingFrame,
  _rdLabelBinding,
  _rdLabelDirect,
  _rdNodeId,
  _rdNoteTarget,
  _rdOpenBindingFrame,
  _renderBind,
  _waits,
} from '@pyreon/reactivity/internal'
import { _tagTextBinding } from './binding-registry'
import { type Key, Late } from './late-item'
import { textChanged, textValue, type TextValue } from './text-value'
import { _adoptHole, _adoptText, _adoptTpl, _serverSlot, _serverText, _slotHydrator, type Bind } from './hydration-seam'
import {
  _adoptingCompiledBind,
  _bindWithAdoption,
  _markServerText,
  _noteReads,
  reportFirstText,
  devAdoptedTextWrite,
  reportTextWrite,
} from './hydration-debug'
import { _at, _call, _intoNs, devBuiltIn, readChildNs } from './child-ns'
import { bindPolymorphicText, createPolyTextCore, mountChild, mountChildAsUnit, type PolyTextCore } from './mount'
import { clearContent, contentEnd } from './portal-targets'
import { _bindEvent } from './props'
import { _findTpl, _tplCache, type CachedTemplate } from './template-cache'
import { bindForeign, setRootClass } from './template-foreign'

// Dev-mode gates in this file use the bare bundler-agnostic
// `process.env.NODE_ENV !== 'production'` form — see the
// `pyreon/no-process-dev-gate` lint rule for the rationale.
// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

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
  const stop = _freshBind ? null : contentEnd(node)
  if (stop) {
    // An adopted element with a live Portal in it: write only its own content.
    clearContent(node)
    stop.before(text as string)
  } else node.textContent = text as string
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
export function _setChild(node: Element, value: unknown): () => void {
  // A FUNCTION is an accessor, as it is on the h() path (`mountChild`'s function
  // branch). The compiler routes every child it cannot type statically here —
  // a named binding (`const label = () => …`, `function label() {}`), a helper
  // param, a function-valued prop — and `textContent = fn` rendered the
  // closure's SOURCE (#4086). Mount it reactively instead. The mount's cleanup
  // is RETURNED for the compiled template's cleanup (template-owned, as a
  // reactive binding's disposer is): a `_cond` arm or a `_mountSlot` re-run
  // builds its template outside any component scope, so handing it to the
  // ambient EffectScope left it running on a detached node after every re-run.
  // Every other value returns `_noopDispose`.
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
    if (!_freshBind && _slotHydrator !== null) return _slotHydrator(value as never, node, null, 1)
    // The element leaves as a unit with its template, so the mount needs only
    // its effect cleanups (`mountChildAsUnit`): no per-node removers.
    return mountChildAsUnit(value as VNodeChild, node, null)
  }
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

    return _noopDispose
  }
  if (fc !== null && fc.nodeType === 3 && fc.nextSibling === null) {
    ;(fc as Text).data = text as string
  } else {
    _replaceText(node, text)
  }

  return _noopDispose
}

/**
 * Mixed-content sibling of `_setChild` — sets a static `{x}` child that shares
 * its parent with other nodes, at the compiler-emitted `<!>` placeholder
 * position. A VNode/VNode[] value MOUNTS before the placeholder (then the
 * placeholder is removed); everything else replaces the placeholder with a
 * text node — the historical `document.createTextNode(x) + replaceChild` shape.
 */
export function _setChildAt(parent: Node, placeholder: ChildNode, value: unknown): () => void {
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
  // sole slot. The cleanup is returned for the template's cleanup, as
  // `_setChild` returns its own.
  //
  // A MARKED range (#4385 D): the SSR compile brackets every fixed child the
  // client lowers to a placeholder, so an adopted placeholder is usually the
  // slot's own `<!--$-->` — a trailing range the verifier left in place, or a
  // mid range it parked. Its extent is the range, never the parent's whole
  // child list, so it is handed over as `_mountSlot` hands over its own.
  //
  // A range the verifier collapsed to its text (`MID_SLOT_TEXT`) is handed over the same way, unless the value is a text too:
  // that one is written in place, below.
  const isContent = typeof value === 'function' || _isMountableTextValue(value)
  const open = _slotHydrator === null ? undefined : _serverSlot!(placeholder, null)
  /** The text a mid range was collapsed to. */
  const sent = open?.nodeType === 3 ? (open as Text) : null
  if (open !== undefined && (isContent || sent === null)) return _slotHydrator!(value as never, parent as Element, open, 1)
  // A function is an accessor (see `_setChild`) — mount it reactively.
  if (isContent) {
    const cleanup = mountChildAsUnit(value as VNodeChild, parent, placeholder)
    placeholder.remove()

    return cleanup
  }
  // The shared child-text rule (`_childText`): nullish and `false` render
  // EMPTY, an array of primitives concatenates. `String()` put the word
  // "null" (and "false", and `a,b` for an array) on the page where SSR
  // renders nothing / `ab`. A number reaches the DOM unconverted (see
  // `_replaceText`); `createTextNode` and `Text.data` convert it per the spec.
  const text = textValue(value) as string
  if (sent === null) {
    parent.replaceChild(document.createTextNode(text), placeholder)
  } else if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind) {
    // A verifier-collapsed MID slot (see `MID_SLOT_TEXT`) holding the server's
    // own text: write in place and keep the node, the same sole-text fast path
    // `_setChild` takes. A `<For>` row's `Item {r.n}!` reaches here; without
    // this the element adopts but its one dynamic text is swapped for a fresh
    // node. When server and client agree the value already matches; when they
    // do not, the write is a correction, which dev reports (#4419).
    const before = sent.data
    sent.data = text
    reportTextWrite(sent, before, 'text')
  } else {
    sent.data = text
  }

  return _noopDispose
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
  if (_adoptText !== null) {
    const adopted = _adoptText(node, () => (props as Record<string, unknown>)[key] as VNodeChild)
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
      if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind) {
        _noteReads()
        reportFirstText(node, v, next, 'reactive')
      }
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
  let into = _at(node)
  const mark = _of.l.length
  const disposeEffect = _renderBind(() => {
    if (process.env.NODE_ENV !== 'production') _noteReads()
    const v = _call(into, fn)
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
          into &&= parent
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

  return _ownEnd(mark, () => {
    disposeEffect()
    if (core !== null) core.dispose()
  })
}

export function _bindText(
  source: { _v?: unknown; direct?: (fn: () => void) => () => void },
  node: Text,
  caller?: () => unknown,
  receiver?: object,
): () => void {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.bindText')
  // A parked slot placeholder (#4385): adopt the server content instead.
  if (_adoptText !== null) {
    const adopted = _adoptText(node, resolveSlowCaller(source, caller, receiver) as () => VNodeChild)
    if (adopted !== null) return adopted
  }
  // Captured for the upgrade path: components mounted by a LATER upgrade run
  // inside a signal dispatch with no ambient owner, so they must resolve context
  // through the owner active at SETUP — same discipline as renderEffect's
  // snapshot capture.
  const ownerAtSetup = getContextOwner()
  let contentOwner = _contentOwner()
  // Fast path: source has .direct() (signal or computed)
  if (source.direct) {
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
    // Set by the first value that is content. From then on this same updater hands every
    // value to the core: the slot has one subscriber for its whole life, so an error of a
    // mount is the error of a slot that is there, and the next value is mounted.
    let core: PolyTextCore | null = null
    const textUpdate = () => {
      if (process.env.NODE_ENV !== 'production') _noteReads()
      const v = source._v
      if (core !== null) {
        if (!_waits(contentOwner, _directRunner(textUpdate))) core.apply(v as VNodeChild, textUpdate)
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
        // Value actually changed — the ONLY place the upgrade check runs, never
        // on the no-change hot path. Strings and numbers short-circuit on typeof.
        if (typeof v === 'object' && v !== null && _isMountableTextValue(v)) {
          const parent = node.parentNode
          // Content is not built for a condition that is about to remove this slot.
          if (_waits(contentOwner, _directRunner(textUpdate))) return
          if (parent !== null) {
            core = createPolyTextCore(node, parent, ownerAtSetup)
            // Dev: from now on the graph node is one of content. (`_directRunner` made it.)
            if (process.env.NODE_ENV !== 'production') _rdLabelBinding(_directRunner(textUpdate), 'child', parent, undefined, undefined)
            _ownContent(contentOwner, () => core!.apply(v as VNodeChild, textUpdate))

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
    const unsubscribe = source.direct(textUpdate)
    // Dev: name the graph node `direct()` registered for this updater, at the
    // compiled template that emitted the call (skipFrames=1 skips `_bindText`).
    // `null`: the first value was content, which has named it already.
    if (process.env.NODE_ENV !== 'production')
      _rdLabelBinding(_directRunner(textUpdate), core === null ? 'text' : null, node, undefined, 1, true)

    return () => {
      // As in `_bind`: a disposer somebody keeps must not keep what is above.
      contentOwner = null
      unsubscribe()
      core?.dispose()
    }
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
    // The updater is user code (`v.toFixed(2)`): it waits for the condition around it.
    const owner = _contentOwner()
    const run = () => {
      if (!_waits(owner, _directRunner(run))) updater(source._v)
    }
    const dispose = source.direct(run)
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

export type { CachedTemplate } from './template-cache'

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
/** `_tpl` flag: the element is a value, built where it is mounted ({@link LateItem}). */
const TPL_LATE = 1
/** `_tpl` flag: the template is rooted at a bare SVG element — parse it as SVG. */
const TPL_SVG_ROOT = 2
/** `_tpl` flag: the template is rooted at a bare MathML element — parse it as MathML. */
const TPL_MATHML_ROOT = 4
/** `_tpl` flag: something stands in front of the element in the fragment that is the root. */
export const TPL_BEHIND = 8
/**
 * `_tpl` flag: the template is rooted at a tag HTML shares with SVG (`<a>`,
 * `<title>`, …), so its namespace is that of the parent it goes into (#5285).
 */
const TPL_PLACED = 64
/** `_tpl` flag, for the warning in development: such a tag that is HTML. */
const TPL_SHOWN_IN_HTML = 128
/** Not from the compiler: a component that decorates the root said so ({@link ROOT_DECORATED}). */
export const TPL_DECORATED = 256
// DECLARED ROOT DECORATION (#4382): the brand `_declareRootDecoration`
// (`./root-decoration`, exported from `@pyreon/runtime-dom/internal`) sets on
// an item whose root `class` / `style` its decorating component owns. Read
// here through the same registry symbol, not an import, so the internal entry
// shares no chunk with the main one.
export const ROOT_DECORATED: unique symbol = Symbol.for('pyreon.rootDecorated') as never
export type DecoratedItem = NativeItem & { [ROOT_DECORATED]?: true }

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
  if (_adoptHole !== null && anchor === null) {
    const adopted = _adoptHole(child, parent as Element)
    if (adopted !== null) return adopted
  }
  // An absorbed component child appended into the clone — its DOM leaves with
  // the clone, so it needs effect-only cleanups (see `mountChildAsUnit`).
  return typeof child === 'function' ? mountChild(child, parent, anchor) : mountChildAsUnit(child, parent, anchor)
}

/**
 * `flags` is a bit set the compiler computes from the JSX:
 *
 * - `TPL_LATE` (1): the element is a value (a `const`, a prop, a child of a
 *   component), not what a component returns. It is built where it is mounted,
 *   once per mount: see {@link LateItem}.
 * - `TPL_SVG_ROOT` (2): the template is rooted at a bare SVG element (`<g>`,
 *   `<path>`, `<linearGradient>`, … not enclosed in an `<svg>`). Setting
 *   `innerHTML` runs the HTML parser, which enters SVG foreign content only at a
 *   literal `<svg>`, so such a string would parse as inert HTML elements that
 *   render nothing (the `@pyreon/flow` edge bug: edges lower to
 *   `_tpl("<g><path…")`). With the flag the string is parsed inside an `<svg>`
 *   wrapper and the children are lifted back out, correctly namespaced.
 * - `TPL_MATHML_ROOT` (4): the same for a template rooted at a bare MathML
 *   element (`<mi>`, `<mrow>`, `<annotation-xml>`, … not enclosed in a
 *   `<math>`), parsed inside a `<math>` wrapper (#5279). The parser's MathML
 *   rules then hold inside it: a text integration point (`<mi>`, `<mtext>`, …)
 *   and an HTML-encoded `<annotation-xml>` keep HTML children HTML, as the
 *   browser does for the server's markup under the document's `<math>`.
 * - `TPL_BEHIND` (8): a part of the fragment that a component or a `<For>` row returns,
 *   with something in front of it. The server node that waits for the root belongs to
 *   that, also when it has the same tag.
 *
 * - `TPL_PLACED` (64): the template is rooted at a tag HTML shares with SVG
 *   (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`), whose namespace is
 *   its parent's: `_intoNs` says which parent is being mounted into. The same
 *   component is HTML under a `<div>` and SVG under an `<svg>`, as the HTML
 *   parser builds the server's markup.
 * - `TPL_SHOWN_IN_HTML` (128): the same tags, kept in a variable that this component shows
 *   in HTML only. It is HTML. Only the development build reads this bit, to warn
 *   when the element goes into an `<svg>` after all.
 *
 * The compiler decides the foreign root at build time from the tag (its tables
 * are every SVG and MathML element name that is not also an HTML one),
 * so the runtime carries no tag list.
 *
 * `key` is the JSX `key` of a KEYED root (`<tr key={row.id}>`). The compiler
 * passes it with `TPL_LATE` set, and the item carries it as `key`, the
 * field a VNode's key is read from: the keyed list reconciler (`isKeyedArray`,
 * `keyOfVNode`), hydration's keyed check and components reading their
 * children's keys all see it unchanged. The item builds at its mount, so a
 * keyed `.map()` that re-runs for every row and mounts only the new keys
 * clones nothing for the rows it keeps. In the content of a component it can be a
 * function, which the item calls when somebody asks for the key (`Late`).
 */
export function _tpl(
  html: string,
  bind: (el: HTMLElement) => (() => void) | null,
  flags = 0,
  key: Key | (() => Key | undefined) = null,
): NativeItem {
  if ((flags & TPL_LATE) !== 0) return new LateItem(html, bind, flags & ~TPL_LATE, key)
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.tpl')
  // One test and one lookup for plain HTML: this is the hot path.
  let tpl = (flags & (TPL_SVG_ROOT | TPL_MATHML_ROOT | TPL_PLACED)) === 0 ? _tplCache.get(html) : undefined
  let placed = false
  if (tpl === undefined) {
    placed = (flags & TPL_PLACED) !== 0
    // Every other bit stays: the namespace takes the place of this one.
    if (placed) flags = (flags & ~TPL_PLACED) | (_intoNs() << 1)
    tpl = _findTpl(html, (flags >> 1) & 3)
    // It holds SVG or MathML content, and what its bindings mount may go into that.
    if (tpl !== _tplCache.get(html)) bind = bindForeign(bind)
  }
  // Cache-HIT is a no-op — no LRU touch. The previous `delete + set` re-insert
  // cost 2 Map ops per call and dominated the hot path (a 10,000-row create paid
  // 20,000 Map ops on LRU bookkeeping alone). FIFO can evict a frequently-used
  // early template before a rarely-used later one, but only once the cache is
  // full; no realistic app approaches 1024 distinct templates, and the worst
  // case is a one-time re-parse.
  const item = _adoptTpl === null ? _cloneTpl(tpl, bind) : _adoptTpl(tpl, html, bind, flags)
  if (process.env.NODE_ENV !== 'production' && (placed || (flags & TPL_SHOWN_IN_HTML) !== 0)) devBuiltIn(item, (flags >> 1) & 3)

  return item
}

/**
 * A compiled element that is a VALUE when it is made (a `const`, a prop, a
 * component's child, an entry of an array): a recipe, not an element. Every
 * mount builds its own element from it, as `mountChild` does from a VNode, so
 * an element that is hidden and shown again, or used in two places, is alive
 * everywhere, and one that is never mounted leaves nothing behind. Built at the
 * mount, its bindings belong to the boundary that shows it, and a component in
 * it sees the context of the place it is mounted in.
 *
 * What `bind` reads, it reads at the mount. The plain values that belong to the place
 * where the JSX stands are arguments of a function the compiler puts around the call
 * (`compiler/src/taken-values.ts`).
 *
 * A class with a prototype method, not a literal with closures: a keyed
 * `.map()` makes an item for EVERY row on each change and mounts only the new
 * keys, so most items are thrown away (a literal was 85% of a swap's time).
 */
class LateItem extends Late {
  // One-letter fields: property names survive minification, and this class
  // ships in every bundle that compiles an element used as a value.
  /** The latest build. */
  private c: NativeItem | null = null

  constructor(
    /** Hydration reads the name of the element from it before there is one (`nameOf`). */
    readonly h: string,
    private b: (el: HTMLElement) => (() => void) | null,
    private f: number,
    key: Key | (() => Key | undefined),
  ) {
    super(key)
  }

  /** What a mount inserts into `parent`, which decides the namespace of a root whose tag HTML shares with SVG. */
  t(parent?: Node): NativeItem {
    const { f } = this
    const placed = parent !== undefined && (f & TPL_PLACED) !== 0
    // A declaration made on the recipe belongs to the build that adopts: this one, when
    // the element of the server is there already, or the one of `__adoptAt`.
    const decorated = (this as unknown as DecoratedItem)[ROOT_DECORATED] === true
    const flags = placed ? (f & ~TPL_PLACED) | (readChildNs(parent) << 1) : f
    const item = _tpl(this.h, this.b, decorated ? flags | TPL_DECORATED : flags)
    if (decorated) (item as DecoratedItem)[ROOT_DECORATED] = true

    return (this.c = item)
  }

  /** The element of the latest mount (a transition reads it in `onMount`). */
  get el(): HTMLElement {
    return (this.c ?? this.t()).el
  }
}

/** Builds the element of a template from a clone. */
export function _cloneTpl(tpl: CachedTemplate, bind: Bind): NativeItem {
  const root = tpl._root

  return _bindTo((root !== undefined ? root : tpl.content.firstElementChild)?.cloneNode(true) as HTMLElement, bind, true)
}

/** Runs the bind of a template on `el`: a fresh clone, or a node of the server, which holds content. */
export function _bindTo(el: HTMLElement, bind: Bind, isFresh: boolean): NativeItem {
  const prevFresh = _freshBind
  _freshBind = isFresh
  let cleanup: (() => void) | null
  try {
    // Dev: a clone holds no server content, even inside an adopting bind.
    cleanup = process.env.NODE_ENV !== 'production' ? _bindWithAdoption(!isFresh, bind, el) : bind(el)
  } finally {
    _freshBind = prevFresh
  }

  // Nothing bound (every static setter returned `_noopDispose`): no cleanup at all, so the
  // mount registers nothing for this item, as for a template that returned `null`.
  return { $$pyreon: NATIVE_MARK, el, cleanup: cleanup === _noopDispose ? null : cleanup }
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
 * compiler emits a read of `@pyreon/ui-core`'s context, the one rocketstyle
 * reads; light without a provider). A whole-theme/mode swap re-runs only this binding —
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
 * Like every element that is a value it is built where it is mounted, once per
 * mount ({@link LateItem}). The compiler does not say whether this one is: the
 * component it stands for would be built there too.
 *
 * @param html  static element HTML WITHOUT the class attr (class is applied reactively)
 * @param lightClass  resolved styler class string for light mode
 * @param darkClass   resolved styler class string for dark mode
 * @param isDark  app mode accessor — `() => boolean` (true ⇒ dark)
 * @param bind  standard _tpl binder for children/events (or null)
 * @param flags  `TPL_PLACED` when the root is a tag HTML shares with SVG, else 0 (every `_rsCollapse*` takes it last)
 */
// oxlint-disable-next-line max-params -- compiler ABI: operands are positional so a call site allocates nothing; `flags` comes last so older output still runs
export function _rsCollapse(
  html: string,
  lightClass: string,
  darkClass: string,
  isDark: () => boolean,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
  flags = 0,
): NativeItem {
  // Single-class fast path: under cssVariables theming the resolver's light/dark
  // renders produce IDENTICAL classes (mode lives in the CSS cascade, not the
  // class), so skip the mode binding entirely.
  if (lightClass === darkClass) {
    return _tpl(html, (el) => {
      setRootClass(el, flags, lightClass)
      return bind ? bind(el) : null
    }, TPL_LATE | flags)
  }

  return _tpl(html, (el) => {
    // Reactive class: `_bindDirect`'s plain-callable fallback wraps this in a
    // renderEffect, so a mode swap re-runs ONLY this class assignment.
    const disposeClass = _bindDirect(isDark as unknown as { _v?: unknown }, (v) => {
      setRootClass(el, flags, v ? darkClass : lightClass)
    })
    if (process.env.NODE_ENV !== 'production') _rdLabelBinding(disposeClass, 'class', el, undefined, null)
    const disposeChildren = bind ? bind(el) : null
    if (!disposeChildren) return disposeClass

    return () => {
      disposeClass()
      disposeChildren()
    }
  }, TPL_LATE | flags)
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
// oxlint-disable-next-line max-params -- compiler ABI: operands are positional so a call site allocates nothing; `flags` comes last so older output still runs
export function _rsCollapseH(
  html: string,
  lightClass: string,
  darkClass: string,
  isDark: () => boolean,
  handlers: Record<string, unknown>,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
  flags = 0,
): NativeItem {
  return _tpl(html, (el) => {
    const disposeClass = _bindDirect(isDark as unknown as { _v?: unknown }, (v) => {
      setRootClass(el, flags, v ? darkClass : lightClass)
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
  }, TPL_LATE | flags)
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
 *   () => __pyrCtx(__pyrUi)().mode === "dark"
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
// oxlint-disable-next-line max-params -- compiler ABI: operands are positional so a call site allocates nothing; `flags` comes last so older output still runs
export function _rsCollapseDyn(
  html: string,
  classes: readonly string[],
  valueIndex: () => number,
  isDark: () => boolean,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
  flags = 0,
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
      setRootClass(el, flags, classes[idx] ?? '')
    })
    if (process.env.NODE_ENV !== 'production') _rdLabelBinding(disposeClass, 'class', el, undefined, null)
    const disposeChildren = bind ? bind(el) : null
    if (!disposeChildren) return disposeClass

    return () => {
      disposeClass()
      disposeChildren()
    }
  }, TPL_LATE | flags)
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
 *   () => __pyrCtx(__pyrUi)().mode === "dark",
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
// oxlint-disable-next-line max-params -- compiler ABI: operands are positional so a call site allocates nothing; `flags` comes last so older output still runs
export function _rsCollapseDynH(
  html: string,
  classes: readonly string[],
  valueIndex: () => number,
  isDark: () => boolean,
  handlers: Record<string, unknown>,
  bind?: ((el: HTMLElement) => (() => void) | null) | null,
  flags = 0,
): NativeItem {
  return _tpl(html, (el) => {
    // Reactive class — identical shape to `_rsCollapseDyn`: one `renderEffect`
    // reads both accessors, so a change to EITHER re-runs only this className
    // assignment, no remount.
    const disposeClass = _renderBind(() => {
      const idx = (valueIndex() << 1) | (isDark() ? 1 : 0)
      setRootClass(el, flags, classes[idx] ?? '')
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
  }, TPL_LATE | flags)
}

export { _clearTplCache, _tplCacheSize } from './template-cache'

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
  const sent = _serverText === null ? null : _serverText(parent, placeholder)
  if (sent !== null) return sent
  const t = document.createTextNode('')
  parent.replaceChild(t, placeholder)

  return t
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
  // never be confused. The adopted placeholder is in one of FOUR states, and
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
  //   4. The TEXT a mid range was collapsed to (`MID_SLOT_TEXT`), which never
  //      carries `sole`: a mid slot has content after it.
  if (_slotHydrator !== null) {
    const open = _serverSlot!(placeholder, sole)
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
